import asyncio
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import aiohttp

from hubmods import relay
from hubmods.engine import Engine
from hubmods.keeper import DASHCAST, Plan
from hubmods.models import MODELS
from hubmods.settings import DEFAULTS, Settings
from hubmods.web import HubPage

CLOCK = "E8C28D3C"


class SettingsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / "new"

    def test_saved_and_loaded(self):
        settings = Settings(self.folder)
        self.assertEqual(settings.values, DEFAULTS)
        settings.update({"layout": "custom", "custom": [4, 3], "hub": {"host": "10.0.0.5", "name": "Küche"}})
        again = Settings(self.folder)
        self.assertEqual(again.values, settings.values)
        self.assertEqual((again.model.id, again.grid), ("xl", (4, 3)))
        again.update({"layout": "mk2"})
        self.assertEqual((again.model.id, again.grid), ("mk2", (5, 3)))

    def test_wrong_changes_change_nothing(self):
        settings = Settings(self.folder)
        for wrong in (
            {"layout": "xxl"}, {"layout": ["xl"]}, {"custom": [9, 1]}, {"custom": [0, 1]}, {"custom": [True, 1]},
            {"custom": [1]}, {"gap": "12"}, {"gap": 41}, {"radius": -1}, {"background": "red"},
            {"background": "#00000g"}, {"hub": {"host": "evil.example", "name": ""}}, {"hub": {"host": "10.0.0.5"}},
            {"show": 1}, {"unknown": 1}, {"gap": 5, "radius": 99}, {"paired": "wsl.local"},
        ):  # fmt: skip
            with self.assertRaises(ValueError, msg=wrong):
                settings.update(wrong)
        self.assertEqual(settings.values, DEFAULTS)

    def test_damaged_file(self):
        self.folder.mkdir()
        path = self.folder / "settings.json"
        for text in ("", "{", "[1]", '{"gap": "x", "radius": 20, "old": 1}'):
            path.write_text(text)
            settings = Settings(self.folder)
            self.assertEqual(settings["gap"], DEFAULTS["gap"])
        self.assertEqual(settings["radius"], 20)

    def test_serials_stay(self):
        first = Settings(self.folder).serial("deck-xl")
        self.assertRegex(first, r"^ND[A-Z0-9]{12}$")
        self.assertEqual(Settings(self.folder).serial("deck-xl"), first)
        self.assertNotEqual(Settings(self.folder).serial("deck-mk2"), first)


class MovedAddressTest(unittest.TestCase):
    """Stream Deck keeps trying only the address it was given."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.engine = Engine(Settings(self.folder))
        connected = mock.patch.object(type(self.engine.dock), "app_connected", new_callable=mock.PropertyMock)
        self.connected = connected.start()
        self.addCleanup(connected.stop)

    def connect(self, address):
        self.engine.relay.address = address
        self.connected.return_value = True
        self.engine._app_changed(True)
        self.connected.return_value = False
        self.engine._app_changed(False)

    def test_remembers_where_the_app_found_the_deck(self):
        self.assertEqual(self.engine.status()["moved_from"], "")  # never connected: nothing to say
        self.connect("172.18.71.36")
        self.assertEqual(Settings(self.folder)["paired"], "172.18.71.36")
        self.assertEqual(self.engine.status()["moved_from"], "")  # same address: it reconnects by itself

    def test_says_when_the_address_changed(self):
        self.connect("172.18.71.36")
        self.engine.relay.address = "172.18.70.50"
        self.assertEqual(self.engine.status()["moved_from"], "172.18.71.36")
        self.engine.relay.address = ""
        self.assertEqual(self.engine.status()["moved_from"], "")  # relay not running: another message
        self.connect("172.18.70.50")
        self.assertEqual(self.engine.status()["moved_from"], "")
        self.assertEqual(Settings(self.folder)["paired"], "172.18.70.50")


class RelayTest(unittest.TestCase):
    def wsl(self, answers):
        """Stands in for wsl.exe: {first words of the arguments: (exit code, output)}"""

        def run(command, **_):
            text = " ".join(command[1:])
            code, output = next((answer for start, answer in answers.items() if text.startswith(start)), (1, b""))
            return subprocess.CompletedProcess(command, code, output, b"")

        return mock.patch.object(relay.subprocess, "run", run)

    def test_finds_a_system_with_python(self):
        names = "docker-desktop\r\nDebian\r\nUbuntu\r\n".encode("utf-16-le")
        with self.wsl({"--list": (0, names), "-d Ubuntu": (0, b"/usr/bin/python3\n")}):
            self.assertEqual(relay.find_distro(""), "Ubuntu")
        self.assertEqual(relay.find_distro("Mine"), "Mine")

    def test_says_when_installing_wsl_helps(self):
        for answers in ({}, {"--list": (0, b"")}, {"--list": (0, "docker-desktop\r\nDebian\r\n".encode("utf-16-le"))}):
            with self.wsl(answers), self.assertRaises(relay.RelayError) as caught:
                relay.find_distro("")
            self.assertTrue(caught.exception.missing)
        with mock.patch.object(relay.subprocess, "run", side_effect=FileNotFoundError):
            with self.assertRaises(relay.RelayError) as caught:
                relay.find_distro("")
        self.assertTrue(caught.exception.missing)

    def test_addresses(self):
        route = (0, b"default via 172.20.0.1 dev eth0 proto kernel \n")
        good = {"-d U --exec hostname": (0, b"172.20.5.6 fd00::1 \n"), "-d U --exec ip": route}
        with self.wsl(good):
            self.assertEqual(relay.addresses("U"), ("172.20.5.6", "172.20.0.1"))
        with self.wsl(good), mock.patch.object(relay.socket, "gethostbyname_ex", return_value=("", [], ["172.20.5.6"])):
            with self.assertRaisesRegex(relay.RelayError, "shares the address"):
                relay.addresses("U")
        with self.wsl({"-d U --exec hostname": (0, b"\n"), "-d U --exec ip": route}):
            with self.assertRaisesRegex(relay.RelayError, "no network"):
                relay.addresses("U")


class PlanTest(unittest.TestCase):
    def test_opens_at_once_then_leaves_it_alone(self):
        plan = Plan()
        self.assertEqual(plan.next(0, True, CLOCK, False, 0), "open")
        self.assertIsNone(plan.next(2, True, CLOCK, False, 0))
        self.assertIsNone(plan.next(4, True, DASHCAST, False, 0))
        for now in range(6, 5000, 2):
            self.assertIsNone(plan.next(now, True, DASHCAST, True, 0))

    def test_comes_back_after_another_app(self):
        plan = Plan()
        plan.next(0, True, CLOCK, False, 0)
        plan.next(100, True, DASHCAST, True, 0)
        self.assertIsNone(plan.next(102, True, "YouTube", False, 0))
        self.assertIsNone(plan.next(900, True, "YouTube", False, 0))
        self.assertIsNone(plan.next(902, True, CLOCK, False, 0))  # not at once: something may follow
        self.assertEqual(plan.next(911, True, CLOCK, False, 0), "open")

    def test_does_not_chime_all_the_time(self):
        plan, opened = Plan(), []
        for now in range(0, 200, 2):  # the Hub throws the page out again and again
            if plan.next(now, True, CLOCK, False, 0) == "open":
                opened.append(now)
        self.assertLessEqual(len(opened), 5)

    def test_dead_or_covered_page_is_closed_and_reopened(self):
        plan = Plan()
        plan.next(0, True, CLOCK, False, 0)
        plan.next(10, True, DASHCAST, True, 0)
        self.assertIsNone(plan.next(40, True, DASHCAST, False, 0))
        self.assertEqual(plan.next(52, True, DASHCAST, False, 0), "close")
        self.assertIsNone(plan.next(54, True, DASHCAST, False, 0))
        self.assertEqual(plan.next(56, True, CLOCK, False, 0), "open")
        plan.next(60, True, DASHCAST, True, 0)
        self.assertIsNone(plan.next(80, True, DASHCAST, True, 20))
        self.assertEqual(plan.next(92, True, DASHCAST, True, 32), "close")

    def test_not_wanted(self):
        plan = Plan()
        self.assertIsNone(plan.next(0, False, CLOCK, False, 0))
        self.assertEqual(plan.next(2, True, CLOCK, False, 0), "open")
        self.assertEqual(plan.next(8, False, DASHCAST, True, 0), "close")
        self.assertIsNone(plan.next(10, False, "YouTube", False, 0))
        self.assertEqual(plan.next(12, True, CLOCK, False, 0), "open")  # asked for: no waiting

    def test_page_left_from_before(self):
        self.assertIsNone(Plan().next(0, True, DASHCAST, True, 0))
        plan = Plan()
        self.assertIsNone(plan.next(0, True, DASHCAST, False, 0))  # it may still connect
        self.assertIsNone(plan.next(4, True, DASHCAST, True, 0))
        plan = Plan()
        self.assertIsNone(plan.next(0, True, DASHCAST, False, 0))
        self.assertEqual(plan.next(42, True, DASHCAST, False, 0), "close")
        self.assertEqual(plan.next(44, True, CLOCK, False, 0), "open")


class PageTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.pressed = []
        look = {"gap": 12, "radius": 14, "background": "#000000"}
        self.page = HubPage(MODELS["xl"], (8, 4), look, lambda key, down: self.pressed.append((key, down)))
        await self.page.start("127.0.0.1", 0)
        self.url = "http://127.0.0.1:%d" % self.page._runner.addresses[0][1]
        self.http = aiohttp.ClientSession()

    async def asyncTearDown(self):
        await self.http.close()
        await self.page.stop()

    async def read(self, socket):
        """Everything the page is sent until nothing more comes: ({type: message}, {key: image})"""
        messages, images = {}, {}
        while True:
            try:
                message = await socket.receive(timeout=0.2)
            except asyncio.TimeoutError:
                return messages, images
            if message.type == aiohttp.WSMsgType.BINARY:
                images[message.data[1]] = message.data[2:]
            else:
                data = json.loads(message.data)
                messages[data["t"]] = data

    async def test_custom_grid_is_the_top_left_of_the_deck(self):
        for key in range(32):
            self.page.image(key, bytes([key]))
        async with self.http.ws_connect(self.url + "/ws") as socket:
            messages, images = await self.read(socket)
            self.assertEqual((messages["layout"]["keys"], len(images)), (list(range(32)), 32))
            self.page.set_grid(MODELS["xl"], (3, 2))
            messages, images = await self.read(socket)
            self.assertEqual(messages["layout"]["keys"], [0, 1, 2, 8, 9, 10])
            self.assertEqual(images, {key: bytes([key]) for key in (0, 1, 2, 8, 9, 10)})
            for key in (9, 3, 16, -1, 99, True, "1"):
                await socket.send_json({"t": "key", "k": key, "down": True})
            self.page.image(31, b"x")
            self.page.image(8, b"y")
            self.assertEqual((await self.read(socket))[1], {8: b"y"})
        self.assertEqual(self.pressed[0], (9, True))
        await asyncio.sleep(0.05)
        self.assertEqual(self.pressed, [(9, True), (9, False)])  # released when the page went away

    async def test_changing_the_deck_drops_its_pictures(self):
        self.page.image(0, b"xl")
        self.page.set_grid(MODELS["mk2"], (5, 3))
        async with self.http.ws_connect(self.url + "/ws") as socket:
            messages, images = await self.read(socket)
        self.assertEqual((len(messages["layout"]["keys"]), images), (15, {}))

    async def test_hidden_counts_only_on_the_hub(self):
        async with self.http.ws_connect(self.url + "/ws") as socket:
            await socket.send_json({"t": "beat", "visible": "hidden"})
            await self.read(socket)
            self.assertEqual((self.page.on_hub, self.page.hidden_for), (False, 0))
            self.page.hub_host = "127.0.0.1"
            self.assertTrue(self.page.on_hub)
            self.assertGreater(self.page.hidden_for, 0)
            await socket.send_json({"t": "beat", "visible": "visible"})
            await self.read(socket)
            self.assertEqual(self.page.hidden_for, 0)

    async def test_strangers_are_refused(self):
        with self.assertRaises(aiohttp.WSServerHandshakeError):
            await self.http.ws_connect(self.url + "/ws", origin="http://evil.example")
        async with self.http.get(self.url + "/deck.js") as response:
            self.assertEqual((response.status, response.headers["Cache-Control"]), (200, "no-store"))
        async with self.http.get(self.url + "/../data/serials.json") as response:
            self.assertEqual(response.status, 404)


if __name__ == "__main__":
    unittest.main()
