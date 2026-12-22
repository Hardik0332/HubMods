"""The HubMods window and tray icon. The engine runs in a thread of its own."""

from __future__ import annotations

import asyncio
import ctypes
import logging
import logging.handlers
import os
import sys
import threading
import webbrowser
import winreg
from pathlib import Path

import pystray
import webview
from PIL import Image

from . import elgato, keeper, virtual
from .engine import Engine
from .profiles import ProfileError
from .settings import DATA, WEB_PORT, Settings

log = logging.getLogger("hubmods.app")

TITLE = "HubMods"
ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "ui" / "icon.ico"
LOG_FILE = DATA / "logs" / "hubmods.log"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
STOP_SECONDS = 10
PROFILE_SECONDS = 60  # takes about one, but Stream Deck can be busy


class Background:
    """Runs the engine and passes calls to it from other threads."""

    def __init__(self, settings: Settings) -> None:
        self.engine = Engine(settings)
        self.problem = ""
        self._loop = asyncio.new_event_loop()
        self._task: asyncio.Task | None = None
        self._thread = threading.Thread(target=self._run, name="engine")

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        if self._task and self._thread.is_alive():
            self._loop.call_soon_threadsafe(self._task.cancel)
            self._thread.join(STOP_SECONDS)

    def call(self, coroutine, seconds: float = STOP_SECONDS):
        return asyncio.run_coroutine_threadsafe(coroutine, self._loop).result(seconds)

    def _run(self) -> None:
        asyncio.set_event_loop(self._loop)
        self._task = self._loop.create_task(self.engine.run())
        try:
            self._loop.run_until_complete(self._task)
        except asyncio.CancelledError:
            pass
        except OSError as error:
            log.error("cannot start: %s", error)
            self.problem = f"Port {WEB_PORT} is used by another program. Close it and start HubMods again."
        except Exception:
            log.exception("the engine stopped")
            self.problem = "HubMods stopped working. Restart it, and see the log if it happens again."
        # The loop stays open: settings can still be changed after a problem.
        if not self._task.cancelled():
            self._loop.run_forever()


class Api:
    """What the page in the window may call. Names without _ are visible to it."""

    def __init__(self, background: Background) -> None:
        self._background = background

    def state(self) -> dict:
        engine = self._background.engine
        return {
            "settings": engine.settings.values,
            "status": engine.status(),
            "problem": self._background.problem,
            "autostart": autostart(),
            "stream_deck": elgato.PROGRAM.with_name("StreamDeck.exe").exists(),
        }

    def change(self, changes: dict) -> str:
        """Returns what went wrong, or an empty string."""
        try:
            self._background.call(self._background.engine.apply(changes))
        except (ValueError, OSError) as error:
            log.warning("refused a change: %s", error)
            return str(error)
        return ""

    def search(self) -> list[dict]:
        return keeper.search()

    def app_keys(self) -> dict:
        """The apps that can get keys: {apps: [{name, state}], problem}"""
        try:
            return {"apps": self._background.call(self._background.engine.app_profiles.offer()), "problem": ""}
        except (ProfileError, TimeoutError) as error:
            return {"apps": [], "problem": str(error) or "Stream Deck does not answer."}

    def add_app_keys(self, name: str) -> str:
        """Returns what went wrong, or an empty string."""
        try:
            self._background.call(self._background.engine.app_profiles.add(name), PROFILE_SECONDS)
        except (ProfileError, TimeoutError) as error:
            return str(error) or "Stream Deck does not answer."
        return ""

    def monitors(self) -> dict:
        """The screens Windows has, and whether HubMods can add one ("none", "ready", "other"):
        {monitors: [{device, name, width, height, main}], extra}"""
        return self._background.call(self._background.engine.monitors())

    def add_screen(self) -> str:
        """Returns what went wrong or what is left to do, or an empty string."""
        return self._change_screen(virtual.ADD)

    def remove_screen(self) -> str:
        """Returns what went wrong or what is left to do, or an empty string."""
        problem = self._change_screen(virtual.REMOVE)
        engine = self._background.engine
        if not problem and engine.settings["display"]["monitor"] == virtual.EXTRA:
            self._background.call(engine.apply({"display": engine.settings["display"] | {"monitor": ""}, "mode": "deck"}))
        return problem

    def _change_screen(self, what: str) -> str:
        try:
            restart = virtual.ask_windows(what)
        except virtual.ScreenError as error:
            log.warning("%s: %s", what, error)
            return str(error)
        log.info("%s worked%s", what, ", Windows wants a restart" if restart else "")
        # It asked for one in the test although all worked. Only worth saying if the monitor is missing.
        if what == virtual.ADD and restart and virtual.find() is None:
            return "Restart Windows to finish."
        return ""

    def arrange_screens(self) -> None:
        os.startfile("ms-settings:display")

    def allow_screen(self, code: str, wanted: bool) -> None:
        self._background.call(self._background.engine.allow_screen(code, wanted))

    def forget_screen(self, id: str) -> None:
        self._background.call(self._background.engine.page.forget_screen(id))

    def set_autostart(self, wanted: bool) -> None:
        set_autostart(wanted)

    def install_wsl(self) -> None:
        # Windows asks for permission. The terminal stays open so that the
        # questions and the result of the installation can be read.
        ctypes.windll.shell32.ShellExecuteW(None, "runas", "cmd.exe", "/k wsl --install -d Ubuntu", None, 1)

    def get_stream_deck(self) -> None:
        webbrowser.open("https://www.elgato.com/s/stream-deck-app")

    def open_log(self) -> None:
        os.startfile(LOG_FILE)


def _start_command() -> str:
    if getattr(sys, "frozen", False):
        return f'"{sys.executable}" --hidden'
    return f'"{Path(sys.executable).with_name("pythonw.exe")}" "{ROOT / "HubMods.pyw"}" --hidden'


def autostart() -> bool:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            return winreg.QueryValueEx(key, TITLE)[0] == _start_command()
    except FileNotFoundError:
        return False


def set_autostart(wanted: bool) -> None:
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
        if wanted:
            winreg.SetValueEx(key, TITLE, 0, winreg.REG_SZ, _start_command())
        else:
            try:
                winreg.DeleteValue(key, TITLE)
            except FileNotFoundError:
                pass


def _has_webview2() -> bool:
    """Whether the browser part that draws the window is there. Windows 11 always has it."""
    client = r"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    for root, path in (
        (winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\WOW6432Node\{client}"),
        (winreg.HKEY_LOCAL_MACHINE, rf"SOFTWARE\{client}"),
        (winreg.HKEY_CURRENT_USER, rf"Software\{client}"),
    ):
        try:
            with winreg.OpenKey(root, path) as key:
                if winreg.QueryValueEx(key, "pv")[0] not in ("", "0.0.0.0"):
                    return True
        except FileNotFoundError:
            continue
    return False


def _already_running() -> bool:
    """Shows the window of a HubMods that is running already, if there is one."""
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    # Kept until the program ends, on purpose.
    _already_running.mutex = kernel32.CreateMutexW(None, False, "HubMods-running")
    if ctypes.get_last_error() != 183:  # ERROR_ALREADY_EXISTS
        return False
    user32 = ctypes.WinDLL("user32")
    user32.FindWindowW.restype = ctypes.c_void_p
    window = ctypes.c_void_p(user32.FindWindowW(None, TITLE))
    if window:
        user32.ShowWindow(window, 9)  # SW_RESTORE
        user32.SetForegroundWindow(window)
    return True


def _set_up_log() -> None:
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    handlers: list[logging.Handler] = [
        logging.handlers.RotatingFileHandler(LOG_FILE, maxBytes=1_000_000, backupCount=2, encoding="utf-8")
    ]
    if sys.stderr:  # None under pythonw
        handlers.append(logging.StreamHandler())
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname).1s %(name)s: %(message)s", handlers=handlers
    )
    logging.getLogger("pywebview").setLevel(logging.WARNING)


def main() -> None:
    for what in (virtual.ADD, virtual.REMOVE):
        if what in sys.argv:
            os._exit(ctypes.c_int(virtual.as_administrator(what)).value)  # some numbers are too large
    if _already_running():
        return
    _set_up_log()
    if not _has_webview2():
        log.error("the WebView2 Runtime is missing")
        text = "HubMods needs the free Microsoft Edge WebView2 Runtime. Open its download page?"
        if ctypes.windll.user32.MessageBoxW(None, text, TITLE, 0x24) == 6:  # yes/no with a question mark; 6 = yes
            webbrowser.open("https://developer.microsoft.com/microsoft-edge/webview2/")
        return
    ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(TITLE)
    background = Background(Settings())
    background.start()

    window = webview.create_window(
        TITLE,
        str(ROOT / "ui" / "index.html"),
        js_api=Api(background),
        width=1120,
        height=760,
        min_size=(860, 600),
        hidden="--hidden" in sys.argv,
        background_color="#16181c",
    )
    quitting = threading.Event()

    def open_window() -> None:
        window.show()
        window.restore()

    def toggle_show(icon, item) -> None:
        settings = background.engine.settings
        background.call(background.engine.apply({"show": not settings["show"]}))

    def quit_app() -> None:
        quitting.set()
        tray.stop()
        window.destroy()

    def on_closing() -> bool:
        if quitting.is_set():
            return True
        window.hide()
        tray.notify("The deck keeps working. Open or quit HubMods from this icon.", TITLE)
        return False

    window.events.closing += on_closing
    tray = pystray.Icon(
        TITLE,
        Image.open(ICON),
        TITLE,
        pystray.Menu(
            pystray.MenuItem("Open HubMods", open_window, default=True),
            pystray.MenuItem(
                "Show the deck", toggle_show, checked=lambda item: background.engine.settings["show"]
            ),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Quit", quit_app),
        ),
    )
    threading.Thread(target=tray.run, name="tray", daemon=True).start()
    try:
        webview.start(icon=str(ICON))
    finally:
        background.stop()
        log.info("stopped")
        logging.shutdown()
        os._exit(0)  # threads of libraries must not keep a closed program alive
