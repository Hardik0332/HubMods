"""Feeds the Python and the Rust dock the same messages and compares every byte they answer.

usage: python tools/compare_docks.py <the built rust example "dock"> [messages for each model]
Goes away together with the Python version.
"""

import asyncio
import random
import struct
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from hubmods.cora import MAGIC, Frame, FrameReader  # noqa: E402
from hubmods.dock import Dock  # noqa: E402
from hubmods.models import MODELS  # noqa: E402

DECK, DOCK, PORT = "ND123456789012", "ND210987654321", 20001
KEEPALIVE = b"\x01\x0a"


def checksum(jpeg: bytes) -> int:
    total = 7
    for each in jpeg:
        total = (total * 31 + each) & 0xFFFFFFFF
    return total


def messages(model, count: int, rng: random.Random):
    """(door, bytes) of messages as the app sends them, some of them damaged, and of inputs."""
    ids = iter(range(1, 10 * count))
    for _ in range(count):
        kind = rng.choice("feature report image image image strip part control input input random garbage".split())
        flags = rng.choice((0x8000, 0xC000, 0xC000, 0xC000))
        if kind == "feature":
            yield 0, Frame(bytes([3, rng.randrange(256)]).ljust(1024, b"\0"), 0, 0, next(ids)).encode()
        elif kind == "report":
            yield rng.randrange(2), Frame(bytes([rng.randrange(16)]).ljust(32, b"\0"), 0xC000, 2, next(ids)).encode()
        elif kind == "image":
            jpeg, key = rng.randbytes(rng.randrange(1, 4000)), rng.randrange(model.inputs + 2)
            parts = [jpeg[i : i + 1016] for i in range(0, len(jpeg), 1016)]
            for page, part in enumerate(parts):
                if rng.random() < 0.03:
                    continue  # lost
                size = len(part) if rng.random() > 0.03 else 5000
                head = struct.pack("<BBBBHH", 2, 7, key, page == len(parts) - 1, size, page)
                yield 1, Frame((head + part).ljust(1024, b"\0"), flags, 0, next(ids)).encode()
        elif kind == "strip":
            part = rng.randbytes(rng.randrange(1016))
            head = struct.pack("<BBBBHH", 2, 11, 0, rng.randrange(2), len(part), rng.randrange(2))
            yield 1, Frame((head + part).ljust(1024, b"\0"), flags, 0, next(ids)).encode()
        elif kind == "part":
            part, (width, height) = rng.randbytes(rng.randrange(1008)), model.strip
            place = [rng.randrange(width + 1), rng.randrange(height + 1), rng.randrange(width + 9), rng.randrange(height + 9)]
            head = struct.pack("<BB4HBHHB", 2, 12, *place, rng.randrange(2), rng.randrange(2), len(part), 0)
            yield 1, Frame((head + part).ljust(1024, b"\0"), flags, 0, next(ids)).encode()
        elif kind == "control":
            body = bytes([3, rng.choice((2, 5, 6, 6, 6, 8, 13, 99)), rng.randrange(40)]) + rng.randbytes(5)
            yield 1, Frame(body.ljust(32, b"\0"), flags, 1, next(ids)).encode()
        elif kind == "input":
            yield 2, rng.choice((
                f"key {rng.randrange(model.inputs + 2)} {rng.randrange(2)}", f"dial {rng.randrange(8)} {rng.randrange(2)}",
                f"turn {rng.randrange(8)} {rng.randrange(-300, 300)}", f"tap {rng.randrange(-50, 1500)} {rng.randrange(-9, 200)}",
                f"hold {rng.randrange(1500)} {rng.randrange(200)}",
                f"swipe {rng.randrange(1500)} {rng.randrange(200)} {rng.randrange(-90, 1500)} {rng.randrange(200)}",
            ))  # fmt: skip
        elif kind == "random":
            payload = rng.randbytes(rng.randrange(60))
            yield rng.randrange(2), Frame(payload, rng.choice((0, flags)), rng.randrange(3), next(ids)).encode()
        else:
            yield rng.randrange(2), rng.choice((rng.randbytes(20), MAGIC + b"\xff" * 12, MAGIC[:3])) + b"\0" * 4


class Side:
    """One of the two docks, with both of its connections."""

    async def connect(self, ports) -> None:
        self.lines = [await asyncio.open_connection("127.0.0.1", port) for port in ports]
        self.heard, self.readers = ([], []), []
        for (reader, _), heard in zip(self.lines, self.heard):
            self.readers.append(asyncio.create_task(self._listen(reader, heard)))

    async def _listen(self, reader, heard) -> None:
        frames = FrameReader()
        while data := await reader.read(65536):
            heard += [frame for frame in frames.feed(data) if frame.payload[:2] != KEEPALIVE]

    async def settle(self) -> None:
        """Until it has answered a last question on both lines."""
        for door, last in ((0, Frame(bytes([3, 0x87]).ljust(1024, b"\0"), 0, 0, 0xABCDEF)), (1, Frame(b"\x06".ljust(32, b"\0"), 0xC000, 2, 0xABCDEF))):
            before = len(self.heard[door])
            self.lines[door][1].write(last.encode())
            async with asyncio.timeout(10):
                while not any(frame.id == 0xABCDEF for frame in self.heard[door][before:]):
                    await asyncio.sleep(0.001)


def input_of(dock: Dock, line: str) -> None:
    what, *numbers = line.split()
    numbers = [int(each) for each in numbers]
    match what:
        case "key":
            dock.set_key(numbers[0], bool(numbers[1]))
        case "dial":
            dock.press_dial(numbers[0], bool(numbers[1]))
        case "turn":
            dock.turn_dial(*numbers)
        case "swipe":
            dock.touch_strip("swipe", tuple(numbers[:2]), tuple(numbers[2:]))
        case _:
            dock.touch_strip(what, tuple(numbers))


async def compare(program: str, model, count: int) -> None:
    shown = []
    old = Dock(
        model, DECK, DOCK, PORT,
        on_image=lambda key, jpeg: shown.append(f"image {key} {len(jpeg)} {checksum(jpeg)}"),
        on_strip=lambda at, jpeg: shown.append(f"strip {' '.join(map(str, at))} {len(jpeg)} {checksum(jpeg)}"),
        on_point=lambda point, colour: shown.append(f"point {point} {' '.join(map(str, colour))}"),
        on_clear=lambda key: shown.append(f"clear {-1 if key is None else key}"),
        on_brightness=lambda value: shown.append(f"brightness {value}"),
        on_app=lambda connected: shown.append(f"app {int(connected)}"),
    )  # fmt: skip
    python, rust = Side(), Side()
    await python.connect(await old.start("127.0.0.1", 0, 0))
    process = await asyncio.create_subprocess_exec(
        str(Path(program).resolve()), model.id, DECK, DOCK, str(PORT), stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )
    await rust.connect([int(await process.stdout.readline()) for _ in range(2)])
    for side in (python, rust):
        await side.settle()
    sent, took = 0, [0.0, 0.0]
    for door, message in messages(model, count, random.Random(f"{model.id} 1")):
        sent += 1
        if door == 2:  # an input: after all that came before it, or the order differs by chance
            for number, side in enumerate((python, rust)):
                started = time.perf_counter()
                await side.settle()
                took[number] += time.perf_counter() - started
            input_of(old, message)
            process.stdin.write(message.encode() + b"\n")
            await process.stdin.drain()
            await asyncio.sleep(0.004)
        else:
            for side in (python, rust):
                side.lines[door][1].write(message)
                await side.lines[door][1].drain()
    for side in (python, rust):
        await side.settle()
    process.stdin.close()
    new_shown = (await process.stdout.read()).decode().splitlines()
    new_shown = new_shown[: len(shown)] if new_shown[len(shown) :] == ["app 0"] else new_shown
    for name, first, second in (
        ("dock", python.heard[0], rust.heard[0]), ("deck", python.heard[1], rust.heard[1]), ("shown", shown, new_shown),
    ):  # fmt: skip
        for number, pair in enumerate(zip(first, second)):
            assert pair[0] == pair[1], f"{model.id} {name} {number}:\n  python {pair[0]}\n  rust   {pair[1]}"
        assert len(first) == len(second), f"{model.id} {name}: {len(first)} and {len(second)}"
    print(f"{model.name}: {sent} messages, {len(python.heard[0]) + len(python.heard[1])} answers and {len(shown)} things to show, all the same", flush=True)
    await old.stop()
    for task in [*python.readers, *rust.readers]:
        task.cancel()


async def main(program: str, count: int = 1500) -> None:
    await asyncio.gather(*(compare(program, model, count) for model in MODELS.values()))


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], *map(int, sys.argv[2:3])))
