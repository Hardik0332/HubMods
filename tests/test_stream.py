import asyncio
import io
import struct
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

import aiohttp
from PIL import Image

from hubmods import stream as streams
from hubmods.display import Monitor, choose, fit
from hubmods.models import MODELS
from hubmods.stream import ScreenStream, Viewer
from hubmods.web import HubPage

MAIN = Monitor("A", "Main", 0, 0, 2000, 1000, True)
SIDE = Monitor("B", "Side", -800, 100, 800, 600, False)


class Windows:
    """Plays Windows: two screens, whose picture the test paints."""

    def __init__(self):
        self.thread = ThreadPoolExecutor(1)
        self.found = [MAIN, SIDE]
        self.painted, self.open, self.touches, self.locked = [], 0, [], False

    def monitors(self):
        return self.found

    def Grabber(self, monitor, size):  # noqa: N802
        windows = self
        windows.open += 1

        class Grabber:
            def grab(self):
                if windows.locked:
                    return None
                image = Image.new("RGB", size, "navy")
                for box, colour in windows.painted:
                    image.paste(colour, box)
                return image

            def close(self):
                windows.open -= 1

        return Grabber()

    def Touch(self):  # noqa: N802
        touches = self.touches
        return mock.Mock(
            finger=lambda *event: touches.append(event), hold=lambda: None, lift_all=lambda: touches.append("lift")
        )


class StreamTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.windows = Windows()
        self.choice = {"monitor": "", "touch": True, "quality": 70, "button": False}
        self.stream = ScreenStream(self.choice, self.windows)
        for name, value in (("QUICK", 0.005), ("CALM", 0.005), ("LOOK_AGAIN", 0.02), ("STILL", 0.06)):
            fast = mock.patch.object(streams, name, value)
            fast.start()
            self.addCleanup(fast.stop)
        self.task = asyncio.create_task(self.stream.run())
        self.sent = []
        self.viewer = Viewer(self.sent.append, room=(1000, 600))
        self.stream.join(self.viewer)

    async def asyncTearDown(self):
        self.task.cancel()
        await asyncio.gather(self.task, return_exceptions=True)
        self.assertEqual(self.windows.open, 0)  # nothing of Windows is left open
        self.windows.thread.shutdown()

    async def until(self, wanted):
        async with asyncio.timeout(3):
            while not wanted():
                self.assertFalse(self.task.done())
                await asyncio.sleep(0.002)

    def pictures(self):
        found = []
        for each in self.sent:
            if isinstance(each, bytes):
                kind, _, x, y, width, height = struct.unpack_from("<BB4H", each)
                picture = Image.open(io.BytesIO(each[10:]))
                self.assertEqual((kind, picture.size), (3, (width, height)))
                found.append((x, y, width, height))
        return found

    async def test_first_all_then_only_what_changed(self):
        await asyncio.sleep(0.05)
        self.assertEqual(self.sent, [])  # turned off
        self.stream.turn(True)
        await self.until(self.pictures)
        self.assertEqual((self.sent[0], self.pictures()), ({"t": "screen", "w": 1000, "h": 500}, [(0, 0, 1000, 500)]))
        self.stream.drawn(self.viewer)
        await self.until(lambda: len(self.pictures()) == 2)
        self.assertEqual(self.pictures()[1], (0, 0, 1000, 500))  # once more, sharp
        self.assertGreater(len(self.sent[2]), len(self.sent[1]))
        self.stream.drawn(self.viewer)
        await asyncio.sleep(0.15)
        self.assertEqual(len(self.pictures()), 2)  # nothing moved, nothing sent
        self.windows.painted = [((100, 50, 140, 70), "red")]
        await self.until(lambda: len(self.pictures()) == 3)
        self.assertEqual(self.pictures()[2], (80, 32, 80, 48))  # whole blocks around it

    async def test_a_slow_display_skips_pictures_but_misses_nothing(self):
        self.stream.turn(True)
        await self.until(self.pictures)
        for x in range(0, 300, 20):  # it confirms nothing meanwhile
            self.windows.painted = [((x, 0, x + 20, 20), "red")]
            await asyncio.sleep(0.01)
        self.assertEqual(len(self.pictures()), 2)
        self.stream.drawn(self.viewer)
        await self.until(lambda: len(self.pictures()) == 3)
        x, _, width, _ = self.pictures()[2]
        self.assertLessEqual(x, 40)  # one picture with all that changed since
        self.assertEqual(x + width, 320)

    async def test_follows_the_screens(self):
        self.choice["monitor"] = "B"
        self.stream.turn(True)
        await self.until(self.pictures)
        self.assertEqual(self.sent[0], {"t": "screen", "w": 800, "h": 600})
        self.stream.drawn(self.viewer)
        self.windows.found = [MAIN]  # unplugged
        await self.until(lambda: {"t": "screen", "w": 1000, "h": 500} in self.sent)
        self.windows.locked = True
        await asyncio.sleep(0.05)
        self.windows.locked = False
        self.assertFalse(self.task.done())
        self.stream.turn(False)
        await self.until(lambda: self.windows.open == 0)

    async def test_touches(self):
        self.choice["monitor"] = "B"
        self.stream.turn(True)
        await self.until(self.pictures)
        other = Viewer(self.sent.append)
        self.stream.join(other)
        self.stream.finger(self.viewer, 0, "down", 0.5, 0.5)
        self.stream.finger(other, 0, "down", 1, 1)  # another device, so another finger for Windows
        self.stream.finger(self.viewer, 0, "move", 0, 0)
        self.stream.finger(self.viewer, 7, "move", 0, 0)  # never went down
        self.stream.finger(self.viewer, 0, "up", 0, 0)
        self.stream.leave(other)
        self.choice["touch"] = False
        self.stream.finger(self.viewer, 0, "down", 0.5, 0.5)
        await self.until(lambda: len(self.windows.touches) >= 5)
        self.assertEqual(self.windows.touches, [
            (0, "down", (-400, 400)), (1, "down", (-1, 699)), (0, "move", (-800, 100)), (0, "up", (-800, 100)),
            (1, "up", (-800, 100)),
        ])  # fmt: skip


class SizesTest(unittest.TestCase):
    def test_whole_blocks(self):
        self.assertEqual(streams.whole_blocks((0, 0, 5, 5), (1000, 500)), (0, 0, 16, 16))
        self.assertEqual(streams.whole_blocks((100, 50, 999, 499), (1000, 500)), (80, 32, 1000, 500))
        self.assertEqual(streams.join((1, 2, 3, 4), None), (1, 2, 3, 4))

    def test_choice_and_fit(self):
        self.assertEqual([choose([MAIN, SIDE], name) for name in ("B", "", "gone")], [SIDE, MAIN, MAIN])
        self.assertIsNone(choose([], "A"))
        self.assertEqual(fit((2560, 1440), (1024, 600)), (1024, 576))
        self.assertEqual(fit((800, 600), (1920, 1080)), (800, 600))  # never enlarged


class ModeTest(unittest.IsolatedAsyncioTestCase):
    async def test_switching_between_deck_and_display(self):
        pressed, modes = [], []
        look = {"gap": 12, "radius": 14, "background": "#000000"}
        page = HubPage(MODELS["xl"], (8, 4), look, lambda key, down: pressed.append((key, down)))
        page.stream = mock.Mock()
        page.on_mode = modes.append
        await page.start("127.0.0.1", 0)
        url = "http://127.0.0.1:%d/ws" % page._runner.addresses[0][1]

        async def last_mode(socket):
            found = None
            while True:
                try:
                    message = await socket.receive(timeout=0.2)
                except asyncio.TimeoutError:
                    return found
                if message.type == aiohttp.WSMsgType.TEXT and message.json()["t"] == "mode":
                    found = message.json()

        async with aiohttp.ClientSession() as http, http.ws_connect(url) as socket:
            self.assertEqual(await last_mode(socket), {"t": "mode", "mode": "deck", "button": False})
            await socket.send_json({"t": "mode", "to": "display"})  # there is no button for it
            await socket.send_json({"t": "finger", "n": 0, "k": "down", "x": 0.5, "y": 0.5})  # nor a picture
            await socket.send_json({"t": "key", "k": 1, "down": True})
            await last_mode(socket)
            self.assertEqual((modes, pressed), ([], [(1, True)]))
            page.stream.finger.assert_not_called()
            page.set_mode("display", False)
            self.assertEqual(pressed[-1], (1, False))  # let go
            self.assertEqual(await last_mode(socket), {"t": "mode", "mode": "display", "button": True})
            for message in (
                {"t": "key", "k": 2, "down": True}, {"t": "room", "w": 1024, "h": 600}, {"t": "drawn"},
                {"t": "finger", "n": 0, "k": "down", "x": 0.5, "y": 0.5}, {"t": "finger", "n": 0, "k": "down", "x": 2, "y": 0},
                {"t": "finger", "n": 0, "k": "poke", "x": 0, "y": 0}, {"t": "mode", "to": "deck"},
            ):  # fmt: skip
                await socket.send_json(message)
            await last_mode(socket)
        self.assertEqual((len(pressed), modes), (2, ["deck"]))
        page.stream.finger.assert_called_once_with(mock.ANY, 0, "down", 0.5, 0.5)
        self.assertEqual(page.stream.join.call_args.args[0].room, (1024, 600))
        await page.stop()
        page.stream.leave.assert_called_once()


if __name__ == "__main__":
    unittest.main()
