"""The HubMods end of relay/relay.py: keeps a spare connection ready for the app."""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable

log = logging.getLogger("hubmods.tunnel")

Handler = Callable[[asyncio.StreamReader, asyncio.StreamWriter], Awaitable[None]]


async def keep_tunnel(host: str, port: int, door: bytes, handler: Handler) -> None:
    """Runs until cancelled. `handler` gets each connection the app makes to `door`."""
    async with asyncio.TaskGroup() as connections:
        while True:
            writer = None
            try:
                reader, writer = await asyncio.open_connection(host, port)
                writer.write(door)
                used = await reader.read(1)
            except OSError as error:
                log.warning("no tunnel to the relay: %s", error)
                used = b""
            except asyncio.CancelledError:
                if writer:
                    writer.close()
                raise
            if used:
                connections.create_task(handler(reader, writer))
            else:
                if writer:
                    writer.close()
                await asyncio.sleep(1)
