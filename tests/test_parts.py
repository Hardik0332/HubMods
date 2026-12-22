import asyncio
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import aiohttp

from hubmods import relay
from hubmods.clock import Idle, is_between, time_text
from hubmods.engine import Engine
from hubmods.keeper import DASHCAST, Hub, Lost, Plan
from hubmods.models import MODELS
from hubmods.settings import DEFAULTS, Settings
from hubmods.web import HubPage

CLOCK = "E8C28D3C"
NIGHT = {"when": "night", "after": 5, "from": "23:00", "to": "07:00"}
HUB, OTHER = "3083479e-0000-4000-8000-000000000001", "3083479e-0000-4000-8000-000000000002"


class SettingsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name) / "new"

    def test_saved_and_loaded(self):
        settings = Settings(self.folder)
        self.assertEqual(settings.values, DEFAULTS)
        settings.update({"layout": "custom", "custom": [4, 3], "hub": {"host": "10.0.0.5", "name": "Küche", "id": HUB}})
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
            {"hub": {"host": "10.0.0.5", "name": "", "id": "mine"}},
            {"show": 1}, {"unknown": 1}, {"gap": 5, "radius": 99}, {"clock": NIGHT | {"when": "noon"}},
            {"clock": NIGHT | {"after": 0}}, {"clock": NIGHT | {"from": "24:00"}}, {"clock": {"when": "night"}},
        ):  # fmt: skip
            with self.assertRaises(ValueError, msg=wrong):
                settings.update(wrong)
        self.assertEqual(settings.values, DEFAULTS)

    def test_hub_saved_before_it_had_an_id(self):
        self.folder.mkdir()
        (self.folder / "settings.json").write_text('{"hub": {"host": "10.0.0.5", "name": "Hub"}}', encoding="utf-8")
        self.assertEqual(Settings(self.folder)["hub"], {"host": "10.0.0.5", "name": "Hub", "id": ""})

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


class LostTest(unittest.TestCase):
    def test_looks_after_a_while_and_not_all_the_time(self):
        lost = Lost()
        self.assertFalse(lost.due(0, True))
        self.assertEqual([now for now in range(1, 150) if lost.due(now, False)], [11, 71, 131])
        lost.due(150, True)
        self.assertEqual([now for now in range(151, 200) if lost.due(now, False)], [161])


class HubTest(unittest.TestCase):
    def test_a_hub_that_is_off_does_not_stop_everything(self):
        with mock.patch("urllib.request.urlopen", side_effect=AssertionError("asked the Hub")):
            hub = Hub("192.0.2.1")
        self.assertFalse(hub.connected)


class FakeHub:
    """Stands for the Hub at one address."""

    there: dict[str, str] = {}  # address: id of the device that has it
    made: list["FakeHub"] = []

    def __init__(self, host):
        self.host, self.id, self.app, self.app_name, self.opened = host, None, CLOCK, "", []
        self.made.append(self)

    connected = property(lambda self: self.host in self.there)

    def connect(self): ...
    def disconnect(self): ...
    def close(self): ...

    def identify(self):
        self.id = self.there[self.host]

    def open(self, url):
        self.opened.append(url)


class MovedHubTest(unittest.IsolatedAsyncioTestCase):
    async def run_engine(self, hub, there, until):
        """Lets the engine keep the deck on the Hub until `until(engine)` is true."""
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        settings = Settings(Path(folder.name))
        settings.update({"hub": hub})
        FakeHub.there, FakeHub.made = there, []

        def locate(id):
            return next((host for host, device in there.items() if device == id), "")

        with (
            mock.patch("hubmods.engine.Hub", FakeHub), mock.patch("hubmods.engine.keeper.locate", locate),
            mock.patch("hubmods.engine.POLL_SECONDS", 0.01), mock.patch.object(Lost, "WAIT", 0.05),
        ):  # fmt: skip
            engine = Engine(settings)
            task = asyncio.create_task(engine._keep_on_hub())
            try:
                async with asyncio.timeout(5):
                    while not until(engine):
                        self.assertFalse(task.done())
                        await asyncio.sleep(0.01)
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
        return Settings(Path(folder.name))["hub"], {hub.host: len(hub.opened) for hub in FakeHub.made}

    async def test_learns_the_id(self):
        old = {"host": "127.0.0.2", "name": "Hub", "id": ""}
        saved, opened = await self.run_engine(old, {"127.0.0.2": HUB}, lambda e: e.hub_state == "opening")
        self.assertEqual((saved, opened), (old | {"id": HUB}, {"127.0.0.2": 1}))

    async def test_follows_the_hub_to_a_new_address(self):
        hub = {"host": "127.0.0.2", "name": "Hub", "id": HUB}
        saved, opened = await self.run_engine(hub, {"127.0.0.3": HUB}, lambda e: e.hub_state == "opening")
        self.assertEqual((saved, opened), (hub | {"host": "127.0.0.3"}, {"127.0.0.2": 0, "127.0.0.3": 1}))

    async def test_leaves_another_device_alone(self):
        hub = {"host": "127.0.0.2", "name": "Hub", "id": HUB}
        there = {"127.0.0.2": OTHER, "127.0.0.3": HUB}
        with self.assertLogs("hubmods.engine", "WARNING"):
            saved, opened = await self.run_engine(hub, there, lambda e: e.hub_state == "opening")
        self.assertEqual((saved["host"], opened), ("127.0.0.3", {"127.0.0.2": 0, "127.0.0.3": 1}))


class ClockTest(unittest.TestCase):
    def test_hours(self):
        at = lambda text: int(text[:2]) * 60 + int(text[3:])  # noqa: E731
        for now, start, end, inside in (
            ("23:00", "23:00", "07:00", True), ("06:59", "23:00", "07:00", True), ("07:00", "23:00", "07:00", False),
            ("12:00", "23:00", "07:00", False), ("13:00", "13:00", "14:30", True), ("14:30", "13:00", "14:30", False),
            ("00:00", "13:00", "14:30", False), ("12:00", "08:00", "08:00", True),
        ):  # fmt: skip
            self.assertEqual(is_between(at(now), start, end), inside, (now, start, end))

    def test_waits_for_the_last_touch(self):
        idle, midnight, noon = Idle(1000), 0, 720
        self.assertFalse(idle.wants_clock(1299, midnight, NIGHT))
        self.assertTrue(idle.wants_clock(1300, midnight, NIGHT))
        self.assertFalse(idle.wants_clock(1300, noon, NIGHT))
        self.assertTrue(idle.wants_clock(1300, noon, NIGHT | {"when": "always"}))
        self.assertFalse(idle.wants_clock(99999, midnight, NIGHT | {"when": "never"}))
        idle.touch(1300)
        self.assertFalse(idle.wants_clock(1599, midnight, NIGHT))

    def test_time_has_no_seconds(self):
        self.assertRegex(time_text(), r"\d{1,2}\D\d\d(\D*)$")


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

    async def test_dials_and_strip(self):
        told = []
        self.page.on_dial = lambda *event: told.append(("dial", *event))
        self.page.on_turn = lambda *event: told.append(("turn", *event))
        self.page.on_strip = lambda *event: told.append(("strip", *event))
        async with self.http.ws_connect(self.url + "/ws") as socket:
            await socket.send_json({"t": "dial", "d": 0, "down": True})  # this deck has none
            await self.read(socket)
            self.assertEqual(told, [])
            self.page.set_grid(MODELS["plus"], (4, 2))
            layout = (await self.read(socket))[0]["layout"]
            self.assertEqual((layout["dials"], layout["strip"], len(layout["keys"])), (4, [800, 100], 8))
            for message in (
                {"t": "turn", "d": 3, "by": -2}, {"t": "turn", "d": 4, "by": 1}, {"t": "turn", "d": 0, "by": 0},
                {"t": "turn", "d": 0, "by": 1.5}, {"t": "strip", "how": "tap", "x": 10, "y": 20},
                {"t": "strip", "how": "swipe", "x": 700, "y": 20}, {"t": "strip", "how": "smash", "x": 1, "y": 1},
                {"t": "strip", "how": "swipe", "x": 700, "y": 20, "x2": 100, "y2": 30},
                {"t": "dial", "d": 1, "down": False}, {"t": "dial", "d": 2, "down": True},
            ):  # fmt: skip
                await socket.send_json(message)
            await self.read(socket)
        await asyncio.sleep(0.05)
        self.assertEqual(told, [
            ("turn", 3, -2), ("strip", "tap", (10, 20), None), ("strip", "swipe", (700, 20), (100, 30)),
            ("dial", 2, True), ("dial", 2, False),  # let go when the page went away
        ])  # fmt: skip

    async def test_touch_points(self):
        self.page.set_grid(MODELS["neo"], (4, 2))
        self.page.set_point(1, b"\xa1\xc5\xff")
        async with self.http.ws_connect(self.url + "/ws") as socket:
            messages, _ = await self.read(socket)
            self.assertEqual((messages["layout"]["points"], messages["points"]["colours"]), (2, ["#000000", "#a1c5ff"]))
            for key in (9, 10):
                await socket.send_json({"t": "key", "k": key, "down": True})
            await self.read(socket)
        await asyncio.sleep(0.05)
        self.assertEqual(self.pressed, [(9, True), (9, False)])
        self.page.set_grid(MODELS["xl"], (8, 4))
        self.assertEqual((self.page.points, self.page._layout()["points"]), ({}, 0))

    async def test_the_strip_does_not_grow_for_ever(self):
        self.page.set_grid(MODELS["plusxl"], (9, 4))
        for x in range(200):
            self.page.strip_image((x, 0, 50, 50), b"x")
        self.assertLessEqual(len(self.page.strip), 60)
        self.assertIn((199, 0, 50, 50), self.page.strip)

    async def test_a_new_page_gets_the_strip(self):
        self.page.set_grid(MODELS["plus"], (4, 2))
        self.page.strip_image((200, 0, 200, 100), b"old")
        self.page.strip_image((250, 10, 20, 20), b"part")
        self.page.strip_image((400, 0, 200, 100), b"other")
        self.page.strip_image((200, 0, 200, 100), b"new")  # covers the first two
        self.assertEqual(list(self.page.strip.items()), [((400, 0, 200, 100), b"other"), ((200, 0, 200, 100), b"new")])
        async with self.http.ws_connect(self.url + "/ws") as socket:
            found = []
            while len(found) < 2:
                message = await socket.receive(timeout=2)
                if message.type == aiohttp.WSMsgType.BINARY:
                    found.append(message.data)
        self.assertEqual(found[1], bytes.fromhex("0200 c800 0000 c800 6400") + b"new")

    async def test_a_touch_on_the_clock_presses_nothing(self):
        touches = []

        def touched():
            touches.append(self.page.clock)
            self.page.set_clock(None)

        self.page.on_touch = touched
        async with self.http.ws_connect(self.url + "/ws") as socket:
            self.assertIsNone((await self.read(socket))[0]["clock"]["text"])
            self.page.set_clock("23:15")
            self.assertEqual((await self.read(socket))[0]["clock"]["text"], "23:15")
            await socket.send_json({"t": "wake"})
            self.assertIsNone((await self.read(socket))[0]["clock"]["text"])
            self.page.set_clock("23:16")  # comes up while a finger is on its way to a key
            for down in (True, False):
                await socket.send_json({"t": "key", "k": 3, "down": down})
            await self.read(socket)
            self.assertEqual((touches, self.pressed), (["23:15", "23:16"], []))
            for down in (True, False):
                await socket.send_json({"t": "key", "k": 3, "down": down})
            await self.read(socket)
        self.assertEqual(self.pressed, [(3, True), (3, False)])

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
