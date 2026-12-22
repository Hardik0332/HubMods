import asyncio
import sys
import unittest
from pathlib import Path

import zeroconf
from zeroconf.asyncio import AsyncServiceBrowser, AsyncServiceInfo, AsyncZeroconf

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "relay"))

import mdns  # noqa: E402

HERE, SERIAL = "127.0.0.1", "NDTEST456789"
SERVICE, NAME, HOST = "_elg._tcp.local.", "HubMods._elg._tcp.local.", "hubmods-ndtest456789.local."


def query(*asked: tuple[str, int]) -> bytes:
    packet = zeroconf.DNSOutgoing(0)
    for name, kind in asked:
        packet.add_question(zeroconf.DNSQuestion(name, kind, 1))
    return packet.packets()[0]


class MdnsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.announcer = mdns.Announcer(HERE, 5343, SERIAL, "1.01.013")

    def test_answers_only_what_is_ours(self):
        for ours in ((SERVICE, 12), (NAME, 33), (NAME, 16), (HOST, 1), (HOST, 28), (HOST.upper(), 1), (HOST, 255)):
            self.assertTrue(self.announcer.asked(query(ours)), ours)
        self.assertTrue(self.announcer.asked(query(("_googlecast._tcp.local.", 12), (SERVICE, 12))))
        for other in (("_googlecast._tcp.local.", 12), (HOST, 12), ("hub.local.", 1)):
            self.assertFalse(self.announcer.asked(query(other)), other)
        self.assertFalse(self.announcer.asked(self.announcer.packet()))  # an answer is not a question

    def test_damaged_packets(self):
        good = query((SERVICE, 12))
        endless = good[:12] + b"\xc0\x0c" + b"\0\x0c\0\1"  # a name that points at itself
        for bad in (b"", b"\0", good[:14], good[:-3], endless):
            self.assertFalse(self.announcer.asked(bad), bad)

    async def test_found_then_gone(self):
        seen = asyncio.Queue()

        def changed(zeroconf, service_type, name, state_change):
            if name == NAME:
                seen.put_nowait(state_change)

        app = AsyncZeroconf(interfaces=[HERE], ip_version=zeroconf.IPVersion.V4Only)
        browser = AsyncServiceBrowser(app.zeroconf, SERVICE, handlers=[changed])
        task = asyncio.create_task(self.announcer.run())
        try:
            async with asyncio.timeout(10):
                self.assertEqual(await seen.get(), zeroconf.ServiceStateChange.Added)
                found = AsyncServiceInfo(SERVICE, NAME)
                self.assertTrue(await found.async_request(app.zeroconf, 3000))
                task.cancel()
                while await seen.get() != zeroconf.ServiceStateChange.Removed:
                    pass
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            await browser.async_cancel()
            await app.async_close()
        self.assertEqual((found.server, found.port), (HOST, 5343))
        self.assertEqual(found.parsed_addresses(), [HERE, f"::ffff:{HERE}"])
        # The app ignores docks without the last two.
        details = {b"dt": b"215", b"sn": SERIAL.encode(), b"fw": b"1.01.013", b"hwrev": b"0200"}
        self.assertLessEqual(details.items(), found.properties.items())


if __name__ == "__main__":
    unittest.main()
