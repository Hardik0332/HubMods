import tempfile
import unittest
from pathlib import Path
from unittest import mock

from hubmods import key_icons
from hubmods.app_keys import APPS, BROWSER_DIALS, CHROME, EXPLORER, EXPLORER_DIALS, VLC, VLC_DIALS, App
from hubmods.elgato import ConnectorError
from hubmods.profiles import HOTKEY, PAGE_ON, AppProfiles, ProfileError, Shape, arrange, read, read_dials

SERIAL = "NDXL"
DECK = f"@(128)[4057/108/{SERIAL}]"


class StreamDeck:
    """Plays the Stream Deck app behind its connector."""

    def __init__(self, folder: Path) -> None:
        self.program = folder / "streamdeck-mcp.exe"
        self.program.touch()
        self.shape(8, 4)
        self.pages = {}  # layers of each profile, in order
        self.profiles, self.keys, self.showing, self.fail_at = {}, {}, None, None
        self.calls = 0
        self.new("Default Profile", "*")
        for column in range(3):
            self.keys[f"d{column}"] = {"profile": "p0", "col": column, "row": 0, "title": "mine", "icon": "", "settings": {}}

    def shape(self, columns: int, rows: int, dials: int = 0) -> None:
        self.grid = {"button_layout": {"columns": columns, "rows": rows}}
        if dials:
            self.grid["encoder_layout"] = {"columns": dials, "rows": 1}

    def new(self, name: str, app: str) -> str:
        id = f"p{len(self.profiles)}"
        self.profiles[id] = {"id": id, "name": name, "app_path": app}
        self.pages[id] = [id]  # the first page is called like the profile
        return id

    async def call(self, tool: str, **a) -> dict:
        self.calls += 1
        if self.fail_at and self.fail_at(tool, self.calls):
            raise ConnectorError(tool)
        match tool:
            case "device_list":
                return {"devices": [{"id": DECK, **self.grid}]}
            case "profile_list":
                return {"profiles": list(self.profiles.values())}
            case "profile_create":
                return {"id": self.new(a["name"], "")}
            case "profile_duplicate":
                id = self.new(a["name"], "")
                for key, value in list(self.keys.items()):
                    if value["profile"] == a["profile_id"]:
                        self.keys[f"{id}{key}"] = value | {"profile": id}
                return {"id": id}
            case "layer_list":
                pages = [{"id": id, "page_index": i} for i, id in enumerate(self.pages[a["profile_id"]])]
                return {"layers": [{"id": "pinned", "page_index": -1}, *pages]}
            case "layer_create":
                pages = self.pages[a["profile_id"]]
                id = f"{a['profile_id']}/{len(pages)}"
                pages.insert(a["index"], id)
                if self.grid["button_layout"]["columns"] == 5:  # Stream Deck adds keys for turning pages
                    for page, spot in ((pages[0], (3, 2)), (id, (0, 0))):
                        if spot not in self.places(page):
                            self.keys[f"auto{page}"] = {"profile": page, "col": spot[0], "row": spot[1], "title": "auto"}
                return {"id": id}
            case "layer_get_visible":
                return {"id": self.showing}
            case "profile_switch":
                self.showing = a["layer_id"]
            case "layer_list_actions":
                found = [{"id": id, **key} for id, key in self.keys.items() if key["profile"] == a["layer_id"]]
                return {"actions": found}
            case "action_place":
                spot = (a["col"], a["row"])
                there = self.places(self.showing) if a["controller"] == "Keypad" else self.dials(self.showing)
                if a["layer_id"] != self.showing or (spot if a["controller"] == "Keypad" else spot[0]) in there:
                    raise ConnectorError("not showing, or taken")
                if a["controller"] == "Encoder" and "rotate_left" in a["settings"]:
                    raise ConnectorError("failed to save settings")
                id = f"k{self.calls}"
                self.keys[id] = {"profile": a["layer_id"], "col": spot[0], "row": spot[1], "title": a["title"],
                                 "controller": a["controller"], "type": a["action_type"],
                                 "settings": dict(a["settings"]), "icon": ""}  # fmt: skip
                return {"id": id}
            case "action_set_icon":
                self.keys[a["action_id"]]["icon"] = Path(a["icon"]).read_bytes()
            case "action_set_settings":
                self.keys[a["id"]]["settings"] |= a["settings"]
            case "action_delete":
                del self.keys[a["action_id"]]
            case "profile_set_app":
                self.profiles[a["profile_id"]]["app_path"] = a["app_path"]
            case "profile_delete":
                del self.profiles[a["profile_id"]]
            case _:
                raise AssertionError(tool)
        return {"ok": True}

    def places(self, profile: str) -> dict:
        return {
            (k["col"], k["row"]): k
            for k in self.keys.values()
            if k["profile"] == profile and k.get("controller") != "Encoder"
        }

    def dials(self, page: str) -> dict:
        found = [k for k in self.keys.values() if k["profile"] == page and k.get("controller") == "Encoder"]
        return {k["col"]: k for k in found}


class AppProfilesTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name).resolve()
        for place in ("VLC 2/vlc.exe", "VLC 10/vlc.exe", "explorer.exe"):
            (self.folder / place).parent.mkdir(exist_ok=True)
            (self.folder / place).touch()
        self.apps = (
            App("VLC", VLC, VLC_DIALS, (str(self.folder / "VLC *" / "vlc.exe"),)),
            App("Chrome", CHROME, BROWSER_DIALS, (str(self.folder / "chrome.exe"),)),
            App("File Explorer", EXPLORER, EXPLORER_DIALS, (str(self.folder / "explorer.exe"),)),
        )
        self.deck = StreamDeck(self.folder)
        self.maker = AppProfiles(self.deck, lambda: SERIAL, self.apps)

    def named(self, name):
        return [p for p in self.deck.profiles.values() if p["name"] == name]

    async def test_adds_keys_once(self):
        self.assertEqual(await self.maker.offer(), [{"name": "VLC", "state": "new"}, {"name": "File Explorer", "state": "new"}])
        await self.maker.add("VLC")
        await self.maker.add("VLC")
        (profile,) = self.named("VLC")
        self.assertEqual(profile["app_path"], str(self.folder / "VLC 10" / "vlc.exe"))  # the newest
        keys = self.deck.places(profile["id"])
        self.assertEqual(len(keys), 31)
        self.assertEqual(keys[0, 0]["settings"], {"press": {"modifiers": [], "key": "Space"}})
        self.assertEqual(keys[0, 3]["settings"]["ProfileUUID"], "p0")
        self.assertNotEqual(keys[2, 1]["icon"], keys[3, 1]["icon"])  # -3 and +3
        self.assertEqual(self.deck.showing, "p0")
        self.assertEqual((await self.maker.offer())[0], {"name": "VLC", "state": "done"})

    async def test_explorer_keeps_the_default_keys(self):
        await self.maker.add("File Explorer")
        keys = self.deck.places(self.named("File Explorer")[0]["id"])
        self.assertEqual([keys[column, 0]["title"] for column in range(4)], ["mine"] * 3 + ["New folder"])
        self.assertEqual((len(keys), len(self.deck.places("p0"))), (13, 3))

    async def test_pages_and_dials(self):
        self.deck.shape(4, 2, dials=4)
        await self.maker.add("VLC")
        profile = self.named("VLC")[0]["id"]
        pages = self.deck.pages[profile]
        self.assertEqual([len(self.deck.places(page)) for page in pages], [8, 8, 8, 7])
        for page in pages:
            dials = self.deck.dials(page)
            self.assertEqual([dials[i]["title"] for i in range(4)], ["10 s", "3 s", "Speed", "Volume"])
        turn = self.deck.dials(pages[1])[0]["settings"]
        self.assertEqual((turn["rotate_left"], turn["press"]), ({"modifiers": ["Alt"], "key": "Left"}, {"modifiers": [], "key": "Space"}))
        self.assertTrue(all(key["icon"] for key in self.deck.keys.values() if key["profile"] in pages))
        self.assertEqual(self.deck.showing, "p0")

    async def test_marks_what_was_showing_as_the_default(self):
        self.deck.profiles["p0"]["app_path"] = ""  # as on every new deck
        self.deck.new("Work", "")
        self.deck.pages["p1"].append("p1/1")
        self.deck.showing = "p1/1"
        await self.maker.add("VLC")
        self.assertEqual([self.deck.profiles[id]["app_path"] for id in ("p0", "p1")], ["", "*"])
        self.assertEqual(self.deck.places(self.named("VLC")[0]["id"])[0, 3]["settings"]["ProfileUUID"], "p1")
        self.assertEqual(self.deck.showing, "p1")
        await self.maker.add("File Explorer")
        self.assertEqual(sum(p["app_path"] == "*" for p in self.deck.profiles.values()), 1)

    async def test_five_by_three_turns_pages_with_keys(self):
        self.deck.shape(5, 3)
        await self.maker.add("VLC")
        pages = self.deck.pages[self.named("VLC")[0]["id"]]
        self.assertEqual([len(self.deck.places(page)) for page in pages], [15, 15])
        for page in pages:
            keys = self.deck.places(page)
            self.assertEqual([keys[column, 2]["title"] for column in (2, 3, 4)], ["Default", "Page -", "Page +"])

    async def test_explorer_on_a_full_deck_gets_a_page_of_its_own(self):
        for dials, (columns, rows), taken, sizes in ((0, (5, 3), 14, [15, 12]), (0, (4, 2), 8, [8, 8, 2, 6]), (6, (9, 4), 36, [36, 16])):
            with self.subTest(columns=columns):
                self.deck.__init__(self.folder)
                self.deck.shape(columns, rows, dials)
                self.deck.keys = {
                    f"d{i}": {"profile": "p0", "col": i % columns, "row": i // columns, "title": "mine", "icon": "", "settings": {}}
                    for i in range(taken)
                }
                await self.maker.add("File Explorer")
                pages = self.deck.pages[self.named("File Explorer")[0]["id"]]
                self.assertEqual([len(self.deck.places(page)) for page in pages], sizes)
                self.assertEqual([k["title"] for k in self.deck.places(pages[0]).values()][:taken], ["mine"] * taken)
                if columns == 5:
                    self.assertEqual(self.deck.places(pages[0])[4, 2]["type"], PAGE_ON)
                self.assertEqual(self.deck.places(pages[1])[0, 0]["title"], "New folder")  # right after the first

    async def test_leaves_the_users_own_profiles_alone(self):
        self.deck.new("Films", str(self.folder / "VLC 10" / "vlc.exe").upper())
        self.assertEqual((await self.maker.offer())[0]["state"], "done")
        await self.maker.add("VLC")
        self.assertEqual(self.named("VLC"), [])

    async def test_links_again_after_an_update_of_the_app(self):
        id = self.deck.new("VLC", str(self.folder / "VLC 1" / "vlc.exe"))
        self.assertEqual((await self.maker.offer())[0]["state"], "moved")
        await self.maker.add("VLC")
        self.assertEqual(self.deck.profiles[id]["app_path"], str(self.folder / "VLC 10" / "vlc.exe"))
        self.assertEqual(self.deck.places(id), {})

    async def test_goes_on_when_the_profile_was_switched(self):
        def fail(tool, _):
            if tool == "action_set_icon" and len(self.deck.keys) == 10:
                self.deck.fail_at, self.deck.showing = None, "p0"  # another app came to the front
                return True

        self.deck.fail_at = fail
        await self.maker.add("VLC")
        keys = self.deck.places(self.named("VLC")[0]["id"])
        self.assertEqual((len(keys), all(key["icon"] for key in keys.values())), (31, True))

    async def test_leaves_nothing_half_made(self):
        self.deck.fail_at = lambda tool, _: tool == "action_place" and len(self.deck.keys) > 12
        with self.assertLogs("hubmods.profiles", "WARNING"), self.assertRaises(ProfileError):
            await self.maker.add("VLC")
        self.assertEqual((self.named("VLC"), self.deck.showing), ([], "p0"))

    async def test_says_what_is_missing(self):
        with self.assertRaisesRegex(ProfileError, "not found"):
            await self.maker.add("Chrome")
        self.deck.fail_at = lambda *_: True
        with self.assertLogs("hubmods.profiles", "WARNING"), self.assertRaisesRegex(ProfileError, "does not answer"):
            await self.maker.offer()
        self.deck.program.unlink()
        with self.assertRaisesRegex(ProfileError, "newer"):
            await self.maker.offer()


class TablesTest(unittest.TestCase):
    def test_every_app_fits_every_deck(self):
        for app in APPS:
            keys, dials = read(app.table), read_dials(app.dials)
            self.assertEqual((len(keys), len(dials)), (10 if app.table is EXPLORER else 24, 5), app.name)
            for things in (keys, dials):
                what = [str(key.settings) for key in things]
                self.assertEqual(len(what), len(set(what)), f"{app.name} has two for one shortcut")
            for key in keys:
                self.assertEqual(key.action, HOTKEY)
                self.assertLessEqual(len(key.label), 10, key.label)
                self.assertIn(key.colour, key_icons.COLOURS)
            for shape in (Shape(8, 4), Shape(5, 3), Shape(4, 2), Shape(4, 2, 4), Shape(9, 4, 6)):
                for default in (None, "p0"):
                    pages = arrange(app.table, app.dials, shape, default)
                    placed = [key.label for page in pages for key in page.keys.values() if key in keys]
                    self.assertEqual(sorted(placed), sorted(key.label for key in keys), (app.name, shape))
                    self.assertLessEqual({spot for page in pages for spot in page.keys}, set(shape.spots))
                    self.assertEqual({len(page.dials) for page in pages}, {shape.dials})
                    self.assertLessEqual(len(pages), 10)  # Stream Deck allows no more

    def test_windows_10_has_other_symbols(self):
        with mock.patch.object(key_icons, "SYMBOLS", ("missing.ttf", "segmdl2.ttf")):
            self.assertEqual(key_icons.symbol_font().name, "segmdl2.ttf")


if __name__ == "__main__":
    unittest.main()
