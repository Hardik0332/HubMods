"""The virtual screen, as far as it can be tested without the driver."""

import ctypes
import unittest
from xml.etree import ElementTree

from hubmods import virtual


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


if __name__ == "__main__":
    unittest.main()
