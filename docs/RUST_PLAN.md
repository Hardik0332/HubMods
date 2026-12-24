# Moving HubMods to Rust

Decided by the user on 2026-12-22. The Python version stayed the released one until the Rust version had passed the same tests and the user had tried it on the real devices. **All steps are done**, see the end.

## What it should bring

Measured on the development PC with 0.3.0, deck showing, window open:

| Part | Python version | Goal |
|---|---|---|
| HubMods itself | 158 MB private memory, 0.3 % of one core | under 40 MB |
| The window (WebView2) | about 240 MB, also while it is hidden in the tray | the same while open, nothing while hidden |
| Linux (WSL) for the relay | about 410 MB with all that runs in it | the same: Stream Deck refuses a deck at the PC's own address |
| One picture of a 2560 × 1440 screen, shrunk | 26 ms grab, 0.5 ms compare, 1.4 ms pack | under 10 ms in all |
| One picture of the extra monitor | 9 ms grab, 0.6 ms compare, 1.3 ms pack | under 5 ms in all |

The Hub needs 12 to 17 ms to draw a picture. That does not change.

## Rules

- The new program lives in `rust/`. Nothing of the Python version is removed before the last step.
- It keeps `settings.json` and `serials.json` as they are, so that an update loses nothing and Stream Deck still knows the decks.
- `web/`, `ui/` and `driver/` are used unchanged by both.
- Every Python test gets a Rust counterpart. The protocol is also checked by running both programs against the same recorded messages.

## Steps

1. **Screen and touch.** Monitors, grabbing with the graphics card (DXGI desktop duplication) with the old way as a fallback, compare, pack, touches. Measure it. **Done on 2026-12-22**, see below.
2. **Dock.** Framing, models, dock and deck, tunnel. Tested with the same stand-in for the Stream Deck app. **Framing, models, dock and deck done on 2026-12-22**; the tunnel comes with the relay in step 5.
3. **Page server and stream.** HTTP, WebSocket, allowed screens, sending pictures, settings, clock. **Done on 2026-12-22**, see below.
4. **The Nest Hub.** Finding it, opening the page and keeping it open (Google Cast). **Written on 2026-12-22**, see below.
5. **Relay.** The part inside WSL as one Linux program, so that it needs no Python there either. **Written on 2026-12-22**, see below.
6. **Stream Deck connection.** Links, app keys, profiles. **Done on 2026-12-22**, see below.
7. **Window and tray.** The same pages in WebView2, which is closed when the window is hidden. The extra monitor, start with Windows. **Written on 2026-12-22**, see below.
8. **Installer.** Test in the virtual machine, then on the user's PC. **Passed in the virtual machine on 2026-12-22**, see below. Then the Python version goes.

## Step 1, measured

On the development PC (NVIDIA RTX 4060 Ti), `cargo run --release --example measure`:

| One picture | Python version | Rust |
|---|---|---|
| Grab 2560 × 1440, shrunk to 1024 × 576 | 26 ms (22 ms the same way in Rust) | 0.35 ms |
| Compare with the one before | 0.5 ms | 0.07 ms |
| Pack all of it, quality 70 | 1.4 ms | 2.8 ms |
| All together | 28 ms | 3.2 ms |
| Asking when nothing changed | as long as a grab | 0.002 ms |

- The gain comes from the graphics card, not from Rust itself: the old way takes nearly as long in Rust.
- Packing is slower, because Pillow brings libjpeg-turbo, whose assembly code is faster than `jpeg-encoder`. It still leaves far more room than the Hub can use.
- The pictures match those of the old way: they differ by 0.8 of 255 on average, 2.4 on the upright monitor, which is stored turned.
- **Memory:** the driver of the graphics card takes 65 to 95 MB while a Windows screen is shown, and 30 to 60 MB of that stay afterwards. The deck alone does not need it. To get it all back, the grabbing could run in a process of its own that ends (decide in step 7).
- Touches from Rust arrive in the right place on both monitors.
- Not tested yet: the extra monitor, the lock screen, a permission prompt, changing the resolution while grabbing.

## Step 2, checked

- The 13 tests of the dock and the 2 of the framing are moved to Rust and pass.
- `tools/compare_docks.py` feeds the Python and the Rust dock the same messages, about 2,000 for each of the five models, some of them damaged. All answers and all pictures were the same, byte for byte.
- Not tested yet: the real Stream Deck app. That needs the relay (step 5).

## Step 3, checked

- All tests of the settings, the clock, the allowed screens, the page server and the stream are moved to Rust and pass, with a few new ones. The code of the extra monitor itself follows in step 7; the stream is tested with a stand-in for it.
- `tools/compare_pages.py` does the same 3,000 random things to the Python and the Rust page server: 4,289 messages to the page and 552 actions were the same.
- The user's real `settings.json` reads the same in both, value by value.
- In a desktop browser with a painted screen: 65 pictures a second (30 before), 9 MB, 4 % of one core at half that speed.
- The files of the page are part of the program now, so nothing can be missing or changed.
- **TEST with the Nest Hub:** it confirms each picture, so it cannot get too many. But at 60 a second it may have no time left for touches. If so, give it a limit.

## Step 4, checked

- The tests of the decisions, of a Hub that is lost, and of one that moves to a new address are moved to Rust and pass. New: a stand-in that speaks Cast, for opening, closing, a launch that is cancelled once, and broken connections.
- On the real network: the search finds the same device as the Python version. The connection to the Nest Hub takes 0.05 s, and shows which app is running. The Hub answers questions about itself only in HTTP/1.1.
- **TEST with the Nest Hub:** opening the page, and coming back after another app. That needs the installed HubMods to be closed, so it is done together with step 5.

## Step 5, checked

- `rust/relay` is a program of its own for Linux, without any libraries: 0.45 MB, built on Windows for x86_64 and ARM (`cargo build --release --target x86_64-unknown-linux-musl`). It uses 0.4 MB of memory (Python: 21 MB) and is ready 0.06 s after `wsl.exe` was started.
- What it announces is the same as from the Python version, byte for byte. It finds the addresses of WSL and Windows itself, so the Linux system needs no `ip`, `hostname` or Python.
- In WSL: connections are joined within 15 ms, a byte goes there and back in 0.13 ms, and it ends with HubMods.
- `rust/src/engine.rs` joins all parts of steps 1 to 5. With a stand-in for Stream Deck that came through WSL: 160 pictures in 0.3 s, a key press reached it after 0.17 ms, and the program used 5.5 MB.
- **TEST with the real Stream Deck app and the Nest Hub.**

## Steps 1 to 5 on the real devices, 2026-12-22

`headless` ran in place of the installed version, with a copy of the user's settings.

- The real Stream Deck app was connected 1.7 s after the start. The Hub loaded the page 12.6 s after it was told to, about as long as with the Python version.
- 18 key presses arrived, and the user confirms that the keys work.
- A copy of the 2560 × 1440 screen: 31 pictures a second on the Hub, 12 ms each (Python: 22). The program used 101 MB and 15 % of one core meanwhile, most of the memory for the graphics card.
- In a second round the Hub reached 39 and 42 pictures a second, 14 to 15 ms each. That keeps it busy about 60 % of the time.
- The buttons on the Hub that switch between deck and display worked each time. When the Hub closed the page, it was opened again 10 seconds later and was back after 12.
- The user says that touches feel good while a screen is shown at this speed, so there is no limit.
- **Still to confirm by the user:** the keys following the app.

## Step 6, checked

- All tests of the links and the profiles are moved to Rust and pass, with a stand-in for the Stream Deck app.
- The tables of keys were taken over by a script. `tools/compare_profiles.py`: all 306 pages for 13 apps on five decks are the same as from the Python version, and so are the programs found on this PC. The 166 key pictures differ by 0.6 of 255 in the middle, at most 3.7, which nobody can see.
- The real Stream Deck app answers through its connector within 0.2 s, and both versions say the same about the 13 apps.
- **TEST with the real Stream Deck app:** making a profile. That changes the user's own profiles, so it waits for the window in step 7, where the user can choose an app.

## Step 7, checked

The program is `rust/target/release/HubMods.exe`: one file of 6 MB (the Python version: 47 MB in many files), with the pages and the driver inside. Next to it belongs only the relay for Linux.

Next to the installed version, with a copy of the settings and ports of its own:

| | Python version | Rust |
|---|---|---|
| HubMods itself | 158 MB | 6.4 MB |
| With the window open, all helpers counted | about 400 MB | 264 to 273 MB, nearly all of it WebView2 |
| In the tray | the same as open | **7 MB, 22 MB with the helpers for WSL** |
| Until the window is there | not measured | 0.5 s, and 0.3 s when it comes back |

- The pages are the same files as before. All questions of the window were answered: state, settings, monitors, app keys, search.
- Closing the window ends its browser. A second start brings the window back. `HubMods.exe --quit` ends a running HubMods in 0.05 to 0.3 s, and nothing stays in WSL.
- The extra monitor, with the driver that is installed on the development PC: it came at its remembered place when a stand-in for a display connected, with the first picture after 0.4 s, and was gone after quitting.
- `--data <folder>` starts it with settings, ports and a name of its own, for tests next to an installed HubMods.
- The user tried it with the real settings and says that it works. The log shows the window closed and opened three times, and the extra monitor on the Nest Hub at 33 to 35 pictures a second. The settings were unchanged.

## Step 8, checked

`python installer/build.py` makes `HubMods-Setup-0.4.0.exe`: 4 MB (the Python version: 19 MB), with the licences of 161 packages. Microsoft's C++ library is part of the program.

In the virtual machine:

| | Result |
|---|---|
| Update from 0.3.0 | The old Python part is gone, the settings and the serial number of the deck stay |
| Update while HubMods runs | It quits by itself. Versions up to 0.3.0 have to be closed by the user, as before |
| The relay | Runs in the machine's own Linux |
| Adding the extra monitor | Works, only administrators may change the driver's folder, and a second time is refused |
| Showing it | Comes with a display, goes 20 seconds after it, and is put away at the next start after a crash |
| Uninstalling | No device, driver, registry entry, folder, firewall rule or trust is left. The settings stay on purpose. A trust in the driver's publisher that was there before stays too |

**Finished on 2026-12-22.** The user updated the PC, uses 0.4.1, and had the Python version removed. Its last state, with the three programs in `tools/` that compared both versions, is commit `53010bb`. The installer `HubMods-Setup-0.3.0.exe` is still in `dist/` on the development PC, and both versions read the same settings.

## The display since 0.5.0

The user found it laggy with "Sharp text" and blurred with "Fast". Each change was one JPEG around everything that had changed, in one quality.

- Changes are found in tiles of 32 pixels. Far ones stay apart, up to 24 boxes.
- A change of up to 12 % of the screen is sent in quality 93 with complete colours. Larger ones get the chosen quality at most, and less if the display needs more than 90 ms there and back.
- Every tile turns sharp 120 ms after its own last change (before: 400 ms after the last change anywhere), in portions, so that new changes do not wait.
- Large boxes are cut into strips of 160,000 pixels. The PC packs them at the same time (1.0 instead of 2.8 ms for the whole picture), and the browser unpacks them at the same time. One message holds all parts, so they appear together.
- The second picture under way follows half a trip after the first, so it is not old when it arrives. At most 66 a second.
- A shrunk screen is made clearer in the graphics card (`EDGES` in `card.rs`).
- In a desktop browser, before the limit of 66: 130 pictures a second with everything moving.
- On the Nest Hub (2nd gen), extra monitor, "Best quality": 22 to 39 pictures a second, 37 to 58 ms there and back, 18 to 30 KB each (before: up to 83 KB). The user calls it much better. The quality never had to drop.
- Its browser is Chrome 152 on Fuchsia with 4 cores and 1024 × 600 pixels. It can play H.264 (`MediaSource`) and has `RTCPeerConnection`, but no `VideoDecoder`. So video would be possible as a next step. How much delay it brings is not known.
- The log has two lines every 20 seconds: "ms there and back" from the PC and "ms each" from the page, which includes waiting for the picture before.

### Moves, since 0.6.0

On the Hub a large picture took 23 to 38 ms, mostly while something was scrolled or dragged. Most of such a picture is not new.

- The PC keeps what each page shows (`Seen` in `stream.rs`) and looks for parts that only moved (`moves.rs`). The page moves them on its canvas, and only what is still different is sent.
- Scrolling: rows are compared in strips of 64 pixels, four rows together. What stands still, such as a fixed header or a window on top, is left out, in up to 12 boxes.
- Dragging: Windows says where the window in front was in the last 0.4 seconds. Pictures lag a little behind, so all pairs of places are tried on samples.
- A move is used only if it saves at least 30 %. It need not be exact, because the rest is compared again. Only up and down, and only for screens that are not shrunk in the case of dragging.
- Large changes never get complete colours any more. In 0.6.0 their quality was 79 at most, and the user found "Best quality" blurred: with a video everything changes all the time, so nothing ever turns sharp. Since 0.6.1 the choice in the window decides (`Moving` in `stream.rs`): best quality 92, never below 84; balanced 84 to 62; fastest 68 to 40. They get lighter from 90, 60 and 40 ms there and back.
- On the Nest Hub with 0.6.0 and such a video: 42 pictures a second, 33 to 39 ms there and back, 16 KB each.
- Test with a stand-in that draws all it gets: after 90 random steps of scrolling, dragging and typing its picture is the same as the screen, less than 2 of 255 apart on average.
- In a desktop browser with a painted page that scrolls all the time: 58 pictures a second, 16 KB each, all with moves.
- The log says how many pictures had a move. **TEST on the Nest Hub.**

### Real video, since 0.7.0

What never rests is sent as H.264 instead of pictures, but only that part of the screen.

- `film.rs` finds it: tiles that keep changing (not by just moving), whose box is at least 128 x 96, half full, and the same for 0.7 s. It is over when it has been still for 0.5 s, or became another box. Then a picture of that part is sent, which turns sharp like all others, and after it the word that the video is over.
- `video.rs` makes it with Windows' own encoder (Media Foundation, in software, no waiting pictures). Its functions are looked up while running, because Windows N does not have them; there, all stays pictures.
- `mp4.rs` wraps each picture as a piece of an MP4 file without an end. It adds to the encoder's settings that no picture comes out of order. Without that note, players may hold some back.
- The page plays it with Media Source Extensions in a `<video>` over the canvas. WebCodecs would be simpler, but browsers only have it on secure pages, and ours is http.
- The page measures how long each picture takes from its arrival until it is seen. Pictures go on until 6 were seen (12 before 0.7.2) and the last ones took less than 180 ms. If the video does not start within 4 s, or gets later than that, the page says "cannot" and gets pictures from then on, and it tries again after 30 s, then after twice as long each time, up to 10 minutes.
- Until then the video is shown at 1 % and not at 0: at 0, Chrome draws it about once a second, and the measurement fails.
- The preview in the window never gets video.

Measured in Chrome on the development PC with `examples/page.rs film` (640 x 352, 30 pictures a second): 17 ms from arrival to the eye, 0.2 MB a second instead of 1.6.

On the user's Nest Hub, 0.7.0 was smoother than pictures ("Yes, smoother"), 57 to 70 ms late, but its player left out a quarter to a third of the pictures. Two reasons were found and removed in 0.7.1. That was enough in a browser on the PC, but not on the Hub, see below:

- Each picture was shown for as long as the one before had been. A film with 24 pictures on a screen with 60 has them 33 and 50 ms apart in turns, so these came out swapped. Now each has the time at which it came onto the screen, which Windows tells (`LastPresentTime`), and may last 100 ms, so that the player never runs dry and stops.
- The page changed the speed between 1 and 1.1 all the time. Now `steer` in `screen.js` looks at how long before its time the latest picture of the last second came, and keeps that at 20 ms, with 3 % more or less speed.

Also, no more than 60 pictures a second are sent on average, and after "cannot" the page tries again.

Measured with `examples/play.rs` and a network that takes 0 to 25 ms, in 6 seconds:

| | 0.7.0 | 0.7.1 |
|---|---|---|
| 24 a second: from the screen to the eye, 5 to 95 % | 22 to 54 ms | 49 to 55 ms |
| stops | 32 | 0 |
| left out, of 273 | 58 | 3 |
| 60 a second: from the screen to the eye, 5 to 95 % | 43 to 55 ms | 55 to 56 ms |

Do not measure in a browser that is not shown: it draws only a few times a second, and the video looks broken. A browser with `--headless=new` draws evenly.

**0.7.1 on the Nest Hub, 2026-12-23.** The user: "Yes, smooth". But the log shows that the browser on the PC was no good model of the Hub:

| | 0.7.0 | 0.7.1 |
|---|---|---|
| left out by the player | 26 to 35 % | 15 to 19 %, once 33 % |
| stops | not counted | 1 to 2 a second |
| from the arrival to the eye, middle | 57 to 70 ms | 53 to 56 ms, most between 30 and 80 |
| from the start until it plays | mostly 0.9 to 1.5 s | 1.7 to 2.2 s |

Why the Hub's player still stops is not known. It never had to go back to pictures.

**Since 0.7.2.** The stops could not be made to happen on the PC: not with a picture held back, a processor six times slower, or a network that takes up to 120 ms. So the page finds out on the display. While a video plays, it tries 20, 50, 80 and 110 ms in reserve for 7 seconds each (`tryOut` in `screen.js`), until less than 2 of 100 pictures go wrong. Otherwise it keeps the one with the best balance: 10 ms more have to save one picture of 100. The log says what each did, and how long a picture takes to unpack.

The slower start came from `steer`: it only jumped to the newest picture when more than a second behind, and a video chip that needs a second to begin is just under that. Until the video is shown, it now jumps from 0.25 s on. With a pretended chip like that: 1.4 s instead of 2.9.

A windowless Edge stops drawing after 10 seconds, unless it is started with `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding`.

**0.7.2 on the Nest Hub, 2026-12-23.** The cause was the time to unpack: the Hub needs 26 to 28 ms for a picture, and had only 20 ms in reserve.

| In reserve | Pictures that go wrong |
|---|---|
| 20 ms | 26.6 of 100 |
| 50 ms | 11.8 of 100 |
| 80 ms (kept) | 1.2 of 100 |

With 80 ms, over 4,200 pictures of a film: 24 a second, all that the film has, 28 left out (0.7 %) and 28 stops, about one in 6 seconds instead of 1 to 2 a second. From the arrival to the eye it takes 91 to 94 ms instead of 53 to 56.

Not better: a video still needs 1.6 to 2.8 s until it plays. The jump from 0.25 s on helped only the pretended chip. And the page forgets the reserve when it is loaded again, so the first 25 seconds of video are uneven each time.

**Since 0.7.3.** The page keeps the reserve in the browser (`localStorage`), and tries all of them again only if more than 5 of 100 pictures go wrong later.

At the start, only two pictures are under way until the page has seen one. Before, all pictures that came while the video chip woke up had to be unpacked one after another. If a player shows nothing before it has more, it gets one more every 0.3 s. With a pretended chip that needs 1 s to wake up and 27 ms for each picture, video begins after 1.4 to 1.7 s instead of 3.0. The log now has the steps of each start: `open`, `given` (the first picture), `ready`, `playing` and `seen`.

**0.7.3 on the Nest Hub, 2026-12-23.** This time the Hub chose 110 ms: 24.2 of 100 pictures went wrong with 20 ms, 3.6 with 50, 2.4 with 80 and none with 110. It kept that through three restarts of HubMods.

| | 0.7.2 | 0.7.3 |
|---|---|---|
| from the start until it plays | 1.6 to 2.8 s | 0.6 to 1.2 s, middle 0.7 s of 20 starts |
| left out | 28 of 4,200 | 26 of 9,600, 22 of them in one stretch |
| stops | 28 | 3 |
| from the arrival to the eye, middle | 91 to 94 ms | 111 to 125 ms |

Waking up the player takes most of the start: about 0.5 s until the first picture is seen.

### Moves on real pages, 2026-12-23

The log of the real Hub shows moves in only 2 of 171 reports, so real pages were scrolled in Edge, and the pictures given to the same detection (`examples/scroll.rs`, quality 90):

| Page | Scroll steps recognised | Data with moves | Without |
|---|---|---|---|
| Wikipedia | 29 of 29 | 270 KB | 1,353 KB |
| Wikipedia at 125 % | 26 of 27 | 241 KB | 1,550 KB |
| Hacker News | 15 of 15 | 316 KB | 1,906 KB |
| GitHub | 5 of 5 | 297 KB | 679 KB |

So the detection is not what keeps moves out of the log. Either little was scrolled there, or something in the running program is different.

**On the Nest Hub, the same evening.** The user scrolled a page for a while: 42 and 27 % of the pictures were sent as moves, at 26 to 31 a second. So it was the first: little had been scrolled.

But twice in that time HubMods began to film what looks like the page (1024 x 472 below the bars of the browser). A test with fast scrolling shows the same: single steps that go so far that nothing old is left cannot be moves, and look like a video. Since 0.7.4 no video begins where something moved in the last 3 seconds (`SCROLLS` in `stream.rs`). A real video on a page that was just scrolled therefore begins up to 3 seconds later.

**Fast scrolling, since 0.7.5.** With 0.7.4 the user found slow scrolling clear and smooth, but fast scrolling not smooth. The log had 24 pictures a second then, 67 % with a move, 53 ms there and back, 28 ms of it in the page. Fast scrolling brings many new lines with each step, and:

- they were cut into strips of 160,000 pixels, so one or two for a step, and most cores of the Hub had nothing to do. Now what is new is always cut into about four strips (`CORES` in `picture.rs`). In Edge on the PC, 320 rows unpack in 1.3 ms instead of 2.6, but 160 rows in 0.9 to 1.1 instead of 1.0 to 1.7.
- they were sent in quality 84 to 92. While something large is scrolled they now have 72 at most (`SCROLLED` in `stream.rs`), which is 21 to 38 % less data than 92 on real pages. They turn sharp 120 ms after they rest. Slow scrolling brings little that is new, and is sharp at once as before.

The log now says how many pictures a second there are while scrolling, without the pauses.

**Gliding, since 0.7.6.** 0.7.5 made no difference for the user: still 26 to 27 pictures a second while scrolling, 43 to 47 ms there and back. The PC needs only about 2 ms for a step. So the pictures cannot come much faster, but the page can show more than it gets: it knows how far each picture moved, and goes there in two or three steps, one for each picture of the display (`glide` in `screen.js`).

- The real canvas gets each picture at once and is always right. The steps are drawn on a second one above it (`.glider`), which disappears with the last step.
- Lines on their way out come from the picture before, new lines from the new one.
- What does not move along is left out, such as the mouse pointer or a button in the corner. Changed parts away from the new lines show such places. Where new lines come in, the PC says so (`still` in `moves.rs`), after the pictures in the message.
- Moves of less than 12 pixels have no steps, nor what was not recognised as moved.

The page now also says how long it worked on each picture, and the PC sends the next one after that time, or after half a trip if that is less, with up to three under way.

Measured with a pretended display (four slow cores, 9 ms of network each way, 60 redraws a second, 6 pixels of scrolling in each ms). A whole picture takes it:

| | 0.7.5 | 0.7.6 |
|---|---|---|
| 20 ms: pictures a second | 43 | 53 |
| 40 ms: steps a second that are seen | 33 | 57 |
| 40 ms: how uneven the steps are, in pixels | 93 | 40 |
| 60 ms: steps a second that are seen | 23 | 50 |
| 60 ms: how uneven the steps are, in pixels | 126 | 65 |

**Gliding is gone since 0.7.7.** On the Nest Hub 0.7.6 was worse. The user: while scrolling, the picture blurs or is misplaced, not every pixel moves, and some get stuck in the middle. The log agrees: 64 to 74 ms there and back instead of 43 to 47, and 54 ms in the page for each picture instead of 26 to 28. Drawing that costs a PC nothing is expensive there. And on real pages only parts are recognised as moved, so only parts can glide. The painted page of the test was too simple to show either. The three pictures under way are gone as well. All is as in 0.7.5 again.

Instead of guessing, the page now finds out once what the display is slow at (`examine` in `screen.js`): how long it unpacks new lines in one piece and in four, and how often a second it can show something new while it draws nothing, draws 128 rows, or moves the page and draws them, also with other kinds of canvas. Since 0.7.9 it runs once on each device, right after the page is loaded, and the PC sends nothing meanwhile. (0.7.7 and 0.7.8 waited for a quiet moment. That never came on the user's PC, where a video seems to run on the extra monitor whenever nothing covers it.) The log has the results as "unpacks in ms" and "draws".

**The edges of a video, since 0.7.9.** The log had videos of 960 x 576 at 32, 0 again and again, and beside them 26 to 30 pictures a second of 8 KB, 17 to 20 ms of work for the Hub each. `Watch::video` waited 0.7 s to be sure, and then gave the area as it was at the beginning of that time. The edges of a film change less and are noticed later, so they were missing, and were sent as pictures all the time. Now it gives the area as it is.

**No strip beside a video, since 0.7.10.** The user filmed the Hub with 0.7.8: a moving wallpaper, and on the left and right a strip of 32 pixels with a visible line. The middle was video, the strips were pictures. The film shows two differences on the Hub:

- Video is about 4 to 7 levels brighter and up to 12 levels bluer in grey parts than pictures (measured in the camera's picture, so only roughly). The video itself is right: with `examples/page.rs waves` it is less than 1.2 levels off on average in Edge. So the display shows video in another way. Why is not known.
- A curve has a step at the line, because video is seen about 0.1 s later than pictures.

So a gap of one tile between a video that fills half the screen or more and the edge of the screen now belongs to the video (`around` in `film.rs`), also if it stands still, such as the lower half of the taskbar. The bars of a browser are higher and stay sharp pictures. Around a smaller video on a page, a slight difference in colour can still be seen.

**What the Nest Hub measured with 0.7.8, 2026-12-24,** while the wallpaper was running as a video:

| | |
|---|---|
| unpack 128 new lines, in one piece / in four | 12.1 / 13.6 ms |
| unpack a whole picture in four pieces | 29.5 ms |
| something new a second, drawing nothing | 60 |
| drawing 128 lines | 44 |
| moving the page and drawing 128 lines | 37 |
| the same with a canvas for the processor (`willReadFrequently`) | 41 |
| the same with `desynchronized` | 55 |
| the same with two canvases | 37 |
| sliding the whole canvas with CSS | 36 |

So cutting new lines into four pieces does not help this display. **Without a video (0.7.10) all of these ways reach 60 a second,** 128 lines unpack in 5.3 ms and a whole picture in 14.1. So `desynchronized` is no gain by itself, and the display was not the limit. The measurement is out again since 0.7.11.

### Smooth scrolling, since 0.7.11

Measured on the real Nest Hub on 2026-12-24, with the user's permission: a window on the extra monitor scrolled a page of text by itself, at 500 to 4,000 pixels a second.

| | 0.7.10 | 0.7.11 |
|---|---|---|
| pictures a second | 23 to 24 | 47 to 57 |
| from one to the next, 5 to 95 % | 4 to 98 ms | 9 to 31 ms |
| there and back | 46 to 60 ms | 12 to 22 ms |
| of that, to unpack | 25 to 37 ms | 4 to 10 ms |
| size of each | 53 to 54 KB | 8 to 25 KB |

What was wrong, found with the pictures of real pages (`examples/scroll.rs`, with `AREAS=1` for the places):

- Whole tiles of 32 pixels were sent, also for a few new rows. Now each part is cut to what is different (`Area::trimmed`).
- Columns of 64 pixels began at fixed places, so a strip at the left edge of the text was not recognised as moved, and was sent in full height each time. The first and last column may be narrower now.
- Empty rows counted as not moved. So boxes began too late, and short lines made many boxes. Now empty rows belong to what is around them.
- While scrolling, resting tiles were sent once more to make them sharp, mostly empty ones. Now that waits.
- A slow step counts as small up to 5 % of the screen, and is sharp at once. Above that it has quality 72 until it rests.

Of two pictures under way, the second now follows after 0.75 of a trip instead of 0.5. On a page full of photos, 5 to 95 % of the gaps were 12 to 27 ms with it, 5 to 33 with 0.5, and 16 to 31 with only one under way.

The log says "while scrolling" how many pictures there were, how evenly, how large, and where the time went.

The user tried 0.7.11 the same day: "Yes, smooth". The only report from that has 23 pictures a second, 47 ms there and back and 29 ms to unpack 23 KB. That is no better than before in numbers, and slower than in the test (20 KB in 6 to 8 ms). It was in the first 20 seconds after the page was loaded, just after the wallpaper had been playing as a video, so the Hub may still have been busy. That is a guess from one report: look at later ones before relying on the numbers of the test.
