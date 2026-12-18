"""Builds dist/HubMods (the program) and dist/HubMods-Setup-<version>.exe.

Run it with a Python environment that holds only requirements.txt and
PyInstaller, so that nothing else ends up in the program:

    python -m venv .venv-build
    .venv-build\\Scripts\\python.exe -m pip install -r requirements.txt pyinstaller
    .venv-build\\Scripts\\python.exe installer\\build.py

The installer needs Inno Setup 6 or later. Without it only the program is built.
"""

import os
import shutil
import subprocess
import sys
from importlib.metadata import distributions
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from hubmods import __version__  # noqa: E402

BUILD_TOOLS = {
    "altgraph", "packaging", "pefile", "pip", "pyinstaller", "pyinstaller-hooks-contrib", "pywin32-ctypes", "setuptools",
}  # fmt: skip
LICENCE_WORDS = ("LICEN", "COPYING", "NOTICE")


def collect_licences(folder: Path) -> None:
    """One text file for each package that goes into the program, and one for Python."""
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir(parents=True)
    for extra in (ROOT / "installer" / "licences").iterdir():  # parts that packages bring along
        shutil.copy(extra, folder)
    shutil.copy(Path(sys.base_prefix) / "LICENSE.txt", folder / "Python.txt")
    for package in distributions():
        name = package.metadata["Name"]
        if name.lower() in BUILD_TOOLS:
            continue
        texts = [
            f"{name} {package.version}\n{package.metadata.get('Home-page') or f'https://pypi.org/project/{name}/'}\n"
        ]
        for file in package.files or []:
            path = Path(package.locate_file(file))
            if any(word in file.name.upper() for word in LICENCE_WORDS) and file.suffix not in (".py", ".pyc"):
                text = path.read_text(encoding="utf-8", errors="replace")
                if text not in texts:
                    texts.append(text)
        if len(texts) == 1:
            classifiers = package.metadata.get_all("Classifier") or []
            stated = [c.split(" :: ")[-1] for c in classifiers if c.startswith("License")]
            if not stated:
                raise SystemExit(f"{name} does not say what its licence is")
            texts.append(f"The package contains no licence text. It states: {', '.join(stated)}\n")
        (folder / f"{name}.txt").write_text(("\n" + "-" * 70 + "\n\n").join(texts), encoding="utf-8")


def find_inno() -> Path | None:
    places = [os.environ.get(name) for name in ("ProgramFiles(x86)", "ProgramFiles")]
    places.append(str(Path(os.environ["LOCALAPPDATA"]) / "Programs"))
    found = [compiler for place in places if place for compiler in Path(place).glob("Inno Setup*/ISCC.exe")]
    return found[-1] if found else None


def main() -> None:
    collect_licences(ROOT / "build" / "licenses")
    subprocess.run(
        [
            sys.executable, "-m", "PyInstaller", "--noconfirm", "--log-level", "WARN",
            "--distpath", str(ROOT / "dist"), "--workpath", str(ROOT / "build"),
            str(ROOT / "installer" / "HubMods.spec"),
        ],
        check=True,
    )  # fmt: skip
    print("built dist/HubMods")
    inno = find_inno()
    if inno is None:
        raise SystemExit("Inno Setup was not found, so there is no installer yet.")
    subprocess.run([inno, "/Qp", f"/DVersion={__version__}", ROOT / "installer" / "HubMods.iss"], check=True)
    print(f"built dist/HubMods-Setup-{__version__}.exe")


if __name__ == "__main__":
    main()
