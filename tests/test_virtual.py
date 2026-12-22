"""The virtual screen, as far as it can be tested without the driver."""

import ctypes
import hashlib
import tempfile
import unittest
from pathlib import Path
from unittest import mock
from xml.etree import ElementTree

from hubmods import virtual
from hubmods.settings import Settings


class VirtualTest(unittest.TestCase):
    def test_structures_have_the_size_windows_expects(self):
        self.assertEqual(ctypes.sizeof(virtual._Mode), 220)
        self.assertEqual(ctypes.sizeof(virtual._DeviceInfo), 32)
        self.assertEqual(ctypes.sizeof(virtual._PropertyKey), 20)

    def test_settings(self):
        settings = ElementTree.fromstring(virtual.settings_text().encode())
        self.assertEqual(settings.findtext("monitors/count"), "1")
        sizes = [(int(each.findtext("width")), int(each.findtext("height"))) for each in settings.iter("resolution")]
        self.assertEqual(sizes, list(virtual.SIZES))
        self.assertEqual(sizes[0], (1024, 600))  # the first one is what Windows starts with

    def test_its_place_is_saved(self):
        with tempfile.TemporaryDirectory() as folder:
            Settings(Path(folder)).update({"place": [-1024, 0]})
            again = Settings(Path(folder))
            self.assertEqual(again["place"], [-1024, 0])
            for wrong in ([1], [1, "2"], "x", {}):
                self.assertRaises(ValueError, again.update, {"place": wrong})

    def test_size_for_a_display(self):
        for room, size in (
            ((1024, 600), (1024, 600)), ((1280, 800), (1280, 800)), ((1920, 1200), (1920, 1080)), ((800, 480), (1024, 600)),
        ):  # fmt: skip
            self.assertEqual(virtual.size_for(room), size)

    def test_how_the_change_with_administrator_rights_ends(self):
        for result, code in ((False, 0), (True, 3010), (virtual.ScreenError("no", 0xE0000247), 0xE0000247), (OSError(), 1)):
            change = {"side_effect": result} if isinstance(result, Exception) else {"return_value": result}
            with mock.patch.object(virtual, "install", **change):
                self.assertEqual(virtual.as_administrator(virtual.ADD), code)

    def test_leaves_the_monitor_of_another_program_alone(self):
        with mock.patch.object(virtual, "ours", return_value=False), mock.patch.object(virtual, "_devices") as devices:
            self.assertFalse(virtual.remove())
        devices.assert_not_called()

    def test_the_driver_is_the_released_one(self):
        """Windows refuses the files if one byte differs."""
        known = {"MttVDD.cat": "ee3501e3", "MttVDD.dll": "b0e39e6e", "MttVDD.inf": "2cb2bbf7"}
        for name, start in known.items():
            self.assertEqual(hashlib.sha256((virtual.DRIVER / name).read_bytes()).hexdigest()[:8], start)


if __name__ == "__main__":
    unittest.main()
