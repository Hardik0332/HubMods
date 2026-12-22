"""Builds dist/HubMods (the program) and dist/HubMods-Setup-<version>.exe from the Rust version.

    python installer/build_rust.py

It needs Rust with the two Linux targets (rustup target add x86_64-unknown-linux-musl
aarch64-unknown-linux-musl), and Inno Setup 6 or later for the installer.
"""

import json
import os
import shutil
import subprocess
import sys
import tomllib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUST, DIST = ROOT / "rust", ROOT / "dist" / "HubMods"
VERSION = tomllib.loads((RUST / "Cargo.toml").read_text("utf-8"))["package"]["version"]
PROCESSORS = ("x86_64", "aarch64")
WINDOWS = "x86_64-pc-windows-msvc"
TEXTS = ("LICEN", "COPYING", "COPYRIGHT", "NOTICE", "UNLICENSE")

MIT = """Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
"""


def cargo(folder: Path, *words: str) -> str:
    done = subprocess.run(["cargo", *words], cwd=folder, capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        raise SystemExit(f"cargo {' '.join(words)}:\n{done.stderr[-3000:]}")
    return done.stdout


def packages(folder: Path, target: str) -> list[dict]:
    """The packages that end up in the program, without those that only build or test it."""
    about = json.loads(cargo(folder, "metadata", "--format-version", "1", "--locked", "--filter-platform", target))
    nodes = {node["id"]: node for node in about["resolve"]["nodes"]}
    found, waiting = set(), [about["resolve"]["root"]]
    while waiting:
        id = waiting.pop()
        if id not in found:
            found.add(id)
            for each in nodes[id]["deps"]:
                if any(kind["kind"] is None for kind in each["dep_kinds"]):
                    waiting.append(each["pkg"])
    found.discard(about["resolve"]["root"])
    return [package for package in about["packages"] if package["id"] in found]


def collect_licences(folder: Path) -> int:
    """One text file for each part of the program."""
    folder.mkdir(parents=True)
    shutil.copy(ROOT / "THIRD_PARTY_NOTICES.md", folder)
    for extra in (ROOT / "installer" / "licences").iterdir():  # parts that packages bring along
        shutil.copy(extra, folder)
    parts = {(each["name"], each["version"]): each for each in packages(RUST, WINDOWS) + packages(RUST / "relay", f"{PROCESSORS[0]}-unknown-linux-musl")}
    for (name, version), package in sorted(parts.items()):
        if not package["license"]:
            raise SystemExit(f"{name} does not say what its licence is")
        texts = [f"{name} {version}\n{package['repository'] or ''}\nLicence: {package['license']}\n"]
        for file in sorted(Path(package["manifest_path"]).parent.iterdir()):
            if file.is_file() and file.name.upper().startswith(TEXTS):
                texts.append(file.read_text("utf-8", "replace"))
        if len(texts) == 1:
            if "MIT" not in package["license"]:
                raise SystemExit(f"{name} brings no licence text")
            texts.append(f"The package contains no licence text. By its authors: {', '.join(package['authors']) or 'see the address above'}.\n\n{MIT}")
        if "IJG" in package["license"]:
            texts.append("This software is based in part on the work of the Independent JPEG Group.\n")
        (folder / f"{name}.txt").write_text(("\n" + "-" * 70 + "\n\n").join(texts), "utf-8")
    home = Path(subprocess.run(["rustc", "--print", "sysroot"], capture_output=True, text=True, check=True).stdout.strip())
    rust = [path for path in (home / "share" / "doc").rglob("*") if path.is_file() and path.name.upper().startswith(TEXTS)]
    texts = ["The standard library of Rust, https://github.com/rust-lang/rust\nLicence: MIT OR Apache-2.0\n"]
    texts += [path.read_text("utf-8", "replace") for path in sorted(rust) if path.suffix.lower() not in (".html", ".htm")]
    if len(texts) == 1:
        texts.append("Copyright (c) The Rust Project Contributors\n\n" + MIT)
    (folder / "Rust.txt").write_text(("\n" + "-" * 70 + "\n\n").join(texts), "utf-8")
    musl = "musl, part of the relay for Linux, https://musl.libc.org\nLicence: MIT\n\nCopyright (c) 2005-2020 Rich Felker, et al.\n\n"
    (folder / "musl.txt").write_text(musl + MIT, "utf-8")
    return len(parts)


def find_inno() -> Path | None:
    places = [os.environ.get(name) for name in ("ProgramFiles(x86)", "ProgramFiles")]
    places.append(str(Path(os.environ["LOCALAPPDATA"]) / "Programs"))
    found = [compiler for place in places if place for compiler in Path(place).glob("Inno Setup*/ISCC.exe")]
    return found[-1] if found else None


def main() -> None:
    with ThreadPoolExecutor() as at_once:
        relays = at_once.submit(lambda: [cargo(RUST / "relay", "build", "--release", "--locked", "--target", f"{each}-unknown-linux-musl") for each in PROCESSORS])
        cargo(RUST, "build", "--release", "--locked", "--bin", "HubMods")
        relays.result()
    shutil.rmtree(DIST, ignore_errors=True)
    (DIST / "relay").mkdir(parents=True)
    shutil.copy(RUST / "target" / "release" / "HubMods.exe", DIST)
    for each in PROCESSORS:
        shutil.copy(RUST / "relay" / "target" / f"{each}-unknown-linux-musl" / "release" / "relay", DIST / "relay" / f"relay-{each}")
    count = collect_licences(DIST / "licenses")
    print(f"built dist/HubMods {VERSION} with the licences of {count} packages")
    inno = find_inno()
    if inno is None:
        raise SystemExit("Inno Setup was not found, so there is no installer yet.")
    subprocess.run([inno, "/Qp", f"/DVersion={VERSION}", ROOT / "installer" / "HubMods-rust.iss"], check=True)
    print(f"built dist/HubMods-Setup-{VERSION}.exe")


if __name__ == "__main__":
    sys.exit(main())
