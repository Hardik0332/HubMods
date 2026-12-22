import asyncio
import struct
import unittest

from hubmods.cora import ACK, OP_GET, OP_SEND, RESULT, VERBATIM, WANTS_ACK, Frame, FrameReader
from hubmods.dock import Dock
from hubmods.models import MODELS

# What a real Network Dock with an MK.2 said about itself (serial replaced).
REAL_MK2 = bytes.fromhex("010b7c0002 0305 00 4800 4800 e001 1001 0405010404 0000000000 d90f 8000") + (
    b"Elgato".ljust(32, b"\0") + b"Stream Deck MK.2".ljust(32, b"\0") + b"ND123456789012".ljust(32, b"\0") + b"\x21\x4e"
)


def image_pages(key: int, jpeg: bytes) -> list[bytes]:
    size = 1016
    parts = [jpeg[i : i + size] for i in range(0, len(jpeg), size)]
    return [
        (struct.pack("<BBBBHH", 2, 7, key, page == len(parts) - 1, len(part), page) + part).ljust(1024, b"\0")
        for page, part in enumerate(parts)
    ]


class App:
    """Plays the Elgato app's part on one connection."""

    @classmethod
    async def connect(cls, host: str, port: int) -> "App":
        self = cls()
        self.reader, self.writer = await asyncio.open_connection(host, port)
        self.frames, self.waiting = FrameReader(), []
        return self

    def send(self, payload: bytes, flags: int = 0, op: int = 0, id: int = 0) -> None:
        self.writer.write(Frame(payload, flags, op, id).encode())

    async def receive(self, keepalives: bool = False) -> Frame:
        async with asyncio.timeout(5):
            while True:
                while self.waiting:
                    frame = self.waiting.pop(0)
                    if keepalives or frame.payload[:2] != b"\x01\x0a":
                        return frame
                data = await self.reader.read(65536)
                if not data:
                    raise ConnectionError("closed")
                self.waiting += self.frames.feed(data)

    async def ask(self, report: int) -> Frame:
        self.send(bytes([3, report]).ljust(1024, b"\0"))
        return await self.receive()


class FrameTest(unittest.TestCase):
    def test_any_split(self):
        frames = [Frame(b"abc", 0x8200, 1, 7), Frame(b"", 0, 0, 1), Frame(bytes(1024), 0xC000, 2, 99)]
        stream = b"".join(frame.encode() for frame in frames)
        for size in (1, 3, 17, 1000, len(stream)):
            reader, found = FrameReader(), []
            for i in range(0, len(stream), size):
                found += reader.feed(stream[i : i + size])
            self.assertEqual(found, frames, size)

    def test_recovers_from_garbage(self):
        good = Frame(b"ok")
        huge = Frame(b"").encode()[:12] + b"\xff\xff\xff\x7f"
        self.assertEqual(FrameReader().feed(b"junk\x43\x93" + huge + good.encode()), [good])


class DockTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.images, self.cleared, self.brightness, self.app = [], [], [], []
        self.dock = Dock(
            MODELS["mk2"], "ND123456789012", "ND210987654321", 20001,
            lambda key, jpeg: self.images.append((key, jpeg)),
            self.cleared.append, self.brightness.append, self.app.append,
        )  # fmt: skip
        self.ports = await self.dock.start("127.0.0.1", 0, 0)
        self.connections = []

    async def asyncTearDown(self):
        for connection in self.connections:
            connection.writer.close()
        await self.dock.stop()

    async def connect(self, door: int) -> App:
        app = await App.connect("127.0.0.1", self.ports[door])
        self.connections.append(app)
        return app

    async def test_dock_speaks_first(self):
        app = await self.connect(0)
        self.assertEqual((await app.receive(keepalives=True)).payload[:6], bytes.fromhex("010a02000100"))

    async def test_dock_answers_like_the_real_one(self):
        app = await self.connect(0)
        self.assertEqual((await app.ask(0x83)).payload[:16], bytes.fromhex("0383000062856235") + b"1.01.013")
        self.assertEqual((await app.ask(0x87)).payload[:6], bytes.fromhex("038700020002"))
        self.assertEqual((await app.ask(0x8F)).payload[:5], bytes.fromhex("038f020001"))
        self.assertEqual((await app.ask(0x84)).payload[:18], b"\x03\x84\x00\x0eND210987654321")
        deck = await app.ask(0x1C)
        self.assertEqual(deck.payload, REAL_MK2.ljust(512, b"\0"))
        self.assertEqual((deck.flags, deck.op), (0, 0))

    async def test_deck_reports(self):
        app = await self.connect(1)
        for id, report, expected in (
            (1971, 5, bytes.fromhex("050cb2cdb135") + b"1.02.000"),
            (1972, 0x0B, bytes.fromhex("0b024004")),
            (1973, 6, b"\x06\x0eND123456789012"),
        ):
            app.send(bytes([report]).ljust(32, b"\0"), VERBATIM | WANTS_ACK, OP_GET, id)
            frame = await app.receive()
            self.assertEqual(frame, Frame(expected.ljust(32, b"\0"), VERBATIM | RESULT, 0, id))

    async def test_image_and_acks(self):
        app = await self.connect(1)
        jpeg = bytes(range(256)) * 10  # three pages
        for id, page in enumerate(image_pages(14, jpeg)):
            app.send(page, VERBATIM | WANTS_ACK, 0, id)
            self.assertEqual(await app.receive(), Frame(bytes(4), VERBATIM | ACK, 0, id))
        self.assertEqual(self.images, [(14, jpeg)])

    async def test_brightness_and_clear(self):
        app = await self.connect(1)
        app.send(bytes([3, 8, 43]).ljust(32, b"\0"), VERBATIM | WANTS_ACK, OP_SEND, 5)
        app.send(bytes([3, 5, 0, 0, 0, 1]).ljust(32, b"\0"), VERBATIM | WANTS_ACK, OP_SEND, 6)
        self.assertEqual([(await app.receive()).id, (await app.receive()).id], [5, 6])
        self.assertEqual((self.brightness, self.cleared), ([43], [None]))

    async def test_malformed_images_are_ignored(self):
        app = await self.connect(1)
        bad = [
            struct.pack("<BBBBHH", 2, 7, 15, 1, 4, 0) + b"jpeg",  # no such key
            struct.pack("<BBBBHH", 2, 7, 1, 1, 9999, 0) + b"jpeg",  # longer than the message
            struct.pack("<BBBBHH", 2, 7, 1, 1, 4, 3) + b"jpeg",  # the start is missing
            b"\x02\x07",
            b"",
        ]
        for payload in bad:
            app.send(payload, VERBATIM, 0, 0)
        app.send(image_pages(0, b"fine")[0], VERBATIM | WANTS_ACK, 0, 1)
        await app.receive()
        self.assertEqual(self.images, [(0, b"fine")])

    async def test_keys(self):
        app = await self.connect(1)
        await app.receive(keepalives=True)
        self.dock.set_key(1, True)
        self.dock.set_key(14, True)
        self.dock.set_key(1, False)
        for pressed in ({1}, {1, 14}, {14}):
            frame = await app.receive()
            states = bytes(key in pressed for key in range(15))
            self.assertEqual(frame, Frame((b"\x01\x00\x0f\x00" + states).ljust(512, b"\0"), VERBATIM))

    async def test_changing_the_model_is_like_plugging_in_another_deck(self):
        dock, deck = await self.connect(0), await self.connect(1)
        await deck.receive(keepalives=True)
        await dock.receive(keepalives=True)
        await self.dock.change_model(MODELS["xl"], "NDXL")
        self.assertEqual((await dock.receive()).payload[:5], bytes.fromhex("010b7c0000"))  # empty
        plugged = (await dock.receive()).payload
        self.assertEqual((plugged[:7], len(plugged)), (bytes.fromhex("010b7c00020408"), 512))
        self.assertEqual(plugged[94:98], b"NDXL")
        with self.assertRaises(ConnectionError):
            await deck.receive()
        again = await self.connect(1)
        await again.receive(keepalives=True)
        self.dock.set_key(31, True)
        self.assertEqual((await again.receive()).payload[2:36], b"\x20\x00" + bytes(31) + b"\x01")

    async def test_found_by_itself_and_by_address_at_once(self):
        first, second = await self.connect(0), await self.connect(0)
        for app in (first, second):
            await app.receive(keepalives=True)
            self.assertEqual((await app.ask(0x1C)).payload[94:108], b"ND123456789012")
        await self.dock.change_model(MODELS["xl"], "NDXL")
        for app in (first, second):
            await app.receive()  # empty
            self.assertEqual((await app.receive()).payload[94:98], b"NDXL")

    async def test_dials_and_strip(self):
        strips = []
        self.dock.on_strip = lambda place, jpeg: strips.append((place, jpeg))
        await self.dock.change_model(MODELS["plus"], "NDPLUS")
        dock, deck = await self.connect(0), await self.connect(1)
        await dock.receive(keepalives=True)
        plugged = (await dock.ask(0x1C)).payload
        self.assertEqual((plugged[5:7], plugged[28:30]), (bytes([2, 4]), b"\x84\x00"))
        await deck.receive(keepalives=True)
        deck.send(b"\x05".ljust(32, b"\0"), VERBATIM | WANTS_ACK, OP_GET, 1)
        self.assertEqual((await deck.receive()).payload[6:14], b"2.00.026")  # the app refuses 1.x for this one

        self.dock.press_dial(1, True)
        self.dock.press_dial(1, True)  # nothing new
        self.dock.turn_dial(2, -3)
        self.dock.touch_strip("tap", (300, 40))
        self.dock.touch_strip("swipe", (700, 40), (-5, 200))
        self.dock.press_dial(4, True)  # there are only four
        for expected in (
            "01 03 0500 00 00010000", "01 03 0500 01 0000fd00",
            "01 02 0a00 01 00 2c01 2800 0000 0000", "01 02 0e00 03 00 bc02 2800 0000 6300",
        ):  # fmt: skip
            expected = bytes.fromhex(expected)
            self.assertEqual((await deck.receive()).payload[: len(expected)], expected)

        jpeg = bytes(range(250)) * 8
        for page, part in enumerate((jpeg[:1008], jpeg[1008:])):
            head = struct.pack("<BB4HBHHB", 2, 12, 200, 0, 200, 100, page, page, len(part), 0)
            deck.send((head + part).ljust(1024, b"\0"), VERBATIM | WANTS_ACK)
        deck.send(struct.pack("<BBBBHH", 2, 11, 0, 1, 4, 0) + b"full".ljust(1016, b"\0"), VERBATIM | WANTS_ACK)
        with self.assertLogs("hubmods.dock", "WARNING"):  # reaches over the edge
            deck.send(struct.pack("<BB4HBHHB", 2, 12, 700, 0, 200, 100, 1, 0, 1, 0) + b"x", VERBATIM | WANTS_ACK)
            for _ in range(4):
                await deck.receive()
        self.assertEqual(strips, [((200, 0, 200, 100), jpeg), ((0, 0, 800, 100), b"full")])

    async def test_info_bar_and_touch_points(self):
        strips, points = [], []
        self.dock.on_strip = lambda place, jpeg: strips.append((place, jpeg))
        self.dock.on_point = lambda point, colour: points.append((point, colour.hex()))
        await self.dock.change_model(MODELS["neo"], "NDNEO")
        deck = await self.connect(1)
        await deck.receive(keepalives=True)
        self.dock.set_key(9, True)
        self.dock.set_key(10, True)  # there is no such key
        self.dock.turn_dial(0, 1)  # and no dial
        self.dock.touch_strip("tap", (1, 1))  # and the bar only shows
        self.dock.set_key(0, True)
        for expected in ("0100 0a00 0000000000000000 0001", "0100 0a00 0100000000000000 0001"):
            self.assertEqual((await deck.receive()).payload[:14], bytes.fromhex(expected))
        deck.send(bytes.fromhex("0306 09 a1c5ff").ljust(32, b"\0"), VERBATIM | WANTS_ACK)  # as the app sends it
        deck.send(bytes.fromhex("0306 03 000000").ljust(32, b"\0"), VERBATIM | WANTS_ACK)
        deck.send((struct.pack("<BBBBHH", 2, 11, 0, 1, 3, 0) + b"bar").ljust(1024, b"\0"), VERBATIM | WANTS_ACK)
        for _ in range(3):
            await deck.receive()
        self.assertEqual((points, self.cleared[-1], strips), ([(1, "a1c5ff")], 3, [((0, 0, 248, 58), b"bar")]))

    async def test_nine_columns_and_six_dials(self):
        await self.dock.change_model(MODELS["plusxl"], "NDPLUSXL")
        deck = await self.connect(1)
        await deck.receive(keepalives=True)
        self.dock.set_key(35, True)
        self.assertEqual((await deck.receive()).payload[:40], b"\x01\0\x24\0" + bytes(35) + b"\x01")
        self.dock.turn_dial(5, 2)
        self.assertEqual((await deck.receive()).payload[:11], bytes.fromhex("01030700 01 000000000002"))
        self.dock.touch_strip("tap", (5000, 50))
        self.assertEqual((await deck.receive()).payload[6:10], struct.pack("<HH", 1199, 50))

    async def test_reconnect(self):
        first = await self.connect(1)
        await first.receive(keepalives=True)
        self.dock.set_key(3, True)
        second = await self.connect(1)
        await second.receive(keepalives=True)
        self.assertTrue(self.dock.app_connected)
        self.dock.set_key(4, True)
        self.assertEqual((await second.receive()).payload[4:9], bytes([0, 0, 0, 0, 1]))  # key 3 is not stuck
        second.writer.close()
        async with asyncio.timeout(5):
            while self.dock.app_connected:
                await asyncio.sleep(0.01)
        self.assertEqual(self.app, [True, True, False])


if __name__ == "__main__":
    unittest.main()
