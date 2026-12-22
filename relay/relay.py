"""Lets the Elgato app reach HubMods at the address of WSL.

Stream Deck 7.6.1 and later refuses a network dock at an address of its own
computer. WSL has an address of its own, so the app connects here instead.

Windows Firewall normally blocks connections from WSL to Windows. HubMods
therefore keeps a spare connection to the tunnel port open for each door, and
an app connection is joined to one of those.

Only the Windows side of WSL may connect. Needs only the Python standard
library. Stops when its standard input closes, so it never outlives HubMods.

usage: relay.py <windows address> <dock port> <deck port> <tunnel port> <dock serial> <dock firmware>
"""

import asyncio
import socket
import sys

from mdns import Announcer

DOORS = {b"1": "dock", b"2": "deck"}


async def pipe(reader, writer):
    try:
        while data := await reader.read(65536):
            writer.write(data)
            await writer.drain()
    except ConnectionError:
        pass
    finally:
        writer.close()


def address_towards(host):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
        probe.connect((host, 9))  # sends nothing
        return probe.getsockname()[0]


async def announce(windows, port, serial, firmware):
    try:
        await Announcer(address_towards(windows), port, serial, firmware).run()
    except OSError as error:
        # Adding the deck by its address still works.
        print(f"cannot announce the deck: {error}", flush=True)


async def main(windows, dock_port, deck_port, tunnel_port, serial, firmware):
    spare = {door: asyncio.Queue() for door in DOORS}

    def allowed(writer):
        if writer.get_extra_info("peername")[0] == windows:
            return True
        writer.close()
        return False

    async def tunnel(reader, writer):
        if not allowed(writer):
            return
        door = await reader.read(1)
        if door in spare:
            spare[door].put_nowait((reader, writer))
        else:
            writer.close()

    async def app(door, reader, writer):
        if not allowed(writer):
            return
        try:
            while True:
                far_reader, far_writer = await asyncio.wait_for(spare[door].get(), 5)
                if not far_reader.at_eof():
                    break
                far_writer.close()
        except asyncio.TimeoutError:
            print(f"{DOORS[door]}: HubMods is not there", flush=True)
            writer.close()
            return
        far_writer.write(b"!")  # tells HubMods that this connection is now in use
        await asyncio.gather(pipe(reader, far_writer), pipe(far_reader, writer))

    await asyncio.start_server(tunnel, "0.0.0.0", tunnel_port)
    for door, port in ((b"1", dock_port), (b"2", deck_port)):
        await asyncio.start_server(lambda r, w, door=door: app(door, r, w), "0.0.0.0", port)
    print("ready", flush=True)
    announcing = asyncio.create_task(announce(windows, dock_port, serial, firmware))  # noqa: F841 (keeps it alive)
    await asyncio.get_running_loop().run_in_executor(None, sys.stdin.read)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1], *map(int, sys.argv[2:5]), *sys.argv[5:7]))
