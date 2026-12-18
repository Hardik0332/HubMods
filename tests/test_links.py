import asyncio
import unittest
from pathlib import Path
from unittest import mock

from hubmods import links
from hubmods.elgato import ConnectorError

NEW = r"C:\Users\me\AppData\Local\Discord\app-1.0.9300\Discord.exe"
OLD = r"C:\Users\me\AppData\Local\Discord\app-1.0.9274\Discord.exe"
STARTER = r"C:\Users\me\AppData\Local\Discord\Discord.exe"


class FakeConnector:
    program = Path(__file__)  # any file that exists

    def __init__(self, **paths):
        self.paths, self.calls, self.fail = paths, [], False

    async def call(self, tool, **arguments):
        if self.fail:
            raise ConnectorError("no answer")
        match tool:
            case "device_list":
                return {"devices": [{"id": "@(1)[other]"}, {"id": "@(1)[4057/108/ND1]"}]}
            case "profile_list":
                assert arguments == {"device_id": "@(1)[4057/108/ND1]"}
                return {"profiles": [{"id": n, "name": n, "app_path": p} for n, p in self.paths.items()]}
            case "layer_list":
                return {"layers": [{"id": "first"}, {"id": "second"}]}
        self.calls.append((tool, *arguments.values()))
        if tool == "profile_set_app":
            self.paths[arguments["profile_id"]] = arguments["app_path"]
        return {"ok": True}


class LinksTest(unittest.IsolatedAsyncioTestCase):
    def test_is_outdated(self):
        for linked, running, expected in (
            (OLD, NEW, True),
            (STARTER, NEW, True),
            (OLD.upper(), NEW, True),
            (NEW, NEW, False),
            (NEW.lower(), NEW, False),
            ("", NEW, False),
            ("*", NEW, False),
            (OLD.replace("Discord.exe", "Update.exe"), NEW, False),
            (OLD.replace(r"Local\Discord", r"Local\DiscordPTB"), NEW, False),
            (r"C:\Windows\notepad.exe", r"C:\Other\notepad.exe", False),
        ):
            self.assertEqual(links.is_outdated(linked, running), expected, (linked, running))

    async def test_repairs_only_what_is_outdated(self):
        connector = FakeConnector(start="*", chat=OLD, other=r"C:\other.exe")
        await links.repair(connector, "ND1", NEW)
        self.assertEqual(connector.calls, [("profile_set_app", "chat", NEW), ("profile_switch", "chat", "first")])
        connector.calls.clear()
        await links.repair(connector, "ND1", NEW)
        await links.repair(connector, "unknown", NEW)
        self.assertEqual(connector.calls, [])

    async def test_watch_survives_a_failure_and_tries_again_next_time(self):
        connector = FakeConnector(chat=OLD)
        connector.fail = True
        seen = iter([NEW, NEW, "other", NEW, NEW])

        def front():
            path = next(seen)
            if path == "other":
                connector.fail = False
            return path

        with mock.patch.object(links, "POLL_SECONDS", 0), self.assertRaises(RuntimeError):
            await asyncio.wait_for(links.watch(connector, lambda: "ND1", front), 5)  # ends when `seen` does
        self.assertEqual(connector.paths, {"chat": NEW})

    def test_front_program(self):
        path = links.front_program()
        self.assertTrue(path == "" or path.lower().endswith(".exe"), path)


if __name__ == "__main__":
    unittest.main()
