# Used by installer/build.py.
import sys
from pathlib import Path

from PyInstaller.utils.win32 import versioninfo as v

ROOT = Path(SPECPATH).parent
sys.path.insert(0, str(ROOT))
from hubmods import __version__

numbers = tuple(int(part) for part in __version__.split(".")) + (0,)
about = v.VSVersionInfo(
    ffi=v.FixedFileInfo(filevers=numbers, prodvers=numbers),
    kids=[
        v.StringFileInfo([
            v.StringTable("040904B0", [
                v.StringStruct("CompanyName", "Hardik Rathod"),
                v.StringStruct("FileDescription", "HubMods"),
                v.StringStruct("FileVersion", __version__),
                v.StringStruct("LegalCopyright", "© 2026 Hardik Rathod. All rights reserved."),
                v.StringStruct("ProductName", "HubMods"),
                v.StringStruct("ProductVersion", __version__),
            ])
        ]),
        v.VarFileInfo([v.VarStruct("Translation", [0x0409, 0x04B0])]),
    ],
)

analysis = Analysis(
    [str(ROOT / "HubMods.pyw")],
    pathex=[str(ROOT)],
    datas=[
        (str(ROOT / "relay" / "relay.py"), "relay"),
        (str(ROOT / "relay" / "mdns.py"), "relay"),
        (str(ROOT / "ui"), "ui"),
        (str(ROOT / "web"), "web"),
        (str(ROOT / "driver"), "driver"),
        (str(ROOT / "THIRD_PARTY_NOTICES.md"), "licenses"),
        (str(ROOT / "build" / "licenses"), "licenses"),
    ],
    hookspath=[str(ROOT / "installer" / "hooks")],
    excludes=["tkinter", "unittest", "pip", "setuptools"],
)
# Only used on Android.
analysis.datas = [item for item in analysis.datas if not item[0].endswith(".jar")]
program = EXE(
    PYZ(analysis.pure),
    analysis.scripts,
    exclude_binaries=True,
    name="HubMods",
    icon=str(ROOT / "ui" / "icon.ico"),
    version=about,
    console=False,
    upx=False,
)
COLLECT(program, analysis.binaries, analysis.datas, name="HubMods", upx=False)
