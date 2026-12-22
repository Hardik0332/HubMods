import asyncio
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import aiohttp

from hubmods import keeper
from hubmods.models import MODELS
from hubmods.screens import WAITING_AT_MOST, Screens, name_for
from hubmods.settings import Settings
from hubmods.web import COOKIE, HubPage

SILK = "Mozilla/5.0 (Linux; Android 9; AEOCH) AppleWebKit/537.36 (KHTML, like Gecko) Silk/120.4.1 like Chrome/120 Safari/537.36"
NEW_ECHO = "Mozilla/5.0 (Linux; Kepler 2.0; AEOMD user/197; wv) AppleWebKit/537.36 Chrome/144.0.7559.246"


class ScreensTest(unittest.TestCase):
    def setUp(self):
        self.now, self.saved = 0.0, []
        self.screens = Screens([], self.saved.append, lambda: self.now)

    def test_allowed_after_comparing_the_code(self):
        ticket, code = self.screens.ask(SILK)
        self.assertRegex(code, r"^\d{4}$")
        self.assertEqual(self.screens.waiting, [{"code": code, "name": "Echo Show"}])
        self.assertIsNone(self.screens.answer(ticket))
        self.screens.allow("no such code")
        self.assertIsNone(self.screens.answer(ticket))
        self.screens.allow(code)
        self.assertEqual(self.screens.waiting, [])
        secret = self.screens.answer(ticket)
        self.assertEqual(self.screens.find(secret), self.saved[-1][0]["id"])
        self.assertNotIn(secret, str(self.saved))  # only a fingerprint is kept
        self.assertEqual(self.screens.answer(ticket), "")  # given out once
        self.assertIsNone(self.screens.find(""))
        self.screens.forget(self.saved[-1][0]["id"])
        self.assertEqual((self.screens.find(secret), self.saved[-1]), (None, []))

    def test_refused_gone_and_too_many(self):
        ticket, code = self.screens.ask("")
        self.screens.refuse(code)
        self.assertEqual((self.screens.answer(ticket), self.saved), ("", []))
        tickets = [self.screens.ask("") for _ in range(WAITING_AT_MOST)]
        self.assertEqual(len({code for _, code in tickets}), WAITING_AT_MOST)
        self.assertIsNone(self.screens.ask(""))
        self.now = 9
        self.screens.answer(tickets[0][0])
        self.now = 15  # only the first asked again
        self.assertEqual([each["code"] for each in self.screens.waiting], [tickets[0][1]])

    def test_names(self):
        for agent, name in ((NEW_ECHO, "Echo Show"), ("... Android 11; KFTRWI) ... Silk/1", "Echo Show or Fire tablet"),
                            ("(iPad; CPU OS 12_5)", "iPad"), ("curl/8", "Browser")):  # fmt: skip
            self.assertEqual(name_for(agent), name)

    def test_saved_in_the_settings(self):
        with tempfile.TemporaryDirectory() as folder:
            screen = {"id": "a", "name": "Echo Show", "key": "b"}
            Settings(Path(folder)).update({"screens": [screen]})
            self.assertEqual(Settings(Path(folder))["screens"], [screen])
            for wrong in ("x", [1], [{"id": "a"}], [screen | {"key": 1}]):
                with self.assertRaises(ValueError):
                    Settings(Path(folder)).update({"screens": wrong})


class JoinTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        # Everything here comes from this PC, so let another address count as it.
        this_pc = mock.patch("hubmods.web.THIS_PC", "10.0.0.1")
        this_pc.start()
        self.addCleanup(this_pc.stop)
        self.pressed = []
        look = {"gap": 12, "radius": 14, "background": "#000000"}
        self.page = HubPage(MODELS["xl"], (8, 4), look, lambda key, down: self.pressed.append((key, down)))
        await self.page.start("127.0.0.1", 0)
        self.url = "http://127.0.0.1:%d" % self.page._runner.addresses[0][1]
        self.http = aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True), headers={"User-Agent": SILK})

    async def asyncTearDown(self):
        await self.http.close()
        await self.page.stop()

    async def join(self, ticket=""):
        async with self.http.post(self.url + "/join", data=ticket) as reply:
            return await reply.json()

    async def test_a_stranger_sees_only_the_question(self):
        async with self.http.get(self.url) as reply:
            self.assertIn("Use this screen as a deck", await reply.text())
        with self.assertLogs("hubmods.web", "WARNING"):
            for path in ("/deck.js", "/index.html", "/ws", "/join.html"):
                async with self.http.get(self.url + path) as reply:
                    self.assertEqual(reply.status, 403, path)
            self.http.cookie_jar.update_cookies({COOKIE: "guess"})
            with self.assertRaises(aiohttp.WSServerHandshakeError):
                await self.http.ws_connect(self.url + "/ws")
            async with self.http.post(self.url + "/join", headers={"Origin": "http://evil.example"}) as reply:
                self.assertEqual(reply.status, 403)

    async def test_allowed_and_removed_again(self):
        first = await self.join()
        self.assertEqual(await self.join(first["ticket"]), {"state": "waiting"})
        self.page.screens.allow(first["code"])
        self.assertEqual(await self.join(first["ticket"]), {"state": "allowed"})
        async with self.http.get(self.url) as reply:
            self.assertIn("browser.js", await reply.text())
        (screen,) = self.page.screens.known
        async with self.http.ws_connect(self.url + "/ws") as socket:
            await socket.send_json({"t": "key", "k": 3, "down": True})
            async with asyncio.timeout(2):
                while not self.pressed:
                    await asyncio.sleep(0.01)
            self.assertEqual((self.page.screens_here, self.page.on_hub), ({screen["id"]}, False))
            await self.page.forget_screen(screen["id"])
            while (await socket.receive(timeout=2)).type not in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSED):
                pass
        self.assertEqual(self.pressed, [(3, True), (3, False)])  # let go when it was removed
        async with self.http.get(self.url + "/deck.js") as reply:
            self.assertEqual(reply.status, 403)

    async def test_refused(self):
        first = await self.join()
        self.page.screens.refuse(first["code"])
        self.assertEqual(await self.join(first["ticket"]), {"state": "refused"})
        self.assertEqual(await self.join("made up"), {"state": "refused"})


class DisplaysTest(unittest.TestCase):
    def test_touch_displays_first(self):
        names = ("Google Nest Hub Max", "Google Nest Hub", "Google Home Hub", "Lenovo Smart Display 8", "JBL Link View", "LG WK9 ThinQ")
        for name in names:
            self.assertTrue(keeper._is_display(SimpleNamespace(model_name=name)), name)
        for name in ("Chromecast", "Google TV Streamer", "BRAVIA 4K", None):
            self.assertFalse(keeper._is_display(SimpleNamespace(model_name=name)), name)


if __name__ == "__main__":
    unittest.main()
