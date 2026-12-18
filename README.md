# HubMods

A Windows app that turns a Google Nest Hub (2nd gen) into a touch Stream Deck, controlled from the official Elgato Stream Deck app.

**Status:** early version, tested on one PC with Windows 11, Stream Deck 8.0.0 and one Nest Hub (2nd gen). There is no installer yet.

## What you need

- A Nest Hub on the same network as your PC
- The Stream Deck app, version 8.0 (others are untested)
- WSL2 with Ubuntu: run `wsl --install` in a terminal, then restart the PC
- Python 3.12 or later

## Start

1. Double-click **HubMods.cmd**. The first start downloads the Python packages.
2. If Windows Firewall asks, allow access on private networks.
3. Choose your Hub under **Hub**. It chimes and shows the deck.
4. In the Stream Deck app, click the device name at the top left, choose **Add Network Device** and enter the address HubMods shows.

After a restart, Stream Deck finds the deck again by itself within about 30 seconds.

Closing the window keeps the deck running. Open or quit HubMods from its tray icon.

## Good to know

- **Keys, icons and profiles** are set in the Stream Deck app. HubMods sets the grid and the look.
- **8 × 4 and 5 × 3** are separate devices in the Stream Deck app, each with its own profiles. **Custom** shows the top-left part of the 8 × 4 deck.
- **Keys that follow the app you use** are Stream Deck's Smart Profiles. They pause while the Stream Deck window is open.
- **Security:** anyone who can press a key can run its action. HubMods accepts only your Hub and this PC.

## Development

```powershell
.venv\Scripts\python.exe -m hubmods                         # with the log in the terminal
.venv\Scripts\python.exe -m unittest discover -s tests -t .  # tests
```

Settings and logs are in `data`. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for how it works, and [third-party notices](THIRD_PARTY_NOTICES.md) for the projects it builds on.

HubMods is an unofficial personal project, not affiliated with Elgato or Google.

© 2026 Hardik Rathod. All rights reserved. This source code is private and may not be used, copied or shared without permission. Parts from other projects stay under their own licences, listed in the third-party notices.
