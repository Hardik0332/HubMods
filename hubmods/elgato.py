"""Talks to the Stream Deck app through the connector that comes with it.

Elgato ships streamdeck-mcp.exe for AI assistants. It speaks JSON-RPC, one
message per line, on its standard input and output.
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
from pathlib import Path

from . import __version__

PROGRAM = Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Elgato/StreamDeck/streamdeck-mcp.exe"
ANSWER_SECONDS = 15


class ConnectorError(Exception):
    pass


class Connector:
    """Starts the connector on first use, and again if it has stopped."""

    def __init__(self, program: Path = PROGRAM) -> None:
        self.program = program
        self._process: asyncio.subprocess.Process | None = None
        self._generation = ""
        self._last_id = 0
        self._lock = asyncio.Lock()

    async def call(self, tool: str, **arguments) -> dict:
        async with self._lock:
            try:
                async with asyncio.timeout(ANSWER_SECONDS):
                    if self._process is None or self._process.returncode is not None:
                        await self._start()
                    return await self._tool(tool, arguments | {"generation_id": self._generation})
            except (OSError, TimeoutError, ValueError) as error:
                await self.close()
                raise ConnectorError(f"{tool}: {error!r}") from error

    async def close(self) -> None:
        process, self._process = self._process, None
        if process and process.returncode is None:
            process.kill()
            await process.wait()

    async def _start(self) -> None:
        self._process = await asyncio.create_subprocess_exec(
            self.program,
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
            creationflags=subprocess.CREATE_NO_WINDOW,
            limit=16 * 1024 * 1024,  # answers are single lines and can hold pictures
        )
        client = {"name": "hubmods", "version": __version__}
        await self._request(
            "initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": client}
        )
        self._write({"jsonrpc": "2.0", "method": "notifications/initialized"})
        # Elgato stores this description, so it says nothing about the user.
        started = await self._tool("generation_start", {"task_description": "Keep profile links to apps working"})
        self._generation = started["generation_id"]

    async def _tool(self, name: str, arguments: dict) -> dict:
        result = await self._request("tools/call", {"name": name, "arguments": arguments})
        text = "".join(part.get("text", "") for part in result.get("content", []))
        if result.get("isError"):
            # The connector itself is fine, but its generation may have expired.
            await self.close()
            raise ConnectorError(f"{name}: {text[:300]}")
        return result.get("structuredContent") or json.loads(text)

    async def _request(self, method: str, params: dict) -> dict:
        self._last_id += 1
        self._write({"jsonrpc": "2.0", "id": self._last_id, "method": method, "params": params})
        while line := await self._process.stdout.readline():
            message = json.loads(line)
            if message.get("id") == self._last_id:
                if "error" in message:
                    raise ConnectorError(f"{method}: {message['error']}")
                return message["result"]
        raise ConnectionError("the connector closed")

    def _write(self, message: dict) -> None:
        self._process.stdin.write(json.dumps(message).encode() + b"\n")
