# HubMods

A Windows app that turns a smart display into a touch Stream Deck, controlled from the official Elgato Stream Deck app. It is made for Google displays such as the Nest Hub, and also works in the browser of an Echo Show, tablet or phone.

**Status:** early version, tested on one PC with Windows 11, Stream Deck 8.0.0 and one Nest Hub (2nd gen). [Other screens](docs/SCREENS.md) should work but were not tested on the real devices.

## Install

Run `HubMods-Setup-<version>.exe` and follow the guide in the window. It needs:

- Windows 11, or Windows 10 version 2004 or later, 64-bit
- A screen on the same network as the PC: a display with Google Cast, or anything with a browser
- The Stream Deck app, version 8.0 (others are untested)
- WSL with Ubuntu, which the guide can install

Windows warns about the installer because it is not signed: choose **More info**, then **Run anyway**.

Closing the window keeps the deck running. Open or quit HubMods from its tray icon. After a restart, Stream Deck finds the deck again by itself within about 30 seconds.

## Good to know

- **Keys, icons and profiles** are set in the Stream Deck app. HubMods sets the grid and the look.
- **Display** shows a Windows screen instead of the deck, and passes touches back to Windows: a copy of one of your screens, or an extra monitor that extends your desktop. The extra monitor needs a driver, which HubMods adds and removes with your permission. It is not made for games, films or sound.
- **Each layout** is a separate device in the Stream Deck app, with its own profiles. **Custom** shows the top-left part of the 8 × 4 deck.
- **Keys that follow the app you use** are Stream Deck's Smart Profiles. They pause while the Stream Deck window is open.
- **Security:** anyone who can press a key can run its action. HubMods accepts only your Hub and this PC.

## Development

Double-click `HubMods.cmd` to run from source. It needs Python 3.12 or later. Quit the installed HubMods first: only one can run at a time.

```powershell
.venv\Scripts\python.exe -m hubmods                          # with the log in the terminal
.venv\Scripts\python.exe -m unittest discover -s tests -t .  # tests
```

To build the installer, install Inno Setup 6, then:

```powershell
python -m venv .venv-build
.venv-build\Scripts\python.exe -m pip install -r requirements.txt pyinstaller
.venv-build\Scripts\python.exe installer\build.py
```

The version number is in `hubmods/__init__.py`. Settings and logs are in `data` when run from source, and in `%APPDATA%\HubMods` when installed. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for how it works, and [third-party notices](THIRD_PARTY_NOTICES.md) for the projects it builds on.

HubMods is an unofficial personal project, not affiliated with Elgato or Google.

© 2026 Hardik Rathod. All rights reserved. This source code is private and may not be used, copied or shared without permission. Parts from other projects stay under their own licences, listed in the third-party notices.
