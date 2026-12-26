# HubMods: implementation plan

A Windows app that turns a Google Nest Hub (2nd gen) into a touch Stream Deck. The **official Elgato Stream Deck app** sees the Hub as a real device.

The source code belongs to its author and is not open source. Other people will download the app from a website later, so it must install without using a terminal.

Written 2026-12-18. Items marked **TEST** are assumptions that still have to be proved.

HubMods was written in Python up to 0.3.0, and in Rust since 0.4.0 (2026-12-22). [RUST_PLAN.md](RUST_PLAN.md) has the reasons and the measurements. Notes about earlier versions below stay as they were written.

## 1. What you get

- A HubMods app on the PC: find your Hub, choose the key layout, change the look, see whether everything is connected.
- The Hub shows a Stream Deck key grid. Tapping a key runs its action on the PC.
- You customise it in the normal Elgato app: drag actions, change icons, add folders, pages and plugins.
- When Discord is the active window, the Hub switches to your Discord keys. Other apps work the same way.
- When the PC is off, the Hub goes back to its normal clock.

## 2. What it runs on

| Item | Needed | Development PC |
|---|---|---|
| Nest Hub | 2nd gen, same network as the PC. Other Cast displays may work but are untested | 2nd gen, 1024×600 |
| Windows | 10 or 11 | 11 Pro |
| Stream Deck app | Any version that has **Add Network Device** | 8.0.0, which refuses a network device hosted on its own PC (section 4) |
| WSL2 | Only for Stream Deck app 7.6.1 and later | Ubuntu 26.04, NAT networking |
| Physical Stream Deck | Not needed | None |

Addresses and other details of the development PC are in `docs/local/`, which is not committed.

## 3. How it works

The app's **Add Network Device** option is made for Elgato's Network Dock, a box that puts a Stream Deck on the network. HubMods pretends to be that dock.

```
 Windows PC                                              Nest Hub
 ┌────────────────────┐                                  ┌──────────────────┐
 │ Elgato Stream Deck │                                  │ HubMods page    │
 │ app 8.0            │                                  │ (key grid)       │
 └─────────┬──────────┘                                  └────────┬─────────┘
           │ dock protocol, TCP 5343 + 5344                       │ WebSocket
           ▼                                                      │ TCP 8765
 ┌────────────────────┐                                           │
 │ Relay (in WSL2)    │                                           │
 │ has its own IP     │                                           │
 └─────────┬──────────┘                                           │
           │ tunnel, TCP 5345 (opened by HubMods)                │
           ▼                                                      │
 ┌─────────────────────────────────────────────┐                  │
 │ HubMods app (Windows)                      │◄─────────────────┘
 │  window · dock · web server · cast keeper ──┼── Cast, TCP 8009 ──► Hub
 └─────────────────────────────────────────────┘
```

- **Key image:** app → relay → bridge → Hub page.
- **Tap:** Hub page → bridge → relay → app → action runs on the PC.

| Part | Runs on | Job |
|---|---|---|
| `app` | Windows | Window and tray icon: setup, layout, look, status (section 5) |
| `relay` | WSL2 | Joins the Elgato app's connections to HubMods's. It accepts only this PC. One small program, nothing to install |
| `dock` | Windows | Speaks the Network Dock protocol, collects key images, sends key presses |
| `web` | Windows | Serves the page, pushes images, receives touches |
| `keeper` | Windows | Opens the page on the Hub and reopens it if it closes |
| `page` | Nest Hub | Draws the keys and reports touches. Plain HTML, CSS and JS |

## 4. The main obstacle: app 8.0 blocks same-PC devices

The open-source project DeckBridge reports that Stream Deck 7.6.1 and later, including 8.0, refuses a network dock running on the same computer, whichever local address you use.

The fix is for the app to see a different IP address. WSL2 has its own, so the app connects to a small relay there. Tested on 2026-12-18 with Stream Deck 8.0.0 on Windows 11: it works.

If it fails on someone's PC, in order of preference:

1. Run the same relay on another always-on device (Raspberry Pi, spare laptop, NAS).
2. Install Stream Deck 7.6.0 and turn off automatic updates. Back up profiles first, because 7.6.0 may not read 8.0 profiles.

## 5. The app and other choices

### Key layouts: the user chooses in the app

| Layout | Emulated model | Icon size sent by the app | On the Hub |
|---|---|---|---|
| **8×4 = 32 keys (default)** | Stream Deck XL | 96×96 | Sharp. The real XL's screen is also 1024×600 |
| 5×3 = 15 keys | Stream Deck MK.2 | 72×72 | Bigger keys, but icons are stretched about 2× and look soft |
| 4×2 = 8 keys, 4 dials, touch strip (Phase 8) | Stream Deck + | 120×120 | Sharpest, adds volume-style dials, needs more work |

**Custom grids, such as 6×3 or 4×3**, emulate the XL and show the top-left part of its grid, enlarged to fill the screen. Stream Deck still draws 8×4. Keys outside the visible part do not appear on the Hub. A custom grid uses the same device and profiles as 8×4.

The 5×3 layout has its own saved serial number, so the Elgato app treats it as a separate device with its own profiles.

### What is customised where

| HubMods app | Elgato Stream Deck app |
|---|---|
| Key layout | What each key does |
| Gap, corner radius and background colour | Icons and titles |
| Which Hub to use | Profiles, pages and folders |
| Clock and night dimming | Discord and other plugins |
| Start with Windows | Switching keys per app (Smart Profiles) |

### HubMods app: Rust with a web-based window

- The window is an HTML page in the WebView2 runtime included with Windows 11, opened with `wry` and `tao`. The Hub page is also HTML, so the app can show an **exact live preview** of the Hub.
- Closing the window keeps the deck running and ends the window's browser, which needs most of the memory. The tray icon brings it back.
- The program is one file. Inno Setup makes the installer.

### Putting the page on the Hub: DashCast first, own Cast app if needed

| | DashCast (public app) | Your own Cast app |
|---|---|---|
| Cost | Free | $5 once, paid to Google |
| Setup | None | Register the page's address and the Hub's serial number |
| Plain HTTP page on your LAN | Works on the 2nd gen Hub | Allowed by Google for unpublished apps |

The free route matters once other people use the app. If it fails, every user would have to register their own Cast app and pay the $5, and the app would need a field for the Cast app ID.

### Our own bridge, with DeckBridge as reference

DeckBridge (MIT licence) already has a phone/tablet "browser deck". It does not cast to a Nest Hub, offers 15 keys, and needs a pairing code typed on the device. We write a smaller bridge for the Hub and reuse its protocol knowledge, with credit in `THIRD_PARTY_NOTICES.md`.

## 6. Dock protocol reference

Unofficial, from open-source reverse engineering. All numbers are little-endian.

**Frame: 16-byte header, then payload**

| Offset | Size | Field |
|---|---|---|
| 0 | 4 | Magic `43 93 8A 41` |
| 4 | 2 | Flags: `0x8000` verbatim, `0x4000` wants ACK, `0x0200` ACK, `0x0100` result |
| 6 | 1 | Operation: `1` send report, `2` get report |
| 8 | 4 | Message ID, echoed in the reply |
| 12 | 4 | Payload length |

Windows Firewall blocks connections from WSL to Windows, so HubMods connects to the relay and not the other way round. This needs no firewall rule.

The relay also announces the dock over multicast DNS as `_elg._tcp`, the way a real dock does (`rust/relay/src/mdns.rs`), so it appears in the app's **Add Network Device** window without typing an address. What the app needs, tested with 8.0.0 on 2026-12-22:

- The details `dt=215`, `sn`, and the firmware and hardware versions. It ignores docks without the last two.
- An announcement from WSL, not from Windows. Sent from Windows the app sees the dock but cannot look up its name, and does not connect.
- Room for more than one dock connection. A dock that was both found and added by address gets one for each, and closing either makes the app reconnect again and again.

**Connection sequence**

1. The app connects to port 5343 (the dock).
2. We send a keepalive (`01 0A 02 00 01 <seq>`) at once, then every 2 s. The app drops a link that is silent for about 4.5 s.
3. The app asks for device info (`03 80`), firmware (`03 83`, `03 87`, `03 8F`), serial (`03 84`), MAC (`03 85`) and the attached deck (`03 1C`).
4. Our reply to `03 1C` gives the model, serial number and deck port **5344**.
5. The app connects to 5344, then sends brightness and key images.

**Attached-deck reply**

| Offset | Value (XL) |
|---|---|
| 0 | `01 0B` |
| 4 | `2` = deck present |
| 5, 6 | Rows 4, columns 8 |
| 8, 10 | Key width 96, height 96 |
| 12, 14 | Screen 1024, 600 |
| 26, 28 | Vendor `0x0FD9`, product `0x006C` (MK.2: `0x0080`) |
| 30 | `Elgato` |
| 94 | Serial number |
| 126 | Deck port 5344 |

The reference projects disagree on some of these bytes. We follow a recording of the Elgato app talking to a real dock with an MK.2, included in Haukcode.StreamDeck. `rust/tests/dock.rs` compares our replies with it. No such recording of an XL was available, so the XL is less certain.

**Key image, app → us:** `02 07 <key> <last?> <length:2> <page:2>` then JPEG data. Join the pages until `last` is 1. ACK a frame that asks for it **before** processing, because the app waits for that ACK before sending the next image. XL and MK.2 images arrive rotated 180°, so the page turns them back with CSS.

**Key state, us → app:** `01 00 <key count:2>`, then one byte per key (1 = pressed), padded to 512 bytes.

**Serial numbers** are generated once and saved. The app ties profiles to the serial, so it must never change.

## 7. Nest Hub behaviour to handle

From projects that run custom pages on a Nest Hub:

| Problem | Fix |
|---|---|
| Hub returns to its own screen after about 10 minutes | Set `disableIdleTimeout`, and reload a tiny hidden image as Cast media every 9 minutes |
| Page closes when the program that opened it disconnects | HubMods keeps its Cast connection open while it runs |
| An invisible Cast layer swallows touches | Set `touchScreenOptimizedApp`, and keep `touch-controls` elements hidden with a MutationObserver |
| Page closed by "Hey Google", an alarm or a Hub update | Keeper waits until the Hub is idle for 8 s, then casts again |
| Page hidden but still running | Page reports visibility; after 30 s hidden, the keeper closes and recasts it |
| You start YouTube or Spotify on the Hub | Keeper leaves it alone and returns when it ends |

Opening the page plays the Hub's normal cast chime, so recasts are limited to one every 45 s at most.

## 8. Bridge ↔ page messages

| Direction | Message | Meaning |
|---|---|---|
| → page | binary `01 <key> <jpeg>` | Image for one key |
| → page | `{"t":"layout","cols":8,"rows":4,"keys":[…],"rotate":180}` | Grid to draw, and which deck key is in each place |
| → page | `{"t":"look","gap":12,"radius":14,"background":"#000000"}` | Spacing, corners and background |
| → page | `{"t":"brightness","v":80}` | Dim the page to match the app's slider |
| → page | `{"t":"status","app":true}` | Whether the Elgato app is connected |
| → page | binary `02 00 <x> <y> <width> <height> <jpeg>` | Picture for a part of the touch strip |
| → page | `{"t":"points","colours":["#ffffff","#000000"]}` | Colours of the touch points; black means they do nothing |
| → bridge | `{"t":"turn","d":2,"by":-1}` | A dial was turned, in steps |
| → bridge | `{"t":"dial","d":2,"down":true}` | A dial was pressed or let go |
| → bridge | `{"t":"strip","how":"tap","x":300,"y":40}` | The strip was tapped, held or swiped (then also `x2`, `y2`) |
| → page | `{"t":"clock","text":"23:15"}` | Cover the deck with a dim clock, or show the deck again (`null`) |
| → bridge | `{"t":"wake"}` | The clock was touched |
| → bridge | `{"t":"key","k":5,"down":true}` | Touch or release |
| → bridge | `{"t":"beat","visible":true}` | Heartbeat every 15 s |

- The bridge caches the latest image of every key and sends them all when the page connects.
- If the page disconnects, the bridge releases all held keys so nothing stays stuck.
- If the page loses the bridge for 60 s, it closes itself and the Hub shows its normal clock.

## 9. Switching keys per app

This is the Elgato app's built-in **Smart Profiles**, so HubMods needs no code for it. For Discord:

1. In the Stream Deck app, select the HubMods device and create a profile named `Discord`.
2. Edit the profile and choose Discord under **Application**.
3. Add keys from the Discord plugin: mute, deafen, video, screen share, soundboard. Approve the plugin in Discord if asked.

Three limits come from Elgato:

- It follows the **focused window**. Discord running in the background does not trigger it.
- It pauses while the Stream Deck window is open, so minimise it.
- It does not work with some Microsoft Store (UWP) apps.

**Discord needs its real path.** The app list in Stream Deck offers `Discord\Discord.exe`, which only starts the real program in `Discord\app-<version>\Discord.exe`. Tested with Stream Deck 8.0.0: only a link to the real program switches the profile. The folder name contains the version, so a Discord update breaks the link. `rust/src/links.rs` watches which program is in front. When it is a linked app at a new path, it renews the link through Stream Deck's own connector (`streamdeck-mcp.exe`) and shows the profile. This covers every app installed the same way, and also links made from Stream Deck's own list.

**Keys for your apps** in the window makes these profiles (`rust/src/profiles.rs`): the user ticks the supported apps found on the PC, and each gets a profile with 24 keys for its standard shortcuts and a row of media keys. The apps, where to find them and their keys are in `rust/src/app_keys.rs`; `cargo run --release --example profiles icons <folder>` draws all keys on one picture. The pictures use Windows' own icon font, which has the needed symbols on Windows 10 and 11. File Explorer gets a copy of the default profile with Explorer keys in the empty places, because Windows also counts the desktop as Explorer. Profiles the user already has are left alone. It works for every layout, each of which has profiles of its own, and needs the connector of Stream Deck 8. A new deck has no default profile, so the keys of an app would stay after leaving it; HubMods then marks the profile that is showing. Learned by trying: a dial takes its turns only after it was placed, and Stream Deck puts page keys of its own on a 5 × 3 deck when a page is added. The connector needs no setting to be turned on: adding keys also worked in the virtual machine, where only Stream Deck had been installed (2026-12-22, version 0.1.6).

**22 apps since 0.9.0** (2026-12-24). New are Firefox, Word, Excel, PowerPoint, Outlook, Zoom, Figma, Cinema 4D and Antigravity. A wrong shortcut is worse than none, so none was taken from memory alone:

| App | Checked against |
|---|---|
| Word, Excel, PowerPoint, Outlook | Microsoft's lists of shortcuts. Word's own shortcuts for copying a look are those of Microsoft 365; older versions had others. Outlook is the one of Office, not the new one from the store |
| Zoom, Firefox | The lists of Zoom and Mozilla |
| Figma | 245 articles of its help pages, because the whole list is only in the app. Redo (Ctrl+Shift+Z, on a dial) is not in them |
| Cinema 4D | The file with its default shortcuts in the installed program (2026), with the names of the commands. Scale is T and rotate R |
| Antigravity | Built on VS Code 1.107, so it has the same table. Not tried |

The tests compare every key name with the list in Stream Deck's own description of a hotkey, and look for every symbol in the icon fonts of Windows 10 and 11. On 2026-12-24 the user added all nine new ones of their PC at once (Edge, which was known before, and all but Firefox), which took 9 seconds, and said "Yes, they work". The log has 9 key presses from then, so that was a sample, not every app. OBS is left out: as far as known it has no shortcuts until the user sets some, and Elgato has a plugin for it.

## 10. Security

The dock protocol has no password, and anyone who can press a key can run its action. So:

- The dock ports are inside WSL, not on your home network, and the relay accepts connections only from this PC.
- The panel's buttons work for everybody who can touch the display, like the keys.
- The web port accepts only the chosen display, this PC and browsers that the user allowed after comparing a number ([SCREENS.md](SCREENS.md)). It refuses connections made by other web pages.
- HubMods keeps its settings in `%APPDATA%\HubMods`. `HubMods.exe --data <folder>` uses another folder, for tests.

HubMods remembers the Hub's address and its Cast id. If the address stops answering, it searches for the id once a minute and moves to the new address. If another device has the old address, HubMods leaves it alone. Tested 2026-12-22 with the real Hub and a wrong saved address: found again after 21 seconds.

## 11. Project layout

```
HubMods/
├─ rust/
│  ├─ src/main.rs, tray.rs       window and tray icon
│  ├─ src/api.rs                 answers what the window asks
│  ├─ src/engine.rs              connects all parts below
│  ├─ src/settings.rs            settings and serial numbers
│  ├─ src/cora.rs, models.rs, dock.rs   the emulated dock and deck
│  ├─ src/relay.rs               runs the relay in WSL and connects to it
│  ├─ src/page.rs, screens.rs    page and WebSocket, other screens
│  ├─ src/cast.rs, find.rs, keeper.rs   finds the Hub, opens the page and keeps it there
│  ├─ src/elgato.rs, links.rs, profiles.rs, app_keys.rs, key_icons.rs   the Stream Deck app
│  ├─ src/stream.rs, grab.rs, card.rs, picture.rs, display.rs, touch.rs   a Windows screen on the Hub
│  ├─ src/extra.rs               the extra monitor
│  ├─ src/panel.rs, phonebox.rs  the panel of PhoneBox
│  ├─ relay/                     the program for Linux that runs in WSL
│  ├─ tests/                     tests of the parts; each file in src has its own as well
│  └─ examples/                  small programs to look at one part
├─ web/                          page on the Hub, part of the program
├─ ui/                           page in the HubMods window, part of the program
├─ driver/                       driver of the extra monitor, part of the program
├─ installer/                    build.py, Inno Setup script, licences
├─ THIRD_PARTY_NOTICES.md        credit to the projects we learned from
└─ data/                         private: old settings and backups; not in git
```

## 12. Build phases

### Phase 0: prove the two risky parts

**Status, 2026-12-18:** code written. A simulated Elgato app works through WSL, and the page works in a browser at 1024×600. On the real Hub (2nd gen), the free DashCast route opens our plain HTTP page and touches arrive. Stream Deck 8.0.0 accepts HubMods at the WSL address as a Stream Deck XL, and its key pictures (96×96) reach the Hub. Still to be tested: the page staying open for 25 minutes.

**0A. Does app 8.0 accept a device at the WSL address?**

1. Write `cora.py`, a minimal `dock.py` and `relay.py`.
2. Start the bridge on Windows and the relay in Ubuntu.
3. **You:** choose **Add Network Device** and enter the WSL IP that HubMods prints.
4. Pass: the app lists a Stream Deck XL, and key images reach the bridge.

**0B. Does the Hub show our page and pass touches?**

1. Serve a test page with one button and cast it with DashCast.
2. **You:** tap the button.
3. Pass: the tap appears in the bridge log, and the page is still open after 25 minutes.

**If 0A fails,** use the section 4 fallbacks. **If 0B fails,** switch to your own Cast app. We do not continue until both pass.

### Phase 1: working deck

- Complete protocol replies, image assembly, ACKs, keepalives, and reconnects.
- Draw the full grid and send press, hold and release.
- Unit tests for framing, split and joined TCP packets, multi-page images, and malformed input.
- **Done when:** a key changed in the app updates on the Hub, and a tapped Hotkey action works on the PC.

### Phase 2: feels like a Stream Deck

- Black background, rounded keys, real spacing, press animation.
- Multi-touch, long press, and sliding off a key to release it.
- Brightness follows the app. Small "reconnecting" indicator.
- **Done when:** tap to action feels instant (target under 150 ms, measured), and folders and pages work.

### Phase 3: stays on the Hub

- Full keeper logic from section 7.
- **Done when:** it runs overnight, and recovers by itself from a Hub restart, a bridge restart, "Hey Google", and a YouTube cast.

### Phase 4: your profiles

- Set up `Default`, `Discord` and the other profiles with you in the Elgato app.
- **Done when:** focusing Discord switches the Hub to the Discord keys, and leaving it switches back.

### Phase 5: the HubMods app

**Status, 2026-12-18:** built and tried on the real Hub: window, live preview, layouts, look, Hub search, stop and show, tray icon. Still open: starting with Windows, and from Phase 3 a run of several hours, a Hub restart, and coming back after "Hey Google" or another app (written, but only covered by unit tests).

- **Home:** live preview of the Hub, with connection status for the Elgato app, the relay and the Hub.
- **Layout:** pick 32 keys, 15 keys or a custom grid up to 8×4, with the preview changing immediately.
- **Look:** gap, corner radius, background colour.
- **Hub:** search the network, choose a Hub, show or stop the deck.
- **Settings:** start with Windows, logs, reset.
- Tray icon: open, pause, restart, quit.
- **Done when:** you can do everything without editing a file or opening a terminal.

### Phase 6: first-start guide, installer and starting by itself

**Status, 2026-12-18:** built. Starting with Windows and recovering from sleep work on the development PC. The installer was tested there by installing and removing a copy without administrator rights.

**Status, 2026-12-21:** tried on a fresh PC. A new Windows 11 virtual machine with nothing else on it went from the installer to a working deck on the real Hub by following only the guide. That included installing WSL from the guide inside the machine and Stream Deck accepting the deck. To repeat the test: restore the machine to its clean checkpoint, copy in the new installer, and turn off "Show on the Hub" on the development PC first, so the two don't compete for the Hub.

- The guide in the window has four steps that tick themselves off: Stream Deck app, Nest Hub, WSL, adding the deck. It can start the WSL installation.
- `installer/build.py` builds the program and makes `dist/HubMods-Setup-<version>.exe` with Inno Setup.
- The installer asks for administrator rights to add one firewall rule: HubMods, port 8765, only from the same network. Uninstalling removes it.
- Settings and serial numbers stay in `%APPDATA%\HubMods` after uninstalling.

Still open:

- Done: WSL's address changing. WSL saves its address (`NatIpAddress` under `HKCU\Software\Microsoft\Windows\CurrentVersion\Lxss`) and reuses it after restarts, so it changes only when its network has to move, for example when it clashes with a new VPN. Tested 2026-12-22 by forcing three new addresses: without the announcement, the deck had to be added again (its profiles stayed). With it, the app connects to the new address by itself about two seconds after the relay starts.
- Done: pairing a new deck from the **Add Network Device** list, without typing an address. Tested 2026-12-22 with 0.1.2 in the virtual machine, with a new serial number.
- The installer is not signed, so Windows warns about it.

### Phase 7: website and download (later)

The source code stays in a private repository. People download only the installer, from a website.

- Website with screenshots, setup steps, troubleshooting, the download and a clear "unofficial" note.
- Terms of use for the app: done, in `docs/TERMS.md` and at https://hubmods.pages.dev/terms. HubMods is free. Have a lawyer check them before charging money.
- Licences: the installer contains the licence text of every package. `pystray` (LGPL-3.0) and `zeroconf` (LGPL-2.1 or later) allow a closed app if users can replace them, so they are shipped as plain files in `_internal`. Name both on the website too, and check this again before selling the app.
- The program contains no source code, but its texts can be read. Keep nothing secret in it.
- **Done when:** someone else can go from the website to a working deck without help.

### Phase 8: optional extras

- Done 2026-12-22: a layout with 8 keys, touch strip and 4 dials, which Stream Deck 8.0.0 accepts as a Stream Deck +. Tried with the real app: turning a dial, pressing one, and swiping the strip to turn the page. The app closes the connection right after the firmware question if the answer is an old version, so each model has its own (`rust/src/models.rs`).
- Done 2026-12-22: a dim clock after a time without touches, at night or at any time of day (`rust/src/clock.rs`). Off until it is turned on. The PC decides and sends the time as text, so the Hub needs no clock setting of its own. The page can only draw dark: it cannot turn down the light of the screen.
- Done 2026-12-22: the Neo and the + XL as further layouts, tried with the real app. All models are compared in [STREAM_DECK_MODELS.md](STREAM_DECK_MODELS.md).
- Done 2026-12-22: app keys for every layout (0.1.8). The 5 × 3 deck gets two pages with keys to turn them, the Neo and the + four pages, the + XL one. Dials get jobs that suit the app, and the fourth is always the volume.
- Done 2026-12-22: other screens. Echo Show, tablets and phones show the deck in their browser, next to the Google display. What is tested and what is only expected is in [SCREENS.md](SCREENS.md).
- More than one Google display at the same time.

### Phase 9: the display as a second screen

**Status, 2026-12-22:** both parts are built (0.3.0). The second was tested in the virtual machine, and then used on the development PC with the Nest Hub, where the user confirmed that it works. The first part came with 0.2.0 and the **Display** tab. It copies a Windows screen and passes touches back. In a desktop browser it reaches 29.5 pictures a second. On the Nest Hub (2nd gen) the log shows 21 to 22 pictures a second, 13 to 15 ms and about 40 KB each, for a 2560 × 1440 screen shrunk to 1024 × 576. The user finds it smooth. The user wants the display to appear in Windows' display settings, to extend or duplicate the desktop, which is the second part.

Windows lists a screen only if a display driver reports one, so this has two parts:

1. **Picture and touch.** HubMods grabs a Windows screen, sends it to the page as JPEG pictures and turns touches into Windows touch input. This works without a driver for a screen that exists, which is "duplicate". Measured on the development PC: 1024 × 600 takes 9 ms to grab and 2 ms to pack, about 38 KB. Shrinking the whole 2560 × 1440 screen takes 26 ms. Only the part that changed is sent, in whole blocks of 16 pixels, or its edges leave traces. When nothing moves, it is sent once more in high quality. A page confirms each picture, so a slow display gets fewer pictures but no old ones. Shrinking the big screen takes most of the time on the PC, so a virtual screen of the Hub's own size may be faster (not measured).
2. **A virtual screen.** [Virtual Display Driver](https://github.com/VirtualDrivers/Virtual-Display-Driver) (MIT, signed, 184 KB, maintained) adds a monitor that Windows treats as real, with a size of our choice. Then Windows itself offers extend and duplicate. Installing it needs administrator rights once. Remove it with HubMods.

   **Tried in the virtual machine on 2026-12-22** (driver 26.12.3, code in `rust/src/extra.rs`):

   | Step | Result |
   |---|---|
   | Install | Works, no restart needed. Windows asks once whether to trust SignPath Foundation, the publisher |
   | In Windows' display settings | A second monitor with 1024 × 600, "Extend these displays" |
   | Other sizes | 1280 × 800 works; 1280 × 720 and 1920 × 1080 are offered |
   | On and off without administrator rights | Works at once, by attaching it to the desktop or detaching it |
   | Grabbing its picture | Works. Speed not meaningful there, as the machine has no graphics card |
   | Duplicate by Windows | Fails with error 31, also with a size both monitors have. Cause unknown, perhaps the virtual machine's own graphics. **TEST** on a real PC. HubMods can copy a screen itself in any case |
   | Remove | Works, no restart. Device, driver, files and registry entries are gone. The trust in the publisher stays, so HubMods has to remove it if it was not there before |

   - Windows gives the screen another number when the driver restarts (`DISPLAY2` became `DISPLAY3`), so the settings must not remember its name.
   - The driver takes commands from every program through a pipe, and its command for the number of screens looks faulty in the source. HubMods does not use the pipe.
   - A remote desktop session hides the screen.

   **In the app since 0.3.0**, tested in the virtual machine with the installed program:

   - The Display tab adds and removes the screen. HubMods starts itself once more with administrator rights for that (`--add-screen`, `--remove-screen`). The uninstaller removes it too, with the driver, its settings and the trust in its publisher.
   - The screen is part of the desktop only while a display shows it. It goes 20 seconds after the last display left, when HubMods quits, and at the next start after a crash.
   - It takes the size of the display, and its place on the desktop is remembered.
   - If it is missing, the display stays black. HubMods never shows another screen instead, because the user did not choose that.
   - The log of the machine shows the real Nest Hub connected to it at 1024 × 600. A stand-in for a display got 21 pictures a second from it.
   - Touches did not arrive in the virtual machine, on no monitor, though Windows accepted them. On the development PC they arrive on both real monitors, and the user reports that the extra monitor works there too. The log does not record touches, so it only shows that Windows refused none.
   - On the development PC the Nest Hub drew 19 to 26 pictures a second from the extra monitor, 12 to 17 ms each. The user moved it below the main monitor, and that place was saved. Back on the deck, the monitor was gone from the desktop.

The window has the tabs **Deck**, **Display** and **Panel** (phase 10). The screen has a button back to the deck, and on request the deck has one to the display.

Known limits: not for games or films, no sound, protected video stays black, and Windows is small on 7 inches. The picture of the desktop travels unencrypted through the home network, so only the chosen display and allowed screens may get it, and only while this is turned on.

### Phase 10: a desk panel, by PhoneBox

**Status, 2026-12-24:** built (0.8.0) and in use on the Nest Hub. Swiping, buttons and the volume work there. 0.8.1 makes swipes smoother and the text larger, and the user confirmed both on the Hub ("Yes, both good").

[PhoneBox](https://github.com/ersinkoc/phonebox) (MIT) turns a phone into a panel for the desk: clock, weather, music, how busy the PC is, and buttons. The user wanted that on the Hub without having to maintain it, and for people who use neither a Stream Deck nor an extra monitor. So PhoneBox stays a program of its own that the user installs. HubMods only finds it, starts it and shows its page.

Why not simply open that page on the Hub: PhoneBox serves its panel to the network only with a certificate it made itself, which the Hub refuses, and forbids showing it in another page. Its port for the PC trusts everybody who reaches it, so it must not be passed on to the network as it is. Up to 0.11.0, HubMods passed on pictures and touches instead. Since 0.12.0 it passes on the page itself, but only a part, and only to the screen that shows it (see below). The pictures are still there for the first seconds, and for screens that cannot draw the panel.

- `rust/src/panel.rs` opens the page in a browser without a window (WebView2, drawn into a visual that belongs to nothing). Windows hands over its pictures on the graphics card. They go the same way as those of a Windows screen (`stream.rs`). Touches reach the page as fingers, not as the mouse.
- It has the size of the display. A larger one than the Nest Hub gets the same layout, only sharper.
- It exists only while a display or the preview shows it.
- It stays on its own site, may not use microphone, camera or files, and opens no windows.
- `rust/src/phonebox.rs` reads the port PhoneBox runs on from PhoneBox' folder and asks there whether it is PhoneBox. If PhoneBox would use the port of HubMods (both have 8765), it saves another one, the way PhoneBox' own installer does. HubMods now also holds that port for the PC itself, so PhoneBox' installer should notice and offer another one (not tried).
- HubMods starts PhoneBox once when the panel is to be shown, and not again if someone closes it. After the start of Windows it first waits 30 seconds, because PhoneBox can start by itself.
- The relay in WSL runs only for a deck: while the deck is chosen, or if the Stream Deck app is installed.

Measured on the development PC on 2026-12-24, with PhoneBox 0.13.0:

| | |
|---|---|
| Until the page can be seen | 0.4 to 0.6 s |
| A page that always changes | 59 pictures a second, 7 to 13 ms after they were made |
| The hidden browser | 6 processes, 373 MB, only while the panel is shown |
| Processor, with HubMods | 4 % of one core for the start page |
| Swipes of 64, 160 and 400 ms | All turned the page |

The user first tried the panel by hand in a browser on the extra monitor: the text was large enough, but touches did nothing. That was the setting **Touches control Windows**, which was off. The panel does not depend on it.

**The clock, since 0.10.1.** The user asked for a choice between 12 and 24 hours. PhoneBox has it (`display.hour12`), so the Panel tab changes it there, through `/api/settings` like its own settings page: read all, change one, send all with the number of the version that was read. PhoneBox leaves keys and paired phones out of its answer and keeps them when they are missing. Checked with the real one: only that setting changed, and the user confirmed it on the Hub. The same way "Antigravity 0%" was taken out of the line above the user's own clock, which is a list of AI services in the options of that widget; that is no feature of HubMods.

**What the user said about 0.8.0 on the Nest Hub, and what came of it (0.8.1):**

| Said | Cause | Since 0.8.1 |
|---|---|---|
| Not that smooth | Every picture of a swipe was sent whole: about 10 a second over 20 seconds, 45 to 48 ms there and back, "0 % with a move". In a recorded swipe the page moves by whole pixels, but only 40 % of them stay exactly the same, because a glow behind the cards stands still. 99 % are within 4 of 255 | `moves::slid` finds the way from the edges in the picture (1.2 ms). The Hub moves the page itself while no colour is more than 8 apart, gets only what is new, and all of it sharp when it rests |
| Text is small | The page has 1024 × 600 points on 7 inches | A choice of sizes, 125 % at first. From 150 % on some texts wrap |
| The time line of a song does not move | The player was Apple Music, which tells Windows that it cannot be moved (`canSeek: false`). PhoneBox also wants a finger to rest 0.3 s on a slider before it moves, so that a swipe turns the page | A hint in the window |
| Locking Windows changes nothing | As it should be: the log shows 2 pictures a second all the time | |

The recorded swipe, played to a stand-in as slow as the Hub (`cargo run --release --example swipe`): 49 pictures a second instead of 30, one after 16 ms instead of 30, and about half the data. Such stand-ins were wrong about the Hub twice before, and this one was too: the real Hub draws **20 to 27 pictures a second** while it is swiped (nine reports of the user's own swipes), one after 27 to 32 ms, 31 to 63 ms there and back, 9 to 33 KB each. Most of that time, 19 to 43 ms, goes into unpacking, although the pictures are small. The panel itself makes 37 to 66 a second. There is no such number from before the change. If swipes should ever get smoother, look first at why small pictures take the Hub so long to unpack.

Also seen on 2026-12-24 with the installed program: HubMods started PhoneBox itself, and the panel was there 1.5 s later. After the PC had slept for 1 h 42 min, the deck was back 7 s and the panel 17 s after it woke up.

**The screen draws the panel itself, since 0.12.0.** On 2026-12-24 the user still found the panel "a little bit laggy". In 15 reports of their swipes the Hub showed 16 to 31 pictures a second, one after 26 to 61 ms, and most of that time went into unpacking. Pictures cannot do much better there. But the browser of the Hub is Chrome 152, and the page of PhoneBox is light: with a processor slowed down 8 times it is 5 % busy at rest. Its pages are a strip that the browser scrolls, which goes on smoothly even while the page itself is busy (tried with a page that was blocked for half a second).

- `web/panel.js` loads the page unseen behind the pictures and takes over when it is ready. A deck that is shown in between only sends the page to sleep, so coming back takes 10 ms. `rust/src/gateway.rs` asks PhoneBox and passes on the answers, `page.rs` decides who may ask, and `stream.rs` makes no pictures for such a screen, so the hidden browser ends after 20 seconds.
- **Who may ask:** a page of ours, from its own address, with a key made for this one connection. The key is in a cookie that other sites cannot use. Whatever changes something has to name our site as its origin. All that ends when the page is gone, or when the screen neither shows the panel nor has a button for it.
- **What it gets:** the files of the panel, and the questions that PhoneBox itself allows a browser on another device (its list in version 0.13.0). So no settings, terminal, mouse, keyboard, clipboard or sound of the PC. If the panel asks for anything else, the log says so once. A new kind of widget may need a new entry in that list. Until then, the switch **My screen draws the panel itself** in the Panel tab brings the pictures back.
- **What can go wrong:** the page does not load, the browser is too old (container queries, 2022), keeps no cookies or has a wrong clock: pictures, and the log says why. If a page ends three times in a row within a minute after it began, its browser has probably crashed, and it gets pictures for an hour.
- The preview in the window draws the panel as well and follows the screen, also in the middle of a swipe. It is inside our own window and so cannot keep a cookie. There the word of the browser counts that one of our pages asks, and only on this PC.
- PhoneBox has a night screen (here from 00:30 to 07:30), which a touch wakes for half a minute. Nobody touches the preview, so up to 0.12.1 it stayed asleep while the Hub was awake, as the user found. Since 0.12.2 the screen also tells whether it is awake, and the user confirmed that it works.
- HubMods now answers only if it is asked for by its address or a name from home. A page from the internet could otherwise lead a browser on this PC to it under its own name. And no other site can show our pages inside its own.

| At rest, with the panel on a stand-in for the Hub | As pictures | Drawn there |
|---|---|---|
| Memory of HubMods on the PC, with its hidden browser | 430 MB | 18 MB |
| Processor of the PC, of one core | 5.8 % | 0.2 % |
| Sent to the screen | 9.6 KB a second | 1.6 KB a second |
| Memory on the screen, as far as a page can see | 3.5 MB | 25 MB |
| Kept on the screen | nothing | 18 KB |
| Until it can be seen | 0.4 s | the same, and 1 s until it is drawn there (8 s with a processor slowed down 8 times) |

A trap for the next one who measures: touches made by the debugging port of a browser need the page to answer, so they stop while it is busy. Real ones do not. Scrolling with `Input.synthesizeScrollGesture` and a mouse shows what really happens.

**On the real Hub, 2026-12-25:** it took over after 13.2 s. At rest it draws 58 pictures a second, with 24.5 MB and 18.5 KB kept. While swiped, its page drew only **17 and 23 pictures a second**, one after 31 ms, 5 of 100 later than 108 to 230 ms and the latest after 0.4 s. That is no better than with pictures. These are the pictures of the page. The browser can move the strip in between by itself, which this does not count, so what the user sees decides.

A stand-in without a graphics card, tied to one core of the PC, comes close to that: 9 to 21 a second. There, scripts are only 10 % of the work and the rest is painting. Taking away the glow, all effects, round corners, charts, inner lists, icons or pictures, or giving each page a layer of its own, helped little or not at all (at most 27 a second for all together). Empty pages reach 70 to 94. But that stand-in is no use: it does not even move four plain colours faster than 28 to 34 a second. The user found the panel "still laggy".

**What really slows it down, measured on the Hub itself (0.12.1).** With the user's permission, a trial copy of the page moved the panel by itself for 2.5 minutes and left out one thing after the other, all in two rounds. Pictures a second, between the first two pages:

| | Round 1 | Round 2 |
|---|---|---|
| As it is | 36 | 35 |
| Without effects, glow, charts, dots or inner lists, each alone | 35 to 39 | 36 to 40 |
| Without effects, glow and dots together | 43 | 43 |
| PhoneBox' own safe graphics | 38 | 36 |
| Size 100 % instead of 150 % | 38 | 37 |
| Updates and scroll handlers off | 42 | 41 |
| Finished pictures, plain colours or empty pages | 58 to 60 | 59 to 60 |
| **A layer of its own for each page** (`will-change: transform`) | **58** | **58** |

As it is, other pages are slower: 23 between the pages 2 to 4, and 14 to 17 between the pages 6 to 8. The layers have only been measured between the first two.

The user's own swipes with 0.12.1 on the Hub: **44 and then 52 pictures a second**, one after 17 ms, 95 of 100 within 55 and 26 ms. With 0.12.0 they were 17, 23, 20, 43 and 25. The longest pause was 0.7 s in the first report, which began less than two minutes after the page had loaded, and 0.1 s in the second. The user confirmed it: "Yes, smooth".

**TEST:** what the panel shows while the monitors of the PC are off.

**Two days of ordinary use with 0.12.2 (2026-12-25 to 26):** no crash. HubMods started four times, each time together with Windows, and came back after two sleeps of the PC. After 5.7 hours it used 15.5 MB with its window closed. The page on the Nest Hub drew 55 to 62 pictures a second at rest and stayed at 24 to 28 MB for hours, and the Hub was on for 54.9 hours without a restart. The two warnings in the log came while Windows shut down. A full day in one go was not tested, because the PC is switched off at night.

### Phase 11: a simpler window

**Status, 2026-12-24:** built (0.10.0), installed, and the user finds it "much better". Switching from the new window has only been tried with a stand-in for the display so far. The user asked to check the whole app, find what is missing and make it simple for everyone.

| What a new user met | Since 0.10.0 |
|---|---|
| Four technical steps for a deck, also for who wants something else | Two questions: which screen, and what it should show. The steps for Linux and Stream Deck come only in the Deck tab |
| The choice of the screen at the end of a long column in every tab. Without one, "Show the panel" did nothing that could be seen | A place of its own under **Settings**. Without a screen, each tab's button says "Choose my screen" |
| "Show the panel", "Back to the deck", "Stop showing" and "Show the deck" | One button in each tab: "Show on my screen" or "Stop" |
| Display and Panel showed a picture of the empty deck | It is blurred and says what it is a picture of |
| "On your screen" although the display did not answer | The line says what it waits for |
| Touches switched off by accident, without a word (the user, phase 10) | The Display tab says so, with a button to turn them on |
| Two boxes in two tabs for the buttons on the screen | Both under Settings |
| No version, no way to quit, no help | Under Settings, with six answers to common problems |
| The tray menu knew only the deck | It switches between all three |

The window can be tried with the real engine in a browser: `cargo run --release --example window <folder> <port>`. `rust/examples/window.js` clicks every control there and asks the engine whether it arrived: 59 checks. What would change the PC is only printed.

**What HubMods uses, since 0.11.0.** The user wanted to see whether HubMods takes memory and storage of the Hub or puts pressure on it. Under Settings there is a card for each screen that is open and one for the PC.

- A page cannot see the memory or storage of the whole device, and the Hub does not tell them over the network either (asked on 2026-12-24: it says its version, its network and for how long it has been on). So the card shows the part of our page, and whether the device keeps up: `web/load.js` counts for one second in every 15 how many pictures it draws and how late its timers are. Relaxed is at least 50 pictures and at most 15 ms late.
- The memory is what the browser says about scripts, which it rounds and renews only now and then, and four bytes for each pixel of our pictures. Whether it grows over hours counts more than the number itself.
- HubMods keeps one short value on a screen (`reserve`, for videos), and the panel its settings. All files are sent with `no-store`.
- For how long the Hub has been on is asked once a minute while Settings is open. A device with too much to do would start anew.
- On the PC: HubMods with all it started, its browser, the processor since the last look, and its folders (`rust/src/usage.rs`). PhoneBox counts on its own. The memory of Linux is not in it, because Windows does not let a program without administrator rights ask for it.
- The log gets a line about the load of each screen every 10 minutes, for the long run.
- The first numbers of the real Nest Hub (2nd gen), five seconds after the panel was opened there on 2026-12-24: 61 pictures a second, timers 0 ms late, 13.6 MB, 11 bytes kept. So its browser does tell the memory of the page.

**Still missing, known:** HubMods does not say when there is a new version (needs the website). It opens itself on one Google display at a time. The dim clock is only for the deck: PhoneBox has a night mode of its own, the display has none. The display has no sound. The window is only in English.

## 13. Risks

| Risk | Likelihood | Response |
|---|---|---|
| A later Elgato version also rejects the WSL address | Medium | Relay on another device, or app 7.6.0 |
| A future Elgato update breaks the emulation | Medium | Turn off automatic updates once it works |
| A Google update changes touch or timeout behaviour | Low to medium | Fixes are isolated in `receiver.js` and `keeper.py` |
| WSL IP changes after restart | High | Phase 6 |
| Setting up WSL puts off some users | High | Wizard; also document the app 7.6.0 and second-device routes |
| Windows warns about the installer because it is unsigned | High | Explain it on the website, or buy a signing certificate |
| PhoneBox changes its page, its port file or its licence, or ends | Medium | The panel only needs `panel/` and `agent/api/` on the noted port, and as pictures only the first. The deck and the display do not need PhoneBox at all |
| Elgato or Google objects to the project | Low | No logos or brand names in the project name, "unofficial" note, no Elgato code or files included |

The Hub's own features (clock, photos, weather) stay hidden while the deck is showing. "Hey Google" should still work.

## 14. Sources

- [DeckBridge](https://github.com/lukasMega/DeckBridge) (MIT): dock protocol with the Elgato app, the 7.6.1+ restriction, the WSL relay idea
- [deck-emulator](https://github.com/netdude78/deck-emulator) (MIT): attached-deck layout checked against real dock captures, model sizes
- [Haukcode.StreamDeck](https://github.com/HakanL/Haukcode.StreamDeck) (MIT): recording of the Elgato app and a real Network Dock
- [OpenNetDeck](https://github.com/Yeradon/OpenNetDeck) (MIT/Apache-2.0): second implementation to compare with
- [hub-spotify-dashboard](https://github.com/drumslave-git/hub-spotify-dashboard) (MIT): Nest Hub keepalive, touch layer fix, recasting
- [Nest Hub custom dashboard guide](https://fullyautomatedthings.com/guides/nest-hub-custom-dashboard/): touch on a Nest Hub Max with a plain HTTP page
- [Google Cast registration](https://developers.google.com/cast/docs/registration): fee, test devices, HTTP during development
- [Google smart display guide](https://developers.google.com/cast/docs/web_receiver/optimize-smart-displays): `touchScreenOptimizedApp`
- [Elgato Smart Profiles](https://www.elgato.com/us/en/explorer/products/stream-deck/smart-profiles-stream-deck/): switching keys per app
