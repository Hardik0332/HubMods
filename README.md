<div align="center">

<img src="docs/media/icon.png" width="88" alt="">

# HubMods

**Turn your smart display into a touch Stream Deck, a second screen or a desk panel.**

A Windows app for the Nest Hub and other screens with a browser.

**[Website and download](https://hubmods.pages.dev/)** · **[Report a problem](https://github.com/Hardik0332/HubMods/issues/new?template=problem.yml)** · **[Share an idea](https://github.com/Hardik0332/HubMods/issues/new?template=idea.yml)**

![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-2b6fd6)
[![MIT License](https://img.shields.io/badge/licence-MIT-8a63d2)](LICENSE)
![Made with Rust](https://img.shields.io/badge/made%20with-Rust-b7410e)
![Tested on a Nest Hub, 2nd gen](https://img.shields.io/badge/tested%20on-Nest%20Hub%202nd%20gen-2e9e6b)

<a href="docs/media/hubmods.mp4"><img src="docs/media/film.webp" width="100%" alt="A Nest Hub on a desk. It shows a deck of keys, then a Windows desktop, then a panel with clock and music."></a>

<sub>Click the film to open it as a video in full quality.</sub>

⭐ **Do you like HubMods? Please give it a star.** It helps other people find it.

</div>

## One screen, four jobs

<table>
<tr>
<td width="50%"><img src="docs/media/deck.webp" alt="The Hub as a deck of 32 keys"></td>
<td width="50%"><img src="docs/media/display.webp" alt="The Hub as a second screen with a window on it"></td>
</tr>
<tr valign="top">
<td>

### 🎛️ Deck

A touch Stream Deck, controlled by the official Elgato app. The keys can change with the app you use.

</td>
<td>

### 🖥️ Display

A copy of your screen, or an extra monitor for Windows. Your touches control Windows.

</td>
</tr>
<tr>
<td><img src="docs/media/panel.webp" alt="The Hub as a panel with clock, weather and music"></td>
<td><img src="docs/media/dashhub.webp" alt="The Hub with DashHub: clock, music, apps, a voice chat, and sliders for light and sound"></td>
</tr>
<tr valign="top">
<td>

### 📊 Panel

Clock, weather, music, how busy your PC is, and buttons of your own. Drawn by [PhoneBox](https://github.com/ersinkoc/phonebox) by Ersin KOÇ.

</td>
<td>

### 🧩 DashHub

Widgets for your music, games, Discord, lights and more. [DashHub](https://github.com/alexistb2904/DashHub) is a program by Alexis Thierry-Bellefond.

</td>
</tr>
</table>

Switch between them with a tap on the screen, in the app, or from the icon next to the Windows clock.

## The app

<img src="docs/media/window-deck.webp" width="100%" alt="The HubMods window, tab Deck: a live preview of the screen and a choice of layouts">

<table>
<tr>
<td width="50%"><img src="docs/media/window-display.webp" alt="The tab Display: extra monitor or a copy of a screen, touch and picture quality"></td>
<td width="50%"><img src="docs/media/window-panel.webp" alt="The tab Panel: clock, size and smoothness"></td>
</tr>
<tr>
<td><img src="docs/media/window-dashhub.webp" alt="The tab DashHub: a live preview, what it shows, and who made it"></td>
<td><img src="docs/media/window-settings.webp" alt="The settings, with a notice at the top that there is a new version of PhoneBox"></td>
</tr>
</table>

You always see live what your screen shows. And HubMods tells you when there is a new version of itself, PhoneBox or DashHub, and installs it with one click.

## Six layouts

<img src="docs/media/layouts.webp" width="100%" alt="Five layouts: 8 by 4 keys, 5 by 3 keys, info bar, dials and dials XL">

The sixth is **Custom**: you choose how many columns and rows. The dials turn under your finger, and a tap presses them.

HubMods also makes **ready keys for 22 apps**, such as Chrome, VS Code, Word, Excel, Zoom, Figma and Photoshop. Add them once in the **Deck** tab. From then on, open the app, and its keys are there.

## Works with the screen you have

<img src="docs/media/screens.webp" width="100%" alt="Eight screens of different sizes side by side, each with a deck, a display or a panel">

| Screen | How it connects | State |
|---|---|---|
| **Nest Hub, 2nd gen** | By itself | ✅ Tested |
| **Chrome on a Windows PC** | In its browser | ✅ Tested |
| Nest Hub, 1st gen · Nest Hub Max · Lenovo Smart Display 8 | By itself | 🟡 Should work |
| Echo Show · tablets · phones | In their browser | 🟡 Should work |

🟡 means: not tried on the real device yet. [All screens and their limits](docs/SCREENS.md)

## Get started

1. Download **`HubMods-Setup-<version>.exe`** from the [website](https://hubmods.pages.dev/) or the [releases](https://github.com/Hardik0332/HubMods/releases) and run it. Windows warns because the installer is not signed: choose **More info**, then **Run anyway**.
2. Choose your screen. It has to be in the same network as your PC.
3. Choose what it should show. That's all.

| You want | You also need |
|---|---|
| **Deck** | The [Stream Deck app](https://www.elgato.com/downloads) 8.0, and WSL with Ubuntu, which HubMods can install |
| **Display** | Nothing. The extra monitor needs a small driver, which HubMods adds and removes with your permission |
| **Panel** | [PhoneBox](https://github.com/ersinkoc/phonebox), a free program by another maker. HubMods installs it with one click |
| **DashHub** | [DashHub](https://github.com/alexistb2904/DashHub), a free program by another maker. HubMods installs it with one click, and you allow your screen in it once |

PhoneBox and DashHub are only installed if you want them. HubMods needs Windows 11, or Windows 10 version 2004 or later, 64-bit.

## How it works

```mermaid
flowchart LR
    E["Elgato Stream Deck app"] <-->|keys and pictures| H
    W["Windows desktop"] <-->|picture and touches| H
    P["PhoneBox"] <-->|panel| H
    H(["<b>HubMods</b><br/>on your PC"]) <-->|your home network| S["Your screen"]
    D["DashHub"] <-->|its own page| S
```

On a Google display, HubMods opens its page by itself, and brings it back after a restart or when the display showed something else. On any other screen, you open an address in the browser and allow the screen once in the app.

- **No account, no tracking.** Keys, pictures and touches go straight between your PC and your screen. The internet is only needed to open HubMods on a Google display ([why](docs/TERMS.md)), for things on the panel or in DashHub such as the weather, and to look for updates.
- **Only screens you allow get in.** But whoever can touch the screen can press its keys, and what travels through your home network is not encrypted.
- **It is light.** With the window closed and the Nest Hub drawing the panel, HubMods used about 16 MB of memory. The deck also needs Linux (WSL), which takes more.

<details>
<summary><b>Good to know</b></summary>

- **Keys, icons and profiles** are set in the Stream Deck app. HubMods sets the grid and the look. Each layout is a device of its own there, with its own profiles.
- **Keys that follow the app you use** are Stream Deck's Smart Profiles. They pause while the Stream Deck window is open.
- **After a restart**, Stream Deck finds the deck again by itself within about 30 seconds.
- **The display** is not made for games or films, and has no sound.
- **When your PC sleeps or shuts down**, your screen goes back to its own clock. It shows HubMods again when you are back.
- **Updates:** HubMods asks GitHub twice a day. You can turn that off in the settings.
- **What the panel shows** is chosen in PhoneBox. If the screen's browser can, it draws the panel itself, which makes swiping smooth. Otherwise it gets pictures.
- **DashHub** decides by itself which screens may use it, and what they may do. If swiping in it lags on a Nest Hub, the **DashHub** tab has three lines that help.
- **Closing the window** keeps your screen running. Quit HubMods from its icon next to the clock. PhoneBox and DashHub close with it, also if you started them yourself.
- **Settings and logs** are in `%APPDATA%\HubMods`.

</details>

## Build it

HubMods is written in [Rust](https://rustup.rs) and needs Microsoft's C++ build tools. Quit the installed HubMods first: only one can run at a time.

```powershell
rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl  # once
cd rust\relay; cargo build --release --target x86_64-unknown-linux-musl  # the part for Linux
cd ..; cargo run --release                                              # HubMods
cargo test --release                                                    # tests
```

For the installer, install Inno Setup 6, then run this in the main folder:

```powershell
python installer\build.py
```

The result is in `dist`. `HubMods.exe --data <folder>` runs next to an installed HubMods, with settings and ports of its own. The version number is in `rust/Cargo.toml`.

| Read more | |
|---|---|
| [Screens](docs/SCREENS.md) | What works on which device |
| [MIT License](LICENSE) · [Terms](docs/TERMS.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) | What applies, and what it builds on |

## Problems and ideas

HubMods gets better with what you tell us. You only need a GitHub account:

- 🐞 **Something does not work?** [Report a problem](https://github.com/Hardik0332/HubMods/issues/new?template=problem.yml)
- 💡 **Something is missing?** [Share an idea](https://github.com/Hardik0332/HubMods/issues/new?template=idea.yml)
- 📱 **You have another screen?** [Tell us whether it works](https://github.com/Hardik0332/HubMods/issues/new?template=screen.yml). Of all smart displays, only the Nest Hub (2nd gen) was tested so far.

You can also change the code yourself and send a pull request. For larger changes, please open an issue first. By sending one, you agree that your change is under the MIT License, too.

And if HubMods is useful to you, [⭐ star it on GitHub](https://github.com/Hardik0332/HubMods).

## Status

An early version, tested on one PC with Windows 11, Stream Deck 8.0.0 and one Nest Hub (2nd gen).

HubMods is an unofficial personal project, not affiliated with Elgato, Google or Amazon. PhoneBox and DashHub are programs of their own by other makers, and not a part of HubMods.

<details>
<summary><b>About the pictures</b></summary>

The desk and the devices are drawn on a computer. In the film, the keys and the panel are recordings of the real pages, and the Windows desktop is drawn. The window pictures show the real app, and all readings are examples. The panel is by [PhoneBox](https://github.com/ersinkoc/phonebox) (MIT), shown with its demo data. The pictures of [DashHub](https://github.com/alexistb2904/DashHub) (MIT) come from its public demo, with another song and cover. Plant, wood, wallpaper and other surfaces come from [Poly Haven](https://polyhaven.com) (CC0).

</details>

## Licence

HubMods is open source under the [MIT License](LICENSE), © 2026 Hardik Rathod. Parts from other projects stay under their own licences, listed in the [third-party notices](THIRD_PARTY_NOTICES.md).
