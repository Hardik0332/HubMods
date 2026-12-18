"""Framing of the Elgato Network Dock protocol ("CORA").

A frame is a 16-byte little-endian header followed by the payload:
magic(4) flags(2) op(1) reserved(1) message id(4) payload length(4)
"""

from __future__ import annotations

import struct
from dataclasses import dataclass

MAGIC = b"\x43\x93\x8a\x41"
HEADER = struct.Struct("<4sHBBII")

VERBATIM = 0x8000
WANTS_ACK = 0x4000
ACK = 0x0200
RESULT = 0x0100

OP_SEND = 1
OP_GET = 2

# Real frames carry at most 1024 bytes; anything far above that is garbage.
MAX_PAYLOAD = 64 * 1024


@dataclass(frozen=True)
class Frame:
    payload: bytes
    flags: int = 0
    op: int = 0
    id: int = 0

    def encode(self) -> bytes:
        return HEADER.pack(MAGIC, self.flags, self.op, 0, self.id, len(self.payload)) + self.payload


class FrameReader:
    """Turns a TCP byte stream into frames, whatever way it was split."""

    def __init__(self) -> None:
        self._buffer = bytearray()

    def feed(self, data: bytes) -> list[Frame]:
        buffer = self._buffer
        buffer += data
        frames = []
        while True:
            start = buffer.find(MAGIC)
            if start < 0:
                # Keep a tail that could be the first bytes of the next magic.
                del buffer[: max(0, len(buffer) - (len(MAGIC) - 1))]
                return frames
            if start:
                del buffer[:start]
            if len(buffer) < HEADER.size:
                return frames
            _, flags, op, _, message_id, length = HEADER.unpack_from(buffer)
            if length > MAX_PAYLOAD:
                del buffer[: len(MAGIC)]  # not a real header: look for the next one
                continue
            end = HEADER.size + length
            if len(buffer) < end:
                return frames
            frames.append(Frame(bytes(buffer[HEADER.size : end]), flags, op, message_id))
            del buffer[:end]
