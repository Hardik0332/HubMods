import tempfile
import unittest
from pathlib import Path
from unittest import mock

from hubmods import key_icons
from hubmods.app_keys import APPS, CHROME, EXPLORER, VLC, App
from hubmods.elgato import ConnectorError
from hubmods.profiles import HOTKEY, AppProfiles, ProfileError, layout, read

SERIAL = "NDXL"
DECK = f"@(128)[4057/108/{SERIAL}]"


class StreamDeck:
    """Plays the Stream Deck app behind its connector."""

    def __init__(self, folder: Path) -> None:
        self.program = folder / "streamdeck-mcp.exe"
        self.program.touch()
        self.grid = {"columns": 8, "rows": 4}
        self.profiles, self.keys, self.showing, self.fail_at = {}, {}, None, None
        self.calls = 0
        self.new("Default Profile", "*")
        for column in range(3):
            self.keys[f"d{column}"] = {"profile": "p0", "col": column, "row": 0, "title": "mine", "icon": "", "settings": {}}

    def new(self, name: str, app: str) -> str:
        id = f"p{len(self.profiles)}"
        self.profiles[id] = {"id": id, "name": name, "app_path": app}
        return id

    async def call(self, tool: str, **a) -> dict:
        self.calls += 1
        if self.fail_at and self.fail_at(tool, self.calls):
            raise ConnectorError(tool)
        match tool:
            case "device_list":
                return {"devices": [{"id": DECK, "button_layout": self.grid}]}
            case "profile_list":
                return {"profiles": list(self.profiles.values())}
            case "profile_create":
                return {"id": self.new(a["name"], "")}
            case "profile_duplicate":
                id = self.new(a["name"], "")
                for key, value in list(self.keys.items()):
                    if value["profile"] == a["profile_id"]:
                        self.keys[f"{id}{key}"] = value | {"profile": id}
                return {"id": id}
            case "layer_list":
                return {"layers": [{"id": "pinned", "page_index": -1}, {"id": a["profile_id"], "page_index": 0}]}
            case "profile_switch":
                self.showing = a["layer_id"]
            case "layer_list_actions":
                found = [{"id": id, **key} for id, key in self.keys.items() if key["profile"] == a["layer_id"]]
                return {"actions": found}
            case "action_place":
                spot = (a["col"], a["row"])
                if a["layer_id"] != self.showing or spot in self.places(self.showing):
                    raise ConnectorError("not showing, or taken")
                id = f"k{self.calls}"
                self.keys[id] = {"profile": a["layer_id"], "col": spot[0], "row": spot[1], "title": a["title"],
                                 "settings": a["settings"], "icon": ""}  # fmt: skip
                return {"id": id}
            case "action_set_icon":
                self.keys[a["action_id"]]["icon"] = Path(a["icon"]).read_bytes()
            case "action_delete":
                del self.keys[a["action_id"]]
            case "profile_set_app":
                self.profiles[a["profile_id"]]["app_path"] = a["app_path"]
            case "profile_delete":
                del self.profiles[a["profile_id"]]
            case _:
                raise AssertionError(tool)
        return {"ok": True}

    def places(self, profile: str) -> dict:
        return {(k["col"], k["row"]): k for k in self.keys.values() if k["profile"] == profile}


class AppProfilesTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name).resolve()
        for place in ("VLC 2/vlc.exe", "VLC 10/vlc.exe", "explorer.exe"):
            (self.folder / place).parent.mkdir(exist_ok=True)
            (self.folder / place).touch()
        self.apps = (
            App("VLC", VLC, (str(self.folder / "VLC *" / "vlc.exe"),)),
            App("Chrome", CHROME, (str(self.folder / "chrome.exe"),)),
            App("File Explorer", EXPLORER, (str(self.folder / "explorer.exe"),)),
        )
        self.deck = StreamDeck(self.folder)
        self.maker = AppProfiles(self.deck, lambda: SERIAL, self.apps)

    def named(self, name):
        return [p for p in self.deck.profiles.values() if p["name"] == name]

    async def test_adds_keys_once(self):
        self.assertEqual(await self.maker.offer(), [{"name": "VLC", "state": "new"}, {"name": "File Explorer", "state": "new"}])
        await self.maker.add("VLC")
        await self.maker.add("VLC")
        (profile,) = self.named("VLC")
        self.assertEqual(profile["app_path"], str(self.folder / "VLC 10" / "vlc.exe"))  # the newest
        keys = self.deck.places(profile["id"])
        self.assertEqual(len(keys), 31)
        self.assertEqual(keys[0, 0]["settings"], {"press": {"modifiers": [], "key": "Space"}})
        self.assertEqual(keys[0, 3]["settings"]["ProfileUUID"], "p0")
        self.assertNotEqual(keys[2, 1]["icon"], keys[3, 1]["icon"])  # -3 and +3
        self.assertEqual(self.deck.showing, "p0")
        self.assertEqual((await self.maker.offer())[0], {"name": "VLC", "state": "done"})

    async def test_explorer_keeps_the_default_keys(self):
        await self.maker.add("File Explorer")
        keys = self.deck.places(self.named("File Explorer")[0]["id"])
        self.assertEqual([keys[column, 0]["title"] for column in range(4)], ["mine"] * 3 + ["New folder"])
        self.assertEqual((len(keys), len(self.deck.places("p0"))), (13, 3))

    async def test_leaves_the_users_own_profiles_alone(self):
        self.deck.new("Films", str(self.folder / "VLC 10" / "vlc.exe").upper())
        self.assertEqual((await self.maker.offer())[0]["state"], "done")
        await self.maker.add("VLC")
        self.assertEqual(self.named("VLC"), [])

    async def test_links_again_after_an_update_of_the_app(self):
        id = self.deck.new("VLC", str(self.folder / "VLC 1" / "vlc.exe"))
        self.assertEqual((await self.maker.offer())[0]["state"], "moved")
        await self.maker.add("VLC")
        self.assertEqual(self.deck.profiles[id]["app_path"], str(self.folder / "VLC 10" / "vlc.exe"))
        self.assertEqual(self.deck.places(id), {})

    async def test_goes_on_when_the_profile_was_switched(self):
        def fail(tool, _):
            if tool == "action_set_icon" and len(self.deck.keys) == 10:
                self.deck.fail_at, self.deck.showing = None, "p0"  # another app came to the front
                return True

        self.deck.fail_at = fail
        await self.maker.add("VLC")
        keys = self.deck.places(self.named("VLC")[0]["id"])
        self.assertEqual((len(keys), all(key["icon"] for key in keys.values())), (31, True))

    async def test_leaves_nothing_half_made(self):
        self.deck.fail_at = lambda tool, _: tool == "action_place" and len(self.deck.keys) > 12
        with self.assertLogs("hubmods.profiles", "WARNING"), self.assertRaises(ProfileError):
            await self.maker.add("VLC")
        self.assertEqual((self.named("VLC"), self.deck.showing), ([], "p0"))

    async def test_says_what_is_missing(self):
        with self.assertRaisesRegex(ProfileError, "not found"):
            await self.maker.add("Chrome")
        self.deck.grid = {"columns": 5, "rows": 3}
        with self.assertRaisesRegex(ProfileError, "8 × 4"):
            await self.maker.offer()
        self.deck.fail_at = lambda *_: True
        with self.assertLogs("hubmods.profiles", "WARNING"), self.assertRaisesRegex(ProfileError, "does not answer"):
            await self.maker.offer()
        self.deck.program.unlink()
        with self.assertRaisesRegex(ProfileError, "newer"):
            await self.maker.offer()


class TablesTest(unittest.TestCase):
    def test_every_table_fits(self):
        for app in APPS:
            keys = read(app.table)
            if app.table is not EXPLORER:
                self.assertEqual((len(keys), len(layout(app.table, None)), len(layout(app.table, "x"))), (24, 30, 31), app.name)
            presses = [str(key.settings) for key in keys]
            self.assertEqual(len(presses), len(set(presses)), f"{app.name} has two keys for one shortcut")
            for key in keys:
                self.assertEqual(key.action, HOTKEY)
                self.assertLessEqual(len(key.label), 10, key.label)
                self.assertIn(key.colour, key_icons.COLOURS)

    def test_windows_10_has_other_symbols(self):
        with mock.patch.object(key_icons, "SYMBOLS", ("missing.ttf", "segmdl2.ttf")):
            self.assertEqual(key_icons.symbol_font().name, "segmdl2.ttf")


if __name__ == "__main__":
    unittest.main()
