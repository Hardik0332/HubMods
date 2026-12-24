# HubMods

A Windows app that turns a smart display into a touch Stream Deck, controlled from the official Elgato Stream Deck app. Or into a second screen for Windows, or a desk panel with clock, music and how busy the PC is. It is made for Google displays such as the Nest Hub, and also works in the browser of an Echo Show, tablet or phone.

**Status:** early version, tested on one PC with Windows 11, Stream Deck 8.0.0 and one Nest Hub (2nd gen). [Other screens](docs/SCREENS.md) should work but were not tested on the real devices.

## Install

Run `HubMods-Setup-<version>.exe`. The window then asks two questions: which screen you have, and what it should show. It needs:

- Windows 11, or Windows 10 version 2004 or later, 64-bit
- A screen on the same network as the PC: a display with Google Cast, or anything with a browser

Only for the deck:

- The Stream Deck app, version 8.0 (others are untested)
- WSL with Ubuntu, which the **Deck** tab can install

Only for the panel:

- [PhoneBox](https://github.com/ersinkoc/phonebox), a free program by another maker, which the **Panel** tab leads to

Windows warns about the installer because it is not signed: choose **More info**, then **Run anyway**.

Closing the window keeps your screen running. Open or quit HubMods from its tray icon, which can also switch between deck, display and panel. After a restart, Stream Deck finds the deck again by itself within about 30 seconds.

## Good to know

- **Keys, icons and profiles** are set in the Stream Deck app. HubMods sets the grid and the look.
- **Display** shows a Windows screen instead of the deck, and passes touches back to Windows: a copy of one of your screens, or an extra monitor that extends your desktop. The extra monitor needs a driver, which HubMods adds and removes with your permission. It is not made for games, films or sound.
- **Panel** shows the panel of PhoneBox instead of the deck. It needs neither the Stream Deck app, WSL nor an extra monitor. What is on it is chosen in PhoneBox, where it is the device `hub`. The screen draws it itself if its browser can, which makes swiping smooth. Otherwise it gets pictures.
- **Each layout** is a separate device in the Stream Deck app, with its own profiles. **Custom** shows the top-left part of the 8 × 4 deck.
- **Keys that follow the app you use** are Stream Deck's Smart Profiles. They pause while the Stream Deck window is open. **Keys for your apps** in the **Deck** tab makes them for 22 apps, such as browsers, Microsoft Office, Zoom, Figma, Adobe's apps and code editors.
- **Security:** anyone who can press a key, or a button on the panel, can run its action. HubMods accepts only your Hub and this PC.

## Development

HubMods is written in Rust since version 0.4.0. It needs [Rust](https://rustup.rs) with Microsoft's C++ build tools. Quit the installed HubMods first: only one can run at a time.

```powershell
rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl  # once
cd rust\relay; cargo build --release --target x86_64-unknown-linux-musl  # the part for Linux
cd rust; cargo run --release                                            # HubMods
cd rust; cargo test --release                                           # tests
```

`HubMods.exe --data <folder>` runs next to an installed HubMods, with settings and ports of its own.

To build the installer, install Inno Setup 6, then:

```powershell
python installer\build.py
```

The version number is in `rust/Cargo.toml`. Settings and logs are in `%APPDATA%\HubMods`. See the [implementation plan](docs/IMPLEMENTATION_PLAN.md) for how it works, the [move to Rust](docs/RUST_PLAN.md) for what was measured, and [third-party notices](THIRD_PARTY_NOTICES.md) for the projects it builds on.

Up to 0.3.0 HubMods was written in Python. Its last state is commit `53010bb`.

HubMods is an unofficial personal project, not affiliated with Elgato or Google.

© 2026 Hardik Rathod. All rights reserved. This source code is private and may not be used, copied or shared without permission. Parts from other projects stay under their own licences, listed in the third-party notices.
