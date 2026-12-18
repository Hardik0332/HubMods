"""Plays the Elgato app against a running HubMods, through the relay.

usage: python -m tests.fake_app <address> <jpeg> [seconds]
Pairs like the real app, sends the picture to every key, and prints key presses.
"""

import asyncio
import struct
import sys
import time
from pathlib import Path

from hubmods.cora import OP_GET, VERBATIM, WANTS_ACK

from .test_dock import App, image_pages


async def main(host: str, jpeg: bytes, seconds: float) -> None:
    dock = await App.connect(host, 5343)
    for report in (0x83, 0x87):
        await dock.ask(report)
    deck = (await dock.ask(0x1C)).payload
    rows, columns = deck[5:7]
    port = struct.unpack_from("<H", deck, 126)[0]
    print(f"{deck[62:94].rstrip(bytes(1)).decode()}: {columns}x{rows} keys, port {port}", flush=True)
    app = await App.connect(host, port)
    app.send(b"\x06".ljust(32, b"\0"), VERBATIM | WANTS_ACK, OP_GET, 1)
    print("serial reply:", (await app.receive()).payload[:1].hex(), flush=True)
    started, id = time.perf_counter(), 10
    for key in range(rows * columns):
        for page in image_pages(key, jpeg):
            app.send(page, VERBATIM | WANTS_ACK, 0, id)
            assert (await app.receive()).id == id
            id += 1
    print(f"{rows * columns} pictures in {(time.perf_counter() - started) * 1000:.0f} ms", flush=True)
    end = time.monotonic() + seconds
    while (left := end - time.monotonic()) > 0:
        try:
            frame = await asyncio.wait_for(app.receive(), min(left, 2))
        except TimeoutError:
            app.send(b"\x03\x1a".ljust(1024, b"\0"))
            dock.send(b"\x03\x1a".ljust(1024, b"\0"))
            continue
        print("pressed:", [key for key in range(rows * columns) if frame.payload[4 + key]], flush=True)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], Path(sys.argv[2]).read_bytes(), float((sys.argv[3:] or [20])[0])))
