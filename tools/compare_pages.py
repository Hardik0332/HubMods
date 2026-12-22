"""Does the same to the Python and the Rust page server and compares what they do and send.

usage: python tools/compare_pages.py <the built rust example "page"> [rounds]
Goes away together with the Python version.
"""

import asyncio
import json
import random
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import aiohttp  # noqa: E402

from hubmods.models import MODELS  # noqa: E402
from hubmods.web import HubPage  # noqa: E402

LOOK = {"gap": 12, "radius": 14, "background": "#000000"}


def happening(rng: random.Random):
    """Something the dock or the settings do."""
    model = rng.choice(list(MODELS.values()))
    return rng.choice((
        ["image", rng.randrange(36), rng.randbytes(9).hex()], ["image", rng.randrange(8), rng.randbytes(9).hex()],
        ["strip", rng.randrange(600), 0, rng.randrange(1, 200), 100, rng.randbytes(5).hex()],
        ["point", rng.randrange(2), rng.randbytes(3).hex()], ["clear", rng.choice((None, 1, 2, 3))],
        ["brightness", rng.randrange(101)], ["app", rng.random() < 0.5], ["clock", rng.choice((None, None, None, "23:15"))],
        ["look", LOOK | {"gap": rng.randrange(41)}], ["mode", rng.choice(("deck", "deck", "deck", "display")), rng.random() < 0.5],
        ["grid", model.id, rng.randrange(1, model.columns + 1), rng.randrange(1, model.rows + 1)],
    ))  # fmt: skip


def message(rng: random.Random):
    """Something a page sends, now and then nonsense."""
    odd = lambda *good: rng.choice((*good, *good, *good, None, True, "1", -1, 1.5, 99999, 1e300))  # noqa: E731
    number, down = odd(rng.randrange(40), rng.randrange(8)), odd(True, False, True, False)
    return rng.choice((
        {"t": "key", "k": number, "down": down}, {"t": "key", "k": number, "down": down}, {"t": "key", "k": rng.randrange(4), "down": down},
        {"t": "dial", "d": odd(0, 1, 2, 5), "down": down}, {"t": "turn", "d": odd(0, 1, 5), "by": odd(3, -3, 0, 200)},
        {"t": "strip", "how": odd("tap", "hold", "swipe"), "x": odd(5), "y": odd(6), "x2": odd(7), "y2": odd(8)},
        {"t": "wake"}, {"t": "beat", "visible": odd("hidden", "visible")}, {"t": "note", "text": odd("hello")},
        {"t": "mode", "to": odd("deck", "display")}, {"t": odd("key")}, [1], "text", 5, {},
    ))  # fmt: skip


async def python_side(done):
    page = HubPage(MODELS["xl"], (8, 4), LOOK, lambda key, down: done.append(["key", key, down]))

    def touched():
        page.set_clock(None)
        done.append(["touch"])

    page.on_touch = touched
    page.on_dial = lambda *event: done.append(["dial", *event])
    page.on_turn = lambda *event: done.append(["turn", *event])
    page.on_strip = lambda how, start, end: done.append(["strip", how, *start, *(end or ())])

    def mode(to):
        done.append(["mode", to])
        page.set_mode(to, True)

    page.on_mode = mode
    await page.start("127.0.0.1", 0)

    def do(what, *how):
        match what:
            case "image":
                page.image(how[0], bytes.fromhex(how[1]))
            case "strip":
                page.strip_image(tuple(how[:4]), bytes.fromhex(how[4]))
            case "point":
                page.set_point(how[0], bytes.fromhex(how[1]))
            case "grid":
                page.set_grid(MODELS[how[0]], (how[1], how[2]))
            case "app" | "clock" | "look" | "brightness" | "mode":
                getattr(page, "set_" + what)(*how)
            case "clear":
                page.clear(*how)

    return page, page._runner.addresses[0][1], do


async def read(socket, into):
    async for each in socket:
        if each.type == aiohttp.WSMsgType.BINARY:
            if each.data[0] != 3:  # only the Rust one shows a screen here
                into.append(each.data.hex())
        elif json.loads(each.data)["t"] != "screen":
            into.append(json.loads(each.data))


async def main(program: str, rounds: int = 1500) -> None:
    done, new_done = [], []
    page, port, do = await python_side(done)
    process = await asyncio.create_subprocess_exec(
        str(Path(program).resolve()), "0", stdin=subprocess.PIPE, stdout=subprocess.PIPE
    )
    new_port = int(await process.stdout.readline())

    async def listen():
        async for line in process.stdout:
            line = json.loads(line)
            if line[0] != "finger":
                new_done.append(line)

    listening = asyncio.create_task(listen())
    rng = random.Random(7)
    counts, mark = [0, 0, 0], 0
    async with aiohttp.ClientSession() as http:
        for visit in range(6):  # a page that comes later gets all there is
            sockets, heard, readers = [], [[], []], []
            for number, each in enumerate((port, new_port)):
                sockets.append(await http.ws_connect(f"http://127.0.0.1:{each}/ws"))
                readers.append(asyncio.create_task(read(sockets[-1], heard[number])))

            async def settle():
                """Until both pages have seen a number that nobody else sends."""
                nonlocal mark
                mark += 1
                look = LOOK | {"mark": mark}
                do("look", look)
                process.stdin.write(json.dumps(["look", look]).encode() + b"\n")
                for name, messages in zip(("python", "rust"), heard):
                    for _ in range(3000):
                        if {"t": "look", **look} in messages[-20:]:
                            break
                        await asyncio.sleep(0.0005)
                    else:
                        raise AssertionError(f"{name} went silent after {messages[-3:]}")

            await settle()
            for _ in range(rounds // 6):
                if rng.random() < 0.4:
                    what = happening(rng)
                    do(*what)
                    process.stdin.write(json.dumps(what).encode() + b"\n")
                    await process.stdin.drain()
                else:
                    text = json.dumps(message(rng))
                    for socket in sockets:
                        await socket.send_str(text)
                    await asyncio.sleep(0.03 if "mode" in text else 0.003)  # switching goes through a queue
                await settle()
            for socket in sockets:
                await socket.close()
            await asyncio.gather(*readers)
            await asyncio.sleep(0.05)

            def tidy(messages):
                """Pictures of keys come sorted from one side and by age from the other when all are sent at once."""
                out, keys = [], []
                for each in messages:
                    if isinstance(each, str) and each.startswith("01"):
                        keys.append(each)
                    else:
                        out += sorted(keys, key=lambda key: key[:4]) + [each]
                        keys = []
                return out + sorted(keys, key=lambda key: key[:4])

            old, new = tidy(heard[0]), tidy(heard[1])
            for number, pair in enumerate(zip(old, new)):
                assert pair[0] == pair[1], f"visit {visit}, message {number}:\n  python {old[number - 3 : number + 2]}\n  rust   {new[number - 3 : number + 2]}\n{done[-4:]}\n{new_done[-4:]}"
            assert len(old) == len(new), (visit, len(old), len(new))
            for number, pair in enumerate(zip(done, new_done)):
                assert pair[0] == pair[1], f"visit {visit}, action {number}:\n  python {pair[0]}\n  rust   {pair[1]}"
            assert len(done) == len(new_done), (visit, len(done), len(new_done), done[-3:], new_done[-3:])
            counts = [counts[0] + rounds // 6, counts[1] + len(old), len(done)]
    process.stdin.close()
    await process.wait()
    listening.cancel()
    await page.stop()
    print(f"{counts[0]} things happened: {counts[1]} messages to the page and {counts[2]} actions, all the same")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], *map(int, sys.argv[2:3])))
