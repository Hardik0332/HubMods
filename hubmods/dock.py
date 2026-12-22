"""Emulates an Elgato Network Dock with one Stream Deck in it.

The Elgato app connects to the "dock" port, asks what is attached, and is told
the port of the "deck". It then connects there, sends key images and receives
key presses. Replies follow a recording of a real dock.
"""

from __future__ import annotations

import asyncio
import logging
import struct
from collections.abc import Callable

from .cora import ACK, OP_GET, RESULT, VERBATIM, WANTS_ACK, Frame, FrameReader
from .models import Model

log = logging.getLogger("hubmods.dock")

KEEPALIVE_SECONDS = 2.0
SILENCE_SECONDS = 30.0
SWAP_SECONDS = 0.7
MAX_IMAGE_BYTES = 1024 * 1024

ELGATO_VENDOR = 0x0FD9
DOCK_PRODUCT = 0xFFFF
# Version strings with the four bytes that precede them on the real devices.
DOCK_FIRMWARE = bytes.fromhex("62856235") + b"1.01.013"
DECK_FIRMWARE_HEAD = bytes.fromhex("b2cdb135")


def _pad(data: bytes, size: int = 512) -> bytes:
    return data.ljust(size, b"\0")


NO_DECK = b"\x01\x0b\x7c\x00"
KEEPALIVE = Frame(_pad(b"\x01\x0a\x02\x00\x01")).encode()


class Dock:
    def __init__(
        self,
        model: Model,
        deck_serial: str,
        dock_serial: str,
        announced_deck_port: int,
        on_image: Callable[[int, bytes], None] = lambda key, jpeg: None,
        on_clear: Callable[[int | None], None] = lambda key: None,
        on_brightness: Callable[[int], None] = lambda value: None,
        on_app: Callable[[bool], None] = lambda connected: None,
        on_strip: Callable[[tuple[int, int, int, int], bytes], None] = lambda place, jpeg: None,
        on_point: Callable[[int, bytes], None] = lambda point, colour: None,
    ) -> None:
        self.model = model
        self.deck_serial = deck_serial
        self.dock_serial = dock_serial
        self.announced_deck_port = announced_deck_port
        self.on_image = on_image
        self.on_clear = on_clear
        self.on_brightness = on_brightness
        self.on_strip = on_strip
        self.on_point = on_point
        self.on_app = on_app
        self._servers: list[asyncio.Server] = []
        # The app opens one dock connection for each way it knows the dock: found
        # by itself, or added by address. Closing one makes it reconnect for ever.
        self._docks: set[asyncio.StreamWriter] = set()
        self._deck: asyncio.StreamWriter | None = None
        self._pressed = bytearray(model.inputs)
        self._dials = bytearray(model.dials)  # which are held down
        self._partial: dict[int | tuple, bytearray] = {}  # by key, or by place on the strip

    @property
    def app_connected(self) -> bool:
        return self._deck is not None

    async def start(self, host: str, dock_port: int, deck_port: int) -> tuple[int, int]:
        """Listens for an app that connects directly. Returns the two ports."""
        for door, port in (("dock", dock_port), ("deck", deck_port)):
            server = await asyncio.start_server(
                lambda reader, writer, door=door: self.serve(door, reader, writer), host, port
            )
            self._servers.append(server)
        ports = [server.sockets[0].getsockname()[1] for server in self._servers]
        return ports[0], ports[1]

    async def stop(self) -> None:
        for server in self._servers:
            server.close()
        for writer in [*self._docks, *([self._deck] if self._deck else [])]:
            writer.close()
        for server in self._servers:
            await server.wait_closed()
        self._servers.clear()

    async def change_model(self, model: Model, deck_serial: str) -> None:
        """Puts another deck into the dock, the way unplugging and plugging does."""
        docks = set(self._docks)
        for dock in docks:
            dock.write(Frame(_pad(NO_DECK)).encode())
        if self._deck:
            self._deck.close()
        self.model, self.deck_serial = model, deck_serial
        self._pressed = bytearray(model.inputs)
        self._dials = bytearray(model.dials)
        self._partial.clear()
        await asyncio.sleep(SWAP_SECONDS)
        for dock in docks & self._docks:
            dock.write(Frame(self._attached_deck()).encode())

    def set_key(self, key: int, down: bool) -> None:
        if not 0 <= key < self.model.inputs or self._pressed[key] == down:
            return
        self._pressed[key] = down
        self._tell(0, bytes(self._pressed))

    def press_dial(self, dial: int, down: bool) -> None:
        if 0 <= dial < self.model.dials and self._dials[dial] != down:
            self._dials[dial] = down
            self._tell(3, b"\0" + bytes(self._dials))

    def turn_dial(self, dial: int, steps: int) -> None:
        """`steps` to the right, or to the left if negative."""
        if 0 <= dial < self.model.dials and steps:
            turned = [0] * self.model.dials
            turned[dial] = max(-127, min(127, steps))
            self._tell(3, struct.pack(f"<B{len(turned)}b", 1, *turned))

    def touch_strip(self, kind: str, start: tuple[int, int], end: tuple[int, int] | None = None) -> None:
        """`kind` is tap, hold or swipe; only a swipe has an end."""
        if not self.model.dials:
            return
        number = {"tap": 1, "hold": 2, "swipe": 3}[kind]
        places = [*start, *(end or start)] if kind == "swipe" else [*start, 0, 0]
        width, height = self.model.strip
        places = [max(0, min(size - 1, at)) for at, size in zip(places, (width, height) * 2)]
        # The app is told a length that covers one place or two.
        body = struct.pack("<BB4H", number, 0, *places)
        self._tell(2, body, length=14 if kind == "swipe" else 10)

    def _tell(self, what: int, body: bytes, length: int | None = None) -> None:
        """Sends an input report: 0 keys, 2 touch strip, 3 dials."""
        if self._deck is None:
            return  # nobody to tell
        head = struct.pack("<BBH", 1, what, len(body) if length is None else length)
        self._deck.write(Frame(_pad(head + body), flags=VERBATIM).encode())

    # ---- connections

    async def serve(self, door: str, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        log.info("%s connection opened", door)
        if door == "dock":
            self._docks.add(writer)
        else:
            previous, self._deck = self._deck, writer
            if previous is not None:
                previous.close()
            self._partial.clear()
            self._pressed[:] = bytes(self.model.inputs)
            self._dials[:] = bytes(self.model.dials)
            self.on_app(True)
        beat = asyncio.create_task(self._keep_alive(writer))
        frames = FrameReader()
        try:
            while data := await asyncio.wait_for(reader.read(65536), SILENCE_SECONDS):
                for frame in frames.feed(data):
                    self._handle(door, frame, writer)
                await writer.drain()
        except TimeoutError:
            log.warning("%s connection was silent for %.0f s", door, SILENCE_SECONDS)
        except ConnectionError as error:
            log.info("%s connection broke: %s", door, error)
        finally:
            beat.cancel()
            writer.close()
            log.info("%s connection closed", door)
            self._docks.discard(writer)
            if self._deck is writer:
                self._deck = None
                self._pressed[:] = bytes(self.model.inputs)
                self._dials[:] = bytes(self.model.dials)
                self.on_app(False)

    async def _keep_alive(self, writer: asyncio.StreamWriter) -> None:
        while not writer.is_closing():
            writer.write(KEEPALIVE)
            await asyncio.sleep(KEEPALIVE_SECONDS)

    # ---- messages

    def _handle(self, door: str, frame: Frame, writer: asyncio.StreamWriter) -> None:
        payload = frame.payload
        if len(payload) < 2 or payload[:2] == b"\x03\x1a":  # 03 1a answers our keepalive
            return
        if frame.op == OP_GET:
            reply = self._report(payload[0]) if door == "deck" else None
            if reply is not None:
                writer.write(Frame(_pad(reply, 32), VERBATIM | RESULT, 0, frame.id).encode())
            else:
                log.info("%s: unanswered report request %s", door, payload[:8].hex(" "))
            return
        if frame.flags & VERBATIM:
            # Acknowledge first: the app holds back the next image until then.
            if frame.flags & WANTS_ACK:
                writer.write(Frame(bytes(4), VERBATIM | ACK, 0, frame.id).encode())
            if door == "deck":
                self._show(payload)
            return
        reply = self._feature(payload[1]) if payload[0] == 3 else None
        if reply is not None:
            writer.write(Frame(_pad(reply), id=frame.id).encode())
        else:
            log.info("%s: unknown message %s", door, payload[:8].hex(" "))

    def _feature(self, report: int) -> bytes | None:
        head = bytes([3, report])
        match report:
            case 0x80:
                return head + bytes(10) + struct.pack("<HH", ELGATO_VENDOR, DOCK_PRODUCT)
            case 0x83:
                return head + bytes(2) + DOCK_FIRMWARE
            case 0x84:
                return head + bytes([0, len(self.dock_serial)]) + self.dock_serial.encode("ascii")
            case 0x85:  # hardware address; 02 marks it as made up
                return head + bytes([0, 6, 2]) + self.dock_serial.encode("ascii")[-5:]
            case 0x87:
                return head + bytes([0, 2, 0, 2])
            case 0x8F:
                return head + bytes([2, 0, 1])
            case 0x1C:
                return self._attached_deck()
        return None

    def _attached_deck(self) -> bytes:
        model = self.model
        data = bytearray(512)
        data[0:5] = b"\x01\x0b\x7c\x00\x02"
        data[5:7] = bytes([model.rows, model.columns])
        struct.pack_into("<HHHH", data, 8, model.key_size, model.key_size, *model.panel)
        data[16 : 16 + len(model.caps_tail)] = model.caps_tail
        struct.pack_into("<HH", data, 26, ELGATO_VENDOR, model.product_id)
        for offset, text in ((30, "Elgato"), (62, model.name), (94, self.deck_serial)):
            data[offset : offset + len(text)] = text.encode("ascii")
        struct.pack_into("<H", data, 126, self.announced_deck_port)
        return bytes(data)

    def _report(self, report: int) -> bytes | None:
        match report:
            case 0x05:
                return b"\x05\x0c" + DECK_FIRMWARE_HEAD + self.model.firmware.encode("ascii")
            case 0x06:
                return bytes([6, len(self.deck_serial)]) + self.deck_serial.encode("ascii")
            case 0x08:
                return b"\x08" + self._attached_deck()[5:21]
            case 0x0B:
                return b"\x0b\x02\x40\x04"
        return None

    def _show(self, payload: bytes) -> None:
        match payload[0], payload[1]:
            case 2, 7:
                self._image_page(payload)
            case 2, 0x0B | 0x0C if self.model.strip[0]:  # the whole strip, or a part
                self._strip_page(payload)
            case (3, 2) | (3, 5):  # show logo / fill the screen
                self._partial.clear()
                self.on_clear(None)
            case 3, 6 if len(payload) > 2 and payload[2] < self.model.keys:
                self.on_clear(payload[2])
            case 3, 6 if len(payload) > 5 and payload[2] < self.model.inputs:  # the light of a touch point
                self.on_point(payload[2] - self.model.keys, payload[3:6])
            case 3, 8 if len(payload) > 2:
                self.on_brightness(min(100, payload[2]))
            case 3, 0x0D:  # sleep timer: the page has no use for it
                pass
            case _:
                log.info("deck: unknown message %s", payload[:8].hex(" "))

    def _image_page(self, payload: bytes) -> None:
        if len(payload) < 8:
            return
        _, _, key, last, size, page = struct.unpack_from("<BBBBHH", payload)
        if key >= self.model.inputs or 8 + size > len(payload):
            log.warning("ignored a malformed image page for key %d", key)
            return
        if image := self._collect(key, page, last, payload[8 : 8 + size]):
            self.on_image(key, image)

    def _strip_page(self, payload: bytes) -> None:
        whole = payload[1] == 0x0B
        if len(payload) < 16:
            return
        if whole:
            _, _, _, last, size, page = struct.unpack_from("<BBBBHH", payload)
            place, start = (0, 0, *self.model.strip), 8
        else:
            _, _, *place, last, page, size = struct.unpack_from("<BB4HBHH", payload)
            place, start = tuple(place), 16
        x, y, width, height = place
        fits = width and height and x + width <= self.model.strip[0] and y + height <= self.model.strip[1]
        if not fits or start + size > len(payload):
            log.warning("ignored a malformed page for the strip at %s", place)
            return
        if image := self._collect(place, page, last, payload[start : start + size]):
            self.on_strip(place, image)

    def _collect(self, place: int | tuple, page: int, last: int, part: bytes) -> bytes | None:
        """Puts the pages of an image together. Returns it with the last one."""
        if page == 0:
            self._partial[place] = bytearray()
        image = self._partial.get(place)
        if image is None:
            return None  # the start of this image was missed
        image += part
        if len(image) > MAX_IMAGE_BYTES:
            log.warning("dropped an oversized image for %s", place)
        elif not last:
            return None
        del self._partial[place]
        return bytes(image) if len(image) <= MAX_IMAGE_BYTES else None
