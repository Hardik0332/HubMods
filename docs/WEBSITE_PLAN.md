# HubMods website: Phase 1 plan

**Status, 2026-12-25:** the user chose to make the assets first and the website after that. The app is recorded and the assets are made (section 12), and the user approved them. Phase 2, the scroll journey, was built the same day (section 13), and the user found its pacing right. Phase 3, the hub and its tabs, followed (section 14) and waits for the user's look. The brief is `3d-website-build-prompt.md`; this plan follows it and says where it has to differ.

## 1. What is needed before Phase 3

| # | Missing | Why it matters | If nothing comes |
|---|---|---|---|
| 1 | Done: a recording of HubMods | Made on 2026-12-25 from HubMods' own page and PhoneBox's public demo, in `website/reference/` | |
| 2 | Done: download address | The release on GitHub, see section 22 | |
| 3 | **Larger text sizes than `DESIGN.md` has** | See section 3 | The sizes measured on Apple's page |
| 4 | Done: contact address, and the country for the terms | See section 23 | |
| 5 | Web address and host | Needed for the share image and page metadata | A placeholder, marked `TODO` |

## 2. Product facts found in the repository

| Field | Value | Source |
|---|---|---|
| Name | HubMods | `README.md` |
| In one sentence | A Windows app that turns a smart display into a touch Stream Deck, a second screen for Windows, or a desk panel | `README.md` |
| Version, size | 0.12.2, 4.4 MB | `rust/Cargo.toml`, `dist/` |
| Runs on | Windows 11, or Windows 10 version 2004 or later, 64-bit | `README.md`, `installer/HubMods.iss` |
| Tested on | One PC with Windows 11, one Nest Hub (2nd gen). Everything else is "expected to work" | `docs/SCREENS.md` |
| **Deck** | Stream Deck keys to touch, set up in Elgato's app. Six layouts. Keys that follow the app in use, ready-made for 22 apps. Needs the Stream Deck app and WSL | `README.md`, `docs/` |
| **Display** | A copy of a Windows screen, or an extra monitor that extends the desktop. Touches go back to Windows | `README.md` |
| **Panel** | Clock, weather, music and how busy the PC is. Drawn by PhoneBox, a free program by another maker (MIT) | `README.md` |

**The site has to say this openly:** unofficial and not affiliated with Elgato or Google; the installer is not signed, so Windows warns about it; Display has no sound and is not made for games or films; the Panel needs PhoneBox. Links to PhoneBox go only to its GitHub releases, because its maker warns about a copycat site that spread malware.

## 3. The design files

`DESIGN.md` and `SKILL.md` describe a calm, neutral system: black, white and `#f5f5f7` surfaces, one blue for actions, fully round buttons, short transitions (100 to 320 ms), a state for every situation of a control, and WCAG 2.2 AA.

| Problem | Decision |
|---|---|
| The text sizes end at 24 px, so there is no headline size | **Needs your OK:** add the sizes measured on Apple's page: 80/84, 56/60 and 48/52 px, weight 600, slightly tight. Labels stay 24/28, intro text 21/25 |
| The spacing ends at 11 px | Keep it inside controls. Add 16, 24, 32, 48, 64, 96 and 128 px for layout |
| The two files disagree on the inverse text colour and on the durations | `DESIGN.md` wins: `#f5f5f7`, and 100/240/300/320 ms |
| Grey `#86868b` is too weak on light surfaces: 3.6 to 1 on white, 3.3 to 1 on `#f5f5f7`. AA asks for 4.5 | Use `#6e6e73` there (5.1 and 4.7). `#86868b` only on black (5.8) |
| Blue `#0071e3` as small text misses AA on `#f5f5f7` (4.3) and on black (4.47) | Blue only as the fill of buttons, with white text (4.7). Text links are underlined |
| SF Pro may not be served from other sites | System font first, Inter as the fallback |

## 4. The references

### Of/Horse: structure

- Nine chapters, `00` to `08`: opening, one theme, an overview, four single properties, a summary, an epilogue. **It ends on the shot it began with**, as our chapter 10 does.
- Each chapter has a small label, a heading of a few words, and one sentence. "Tap to learn more" opens in place at the right, so the scene stays visible. Our Learn more sheets do the same on wide screens.
- Previous and next are named after the chapters, at the lower corners. A line with dots at the top shows the position.
- **Not copied:** the page is exactly one screen tall and imitates scrolling, so there is no scrollbar. The brief forbids that. Ours uses the real scroll position.

### Apple TV 4K: polish

Measured: 1,792 vh long, a sticky local nav 52 px high, and one section of 500 vh in which a TV frame stands still. The film in our brief adds up to **1,750 vh**, so its length is normal for such a page.

### What the attached recording shows

36 seconds, 2558 × 1272. Times are accurate to about 0.2 s. The sound was not checked.

| Time | What happens | Use for HubMods |
|---|---|---|
| 0.0–0.7 | Hero at rest: product, headline, one blue button | Chapter 00 |
| 0.7–3.5 | Light page gives way to a dark film; label and headline stand on it | Tone change before the dive |
| **3.5–6.1** | **The full-screen film shrinks until it is the picture on a TV, with the small box below it** | **The dive, played backwards.** Also the way out in chapter 09 |
| 6.1–6.5 | The TV rests, and only then the text fades in | "If the camera moves, the text rests" |
| 6.5–11.0 | Dark chapters, lines of text appear one by one | Text reveal |
| 11.0–12.5 | Hard edge back to a light page | Ours fades, because the scene never cuts |
| **16.0–25.3** | **One TV frame stands still while its picture is wiped by the edge of the next section** (about 19, 22 and 24 s) | Before / After, and one hub whose content changes |
| 25.5–33.0 | Cards on a grey page | Chapter 11 only |
| 33.0–36.0 | Footnotes and footer | Chapter 11 |

Its green, purple and red gradients are left out, as section 15 of the brief asks.

## 5. Chapters

Lengths and camera values are those of the brief unless noted.

| # | Chapter | Length | What happens | Headline |
|---|---|---|---|---|
| 00 | Arrival | 120vh | Close to the hub, the desk behind it; the hub wakes, then the monitor | Stream Deck keys on your smart display |
| 01 | The setup | 130vh | Light crosses the desk and settles on the hub | Put the display under your monitor. It needs no cable to the PC, only the same home network. |
| 02 | Before / After | 200vh | Before: a crowded monitor, and a hub that only shows the time. After: one clean window, and the hub runs HubMods | Fewer small windows on your monitor |
| 03 | The dive | 180vh | From the desk to the hub's glass | none |
| 04 | Three tabs | 80vh | Deck, Display and Panel, one line each | HubMods has three tabs |
| 05 | Deck | 220vh | Section 6 | The keys change with the app you use |
| 06 | Display | 220vh | Section 6 | A small second monitor with touch |
| 07 | Panel | 220vh | Section 6 | See how busy your PC is |
| 08 | Try it yourself | 100vh | The clickable demo, labelled "Demo data" | Try the display right here |
| 09 | How it works | 150vh | The whole desk, three steps | How to set it up |
| 10 | Download | 130vh | The opening shot, now alive | Get HubMods for Windows |
| 11 | Details | normal page | Requirements, FAQ, release notes, footer | |

**The three steps**, as in the app's welcome window: run the installer, choose your screen, choose what it shows. A note under them says what Deck and Panel need in addition.

**The FAQ** reuses the app's own help texts, plus: Is it official? Why does Windows warn me? Which screens work? Does the display have sound?

## 6. The three tours, and what changes

The brief's examples do not fit the real app in three places. These replace them:

| Beat | In the brief | Planned | Why |
|---|---|---|---|
| Deck 1 | Keys rise out of the glass | The same | |
| Deck 2 | A key opens an app on the monitor | The same | |
| Deck 3 | Keys flip to a second page | **Another app comes to the front on the monitor, and the keys flip in a wave to that app's keys** | Both are real. This one shows the PC acting on the hub, which is the core idea |
| Display 1 | Keys melt into one surface | The same. The surface is a Windows desktop | |
| Display 2 | Clock or media states | **A window is dragged off the lower edge of the monitor and arrives on the hub** | Display is a second Windows screen. It has no views of its own |
| Display 3 | The view adapts to the night | **A finger touches the hub, and the window reacts** | Display has no night mode. Deck's dim clock and the Panel's night screen are real, and move to Learn more |
| Panel 1 | The surface splits into readings | The same | |
| Panel 2 | Load rises: fans, glow, readings | The same, with CPU, GPU, memory and network | |
| Panel 3 | Load drops | The same | |

### How the same tiles become all three tabs

The scene has exactly **32 tiles** throughout, the number of keys in HubMods' standard 8 × 4 layout.

| State | The 32 tiles |
|---|---|
| Deck | 32 single keys with gaps and round corners |
| Display | The gaps close and the inner corners become square. Each tile carries 1/32 of the desktop picture |
| Panel | The tiles pull apart in groups: clock 8, music 12, CPU 2, GPU 2, RAM 2, network 2, memory 4. That is 32, in the layout of the recording |

Nothing is added, removed or faded. Each tile only changes its place, size, depth, its four corner radii and the part of the picture on it.

## 7. Motion

- **One number drives everything.** Real scroll position → Lenis → GSAP ticker → one master timeline with `scrub: true` → a progress value in a ref → read in the render loop. No React state per frame.
- **Reversible by design.** Camera, light and tiles are calculated from progress alone and remember nothing. Only the angle of the spinning fans depends on time.
- **Camera:** one smooth curve through the points in `chapters.ts`, with its own target and lens. In the middle third of each chapter it moves by no more than 2 % of that chapter's path.
- **End of the dive:** the hub's picture is about 153 × 90 mm. With FOV 28 on a 16:9 window, it fills 60 % of the width at a distance of **0.29 m**, along the normal of the tilted glass. That leaves about 19 % of the height above and below for captions. Other window shapes are calculated the same way.
- **Texture to HTML:** the four corners of the glass are projected to pixels, and the HTML is fitted to them. Both are drawn from the same data, and the change happens only while the camera rests.
- **A limit in the brief:** chapters 05 to 07 tilt the camera and lift the tiles, so flat HTML cannot be used there. HTML appears in 04 and 08. In between, the tiles use a texture of 2048 × 1200, sharper than the 1536 px they cover on a 2560 px window.
- **Text:** up 16 px with a fade, line by line, 320 ms. Interface parts move for 240 ms. No bounce.
- **Play tour** scrolls the real page through 04 to 07. Wheel, touch or a key stops it at once.
- **Reduced motion:** one still image per chapter with short fades, and all texts.

## 8. Models

Checked: Poly Haven's 522 models include no monitor, PC, keyboard, mouse or headphones. So all shapes but the plant are made in code.

| Model | Source | Detail |
|---|---|---|
| Hub | Code | Highest. 178 × 120 mm, bevelled glass, fabric base. No logo |
| 32 tiles | Code, one instanced mesh with its own shader | Highest |
| Monitor with arm | Code | High. About 817 × 364 mm, lower edge at 160 mm, so the hub has 40 mm of air above it |
| PC case, graphics card, cooler, fans | Code. Fans are separate meshes | High |
| Keyboard | Code, instanced keycaps | Medium |
| Mouse, headphones with stand | Code | Medium |
| Desk with legs, mat, wall, floor | Code, with scans from Poly Haven (CC0) | Low |
| Lamp | Code. The one from Poly Haven was bright orange and took the attention | Low |
| Plant | Poly Haven `potted_plant_04`, CC0, 6,097 polygons | Low |
| Light | Code: soft lamps with clean edges, no file. The HDRI put patterns of bulbs on the glass | |
| Key symbols | Lucide (ISC), or drawn by us | HubMods draws its keys with the icon font of Windows, which may not be put on a website. No Elgato icons and no app logos |

`CREDITS.md` lists all of them, also the CC0 ones.

## 9. Technology and files

Current versions, checked on npm on 2026-12-25:

| Package | Version | Note |
|---|---|---|
| next, react | 16.5.3, 19.3.1 | React Three Fiber allows React below 19.4 |
| **three** | **0.187, not the newest 0.188** | `postprocessing` 6.39.6 does not allow 0.188 yet |
| @react-three/fiber, drei, postprocessing | 9.8.2, 10.7.9, 3.2.2 | |
| gsap | 3.15.1 | Free licence |
| lenis, zustand, tailwindcss | 1.3.32, 5.1.1, 4.3.5 | |
| typescript | 7.1.2 | Next's support is tested first in Phase 2 |

The site gets its own folder in this repository, so texts and version numbers stay next to the app:

```
website/
├─ app/                 layout, page, metadata
├─ content/site.ts      all texts, links, version, download
├─ experience/          Canvas, CameraRig, Lights, chapters.ts
│  ├─ scenes/           setup, before-after, dive, tour
│  ├─ models/           hub, monitor, pc, keyboard, tiles ...
│  └─ materials/
├─ interface/           the hub's three tabs once, drawn as texture and as HTML
├─ components/          nav, captions, before-after, demo-ui/, download, faq, fallback/
├─ lib/                 scroll, device tier, hooks
├─ public/              models/, textures/, posters/
└─ CREDITS.md
```

`interface/` is an addition to the brief's structure. It holds the data that the texture and the HTML share.

**On phones,** the hub's picture fills about 92 % of the width. An 8 × 4 key would be only 40 px there, so phones show HubMods' real **5 × 3** layout with keys of about 64 px.

## 10. Risks

| Risk | Likelihood | Response |
|---|---|---|
| Models made in code look like toys in close-up | **High** | The hub first, judged in close-up before the rest is built. The PC case stays behind and out of focus |
| The change from texture to HTML can be seen | Medium | One source for both, change only at rest, screenshots compared by pixels |
| The morph looks like sliding cards, not one material | Medium | Built early in Phase 3, before the details |
| Before / After costs two pictures per frame | Medium | Only in that chapter, with lower resolution if frames drop |
| Slow on phones | Medium | Simpler materials, no real transmission, stills on the weakest ones |
| Frame rates cannot be proved here | Medium | This PC has an RTX 4060 Ti. It also has Intel graphics, which comes closer to a normal laptop. A real phone is needed for the phone number |
| The Panel is taken for HubMods' own work | Medium | Named as PhoneBox in chapter 07, Learn more and the FAQ |
| Elgato or Google objects | Low | Names only in text, no logos, "unofficial" in the footer |

## 11. After approval

Phase 2 builds the whole scroll journey with simple shapes: camera, chapter lengths, nav and placeholder texts. It needs nothing from section 1.

## 12. The assets

Made on 2026-12-25 with the scripts in `website/workshop/` (its README says how). On the same day the user asked for a more real look with textures, and for the phone set and baked shadows before the website. Both are done.

| | Computers | Phones | Goal |
|---|---|---|---|
| First scene: models, stored light, two screens | 4.85 MB | 2.25 MB | 5 and 2.5 MB |
| Parts to draw | 71 at most | 71 at most | 150 |
| Triangles | 222,000 | 102,000 | |

- `public/models/` has `hub.glb` (close-up quality) and `setup.glb` (everything else), and both again with `-phone`.
- **Every visible surface has a texture** in its real size: scans for wood, linen, leather, wall and floor, own ones for plastic, metal, paint, circuit board, braided cable, fabric and fingerprints on glass.
- **Light and shadows are stored in the models.** Three kinds can be dimmed on their own: the room, the large lamp, and the small lamps and screens. So Before / After, the darker chapters and the load in the PC need no new light. The still pictures are drawn in the same way as the live page, so they show what it can look like.
- `node check.mjs` loads both sets as the website will and looks for missing names, textures, light, fans that turn beside their middle, screens of the wrong shape, and too large files. On 2026-12-25 it found nothing.

Time for one picture of the first scene, measured on this PC with 1440 × 900 points:

| Graphics | Sharpness 2 | Sharpness 1.5 |
|---|---|---|
| NVIDIA RTX 4060 Ti | 3 ms | |
| Intel UHD 770, closer to a normal laptop | 21 ms, 48 a second | 14 ms, 72 a second |

So the site has to lower the sharpness by itself on such laptops, as the brief asks. This is only the scene, without tiles, page and scrolling. **No phone has been measured**: here the phone set takes 4 ms on the Intel graphics.

For Phase 3:

- **Tone mapping changes the colours of the screens.** `live.js` takes that back, so that the change from texture to HTML is not seen. Effects laid over the whole picture would undo it.
- The stored light belongs to the places of the things. If something moves in `models/setup.js`, bake again.
- The 32 tiles are not part of these models. They get their light live.

Not done: KTX2 textures, which would save memory on the graphics card.

## 13. Phase 2: the scroll journey

Built on 2026-12-25 with the finished models instead of simple shapes. `website/README.md` says where everything is.

**There:** one camera path through all chapters, light and screens that follow the scroll, navigation, chapter counter, texts from `content/site.ts`, Before / After as real 3D with a line that follows the scroll, mouse, touch and arrow keys, the PC that gets to work in the Panel chapter, the line of light, requirements, questions and footer, a start picture until the 3D is there, and a page that stays complete without 3D.

**Changed while building:**

| What | Why |
|---|---|
| Texts of the light chapters stand above the desk, not beside it | Beside it they covered the PC |
| The Panel text stands on the right | On the left it hid the PC just when it gets to work |
| The hub is turned less in the Deck chapter, and the camera leans against it | It seemed to tip over |
| Text sizes beyond `DESIGN.md` are those measured on Apple's page (section 3) | Not confirmed by the user yet |
| `drei` and post-processing are not installed | Nothing needs them so far, and effects over the whole picture would change the colours of the screens |

**Tested** (`tests/`): the path has no jumps and hits nothing in six window shapes, scrolling down and up gives the same picture to the pixel, all navigation links end where a chapter rests, keys and Tab work with visible rings, all texts have a contrast of at least 5.8 to 1, and it fits at 390, 768, 1440 and 2560 px.

**Speed** while scrolling through everything, 1440 × 900: NVIDIA RTX 4060 Ti 177 pictures a second. Intel UHD 770: 133, after the page lowered its sharpness from 2 to 1.5 by itself, 95 of 100 pictures within 16.7 ms. No real phone or laptop was measured.

**Open, for the next phases:** the 32 tiles and their morph, the change from picture to HTML, the full tours, Try it yourself (its text is a placeholder), Learn more, Play tour, blur behind the hub, a phone held sideways (texts run into the desk), and complete still versions for less motion and no 3D.

## 14. Phase 3: the hub and its tabs

Built on 2026-12-25.

**The 32 tiles** (`experience/tiles.ts`, `experience/materials/tiles.js`) rise out of the glass as thick keys, turn over in a wave, flow together into one desktop, sink into the glass, and later come apart into the panel: clock 8, music 12, CPU, GPU, RAM and network 2 each, memory 4. Each tile goes to the place that makes all ways together the shortest. On the way to the panel they turn into dark glass first, because half-faded pictures that cross each other were hard to read.

**The tours**, all in `tour` in `experience/chapters.ts`:

| Tab | What happens |
|---|---|
| Deck | The keys rise. A finger presses **Browser**, the browser opens on the monitor, and the keys turn over to those of the browser. Then a document comes to the front, and they turn again |
| Display | The keys become a desktop of Windows. A window is dragged over the lower edge of the monitor and arrives on the hub, passing behind the task bar as in Windows. A finger ticks a task |
| Panel | The desktop comes apart into the readings. The PC gets to work: its light, its fans and the numbers rise together, and fall again |

**One source for the hub's pictures.** `interface/` has the three tabs as a page. The 3D shows photographs of that page (`tests/pictures.mjs`), and in the chapters Overview and Try it yourself the page itself lies on the glass. Page and picture differ by 1.2 to 1.7 of 255; one point beside each other it would be 4 to 6. The numbers of the panel are drawn by the same code in both.

**Try it yourself** was planned for Phase 5 and came with this: keys say which shortcut they send (those of `rust/src/app_keys.rs`), app keys change the deck, tasks can be ticked, the window can be moved, the music stopped. It says "Demo data". On phones the deck has HubMods' own 5 × 3 layout there.

**Found and solved:** drawing the line of Before / After and the page for the first time took the browser 0.2 seconds, a jerk in the middle of a scroll. Both are now drawn once, unseen, while the site loads.

**Tested:** 36 checks in `tests/use.mjs`, twice with the same result, and `tests/journey.mjs`: the tiles never jump, never leave the screen, and only appear and vanish in the glass. Speed while scrolling through everything at 1440 × 900: about 170 pictures a second on the RTX 4060 Ti and about 120 on the Intel UHD 770, which lowers the sharpness to 1.5. Still no real phone or laptop.

**Open:** blur behind the hub and the final look of Before / After (Phase 4), Learn more, Play tour and the finished details page (Phase 5), a phone held sideways, complete still versions for less motion and no 3D, KTX2 (Phase 6). For less motion the tours now show only one moment of each tab.

## 15. Phase 4: the world

Built on 2026-12-25 and 26.

**Blur behind the hub** (`experience/blur.ts`). From the dive to Try it yourself, what lies away from the hub is out of focus, by the formula of a real lens. `lens` in `experience/chapters.ts` says how wide it is open: less in Display, where the window on the monitor has to be read. The hub is drawn after the blur, so it keeps every point and every colour, and the change from picture to page is as exact as before. `tests/journey.mjs` checks that nothing stands between the hub and the camera meanwhile.

**Light** (`experience/materials/stored-light.js`):

| What | How |
|---|---|
| Sun through a window | The large lamp shines through a window with three by three panes. On the way from the first view to the second its light moves over the wall, the PC and the desk, and comes to rest with the hub in the light |
| Reflections | The mirrored room turns with it, so highlights glide over glass and metal |
| Light of the monitor | It was followed on its own and gets the mean colour of what the monitor shows. Press Browser, and the desk gets brighter |
| Light of the hub | Falls on the mat, desk and keyboard before it, in the colour of its picture |
| Night, in Panel | Cool light from the window against the warm light of the PC |

**Before / After.** Before is flat, grey and crowded, After has the window light and one page over the whole monitor. The handle and its two labels hang in the gap between the monitor and the hub: the 3D scene works out where that is for each shape of window.

**The page on the monitor** was a small article on a large white surface, which looked like a hole in the picture. It is now a whole website, a coast cut from paper, drawn for this project (`workshop/pictures/screens.js`).

**Tested:** all 36 checks of `tests/use.mjs`, `tests/journey.mjs`, and `workshop/check.mjs`. First scene 4.97 MB on desktops and 2.36 MB on phones. The limits are 5 and 2.5, so anything new needs to save something first.

| Scrolling through everything | Pictures a second | Sharpness at the end |
|---|---|---|
| RTX 4060 Ti, 1440 x 900 | 180 | 2 of 2 |
| Intel UHD 770, 1440 x 900 | 110 to 115, 95 of 100 within 17 ms | 1.5 of 2 |
| Intel UHD 770, phone set, 390 x 844 | 178 | 1.5 of 1.5 |

When a slow card lowers its sharpness, that one picture takes 50 to 70 ms. `tests/cost.mjs` shows what one picture costs in each chapter. Still no real phone or laptop.

**Open:** Learn more, Play tour and the finished details page (Phase 5). A phone held sideways, complete still versions for less motion and no 3D, KTX2, and the web address in the page's data (Phase 6).

## 16. Phase 5: the interface

Built on 2026-12-26.

**Learn more** (`components/Sheets.tsx`). Each tab has a sheet with everything it can do. It opens where the text of the chapter stands, so the hub stays in view; on tall screens it comes from below. Escape, the cross and a click beside it close it, and the page behind it does not move. All texts are in `more` in `content/site.ts` and were taken from HubMods' own window and from its documents. Nothing in them is new.

**Play tour** (`lib/tour.ts`). It scrolls from the overview through Deck, Display and Panel in 55 seconds and ends at Try it yourself, one chapter later than the brief says, because the hub can be touched there. Any wheel, finger, click or key stops it at once. It slows down where something has to be seen, so that each line can be read for at least 3.7 seconds; `pace` in `experience/chapters.ts` sets the speed. The button is in the overview, as planned, and also at the start, where it is the only thing to press while there is no download. It is not there for less motion or without 3D.

**Download.** The end of the film says whether HubMods works with the visitor's Windows, or that it does not run on a Mac, for example. On a phone it offers to send the address of the site to the PC, and the other download buttons lead there. What the browser tells about the device is neither stored nor sent. The button was also tried with an address: it only has to be written into `download.url` in `content/site.ts`.

**The page below the film** has what HubMods needs, which screens work and how sure that is (from `docs/SCREENS.md`), twelve questions, what is new in each version (from the history of the app), links and the notice that this is no official product.

**Also new:** an address such as `/#deck` leads to where that chapter can be read.

**Tested:** all 53 checks of `tests/use.mjs`, among them a whole tour, and `tests/journey.mjs`, which also calculates how long each line of the tour stays. Speed and sizes as in phase 4.

**Open:** a phone held sideways, complete still versions for less motion and no 3D, KTX2, the web address in the page's data, and the checklist of the brief (Phase 6). From the user: the download address, a contact address, the terms (`docs/TERMS.md` has gaps, so the site does not link to them), and whether HubMods is free, which the site does not say.

## 17. The wall, and light and dark mode

Built on 2026-12-26, before Phase 6. The user sent a photo of a desk before a wall with wooden slats and lights, and asked for a background like it: "in light mode the lights will be off and the sun rays will be there on the setup and the environment will be well lit and in the dark mode the environment will be dark and the back setup lights will be on".

**The wall** (`workshop/models/backdrop.js`) has what the photo shows: two panels of slats with strips of light, shelves, bulbs with visible threads, a trailing plant, light tiles and a sign. The two sides are not alike, and there are things of somebody who works there: a mug, a notebook, notes, a photograph, a camera. The lamp like a spring and the sticks of light of the photo are not there: small in the picture, nobody could tell what they are, so a round lamp stands on the shelf. The sign in the photo belongs to that desk, so ours is a small display with keys. The desk is now walnut. The photo is only in `reference/`, which is not in git.

**Light and dark mode** (`lib/theme.ts`, the button beside Download). The first visit follows the visitor's system, after that their choice, which stays in their browser. It changes the room and the whole page: texts, bars, Learn more and the details.

| | Light mode | Dark mode |
|---|---|---|
| Room | Bright. The sun shines through a window, and its rays can be seen | Evening |
| Lamps on the wall, desk and in the bulbs | Off, frosted white | On, amber, with halos. The desk mirrors the strips |
| Before | Flat and grey | Lamps off |
| Change | 1.3 s | 2 s: the sun goes, then the lamps go on one after the other, from the middle outwards |

**This changes the brief:** until now the film was light at the start and the end, and dark in the middle. Now each mode keeps its light from start to end, because a visitor who chooses light mode should not end up in the dark. Each chapter has a `day` and an `evening` in `experience/chapters.ts`.

**How.** The stored light of the lamp on the desk is now that of all lamps, so a day costs nothing more to draw. The hub and the rest are one file, `setup.glb`, because they share textures.

**Tested:** all 62 checks of `tests/use.mjs`, now with dark mode and the contrast of all texts in both, `tests/journey.mjs` and `workshop/check.mjs`. First scene 4.73 MB on desktops (4.97 before) and 2.47 MB on phones. 105 parts to draw, of at most 150.

| Scrolling through everything | Pictures a second | Sharpness at the end |
|---|---|---|
| RTX 4060 Ti, 1440 x 900 | 180 | 2 of 2 |
| Intel UHD 770, 1440 x 900, light or dark | 112 to 114 | 1.5 of 2 |
| Intel UHD 770, phone set, dark | 178 | 1.5 of 1.5 |

Still open is what section 16 lists for Phase 6.

## 18. Phase 6: the finish

Built on 2026-12-26.

**One list of still moments** (`stills` in `experience/chapters.ts`) serves everybody who does not see the film move. There are 18, one for each beat.

| For whom | What they get |
|---|---|
| Less motion | The 3D stands still at these moments and fades from one to the next. The fans do not turn, the lights change at once, and there is no tour that plays by itself |
| No 3D | The same moments as pictures, by day and in the evening, wide and tall (`tests/stills.mjs`, 68 pictures, 2.4 MB, loaded one by one). The line of Before / After can still be moved, and the hub can still be touched |
| The graphics card takes the 3D away, as phones do when they sleep | The pictures go on, and the 3D comes back by itself |
| Somebody scrolls on before the 3D is loaded | The picture of that chapter |

**Low windows.** On a common laptop, 1366 x 625 points, texts ran into the monitor. There, and on phones held sideways, the text now stands on the left and the desk moves to the right (`flat` in `experience/chapters.ts` and `globals.css`). A test looks for texts that lie on the monitor, in nine sizes of window.

**Page data.** Title, description, picture for links, icon for phones, a page for wrong addresses, and data for search engines without price, ratings or reviews. As long as `address` in `content/site.ts` is empty, search engines are asked to stay away.

**Not done: KTX2.** The brief asks for it. It would save memory on the graphics card (now 390 MB on desktops and 97 MB on phones), but in good quality the pictures would be several times larger to load, far beyond the limit of 5 MB. Instead they are WebP, and phones get a set of half the size.

### The checklist of the brief

| | Result |
|---|---|
| Scrolling is smooth, continuous and reversible | Yes. The same place from above and from below is the same picture, 0.000 of 255 |
| No visible jump when the picture on the hub becomes a page | Yes. They differ by 1.2 to 1.6 of 255 |
| Deck, Display and Panel morph with the same tiles | Yes, 32 of them |
| Actions on the hub affect PC and monitor | Yes: windows, light on the desk, fans and glow |
| Before / After by scroll, drag, touch and keys | Yes, all four tested |
| Play tour stops when the visitor does something | Yes: wheel, click, finger and key |
| Nav links land in the resting zone | Yes |
| Download works or says "Coming soon" | "Coming soon". Tried with an address too |
| 390, 768, 1440 and 2560 px | Yes, and 667, 844, 1280, 1366 and 1536 |
| Less motion and no 3D are complete | Yes |
| Speed measured | See below |
| No invented claims, credits complete | Yes |

| Target | Measured |
|---|---|
| 60 pictures a second on a laptop | 111 on the Intel UHD 770, which lowers its sharpness to 1.5. 180 on the RTX 4060 Ti |
| 30 on a phone | 177 with the phone set on the Intel UHD 770. No real phone was tested |
| Largest part of the first view under 2.5 s | 0.5 s, and 0.7 s on slow 4G with a slow processor |
| 5 MB on desktops, 2.5 MB on phones | 4.73 and 2.47 MB |
| Under 150 parts for each picture, without Before / After | 107 at most |
| Until the 3D is awake | 9 s at 10 Mbit/s, 21 s on slow 4G. The page can be used all the time |
| Accessibility (axe-core, WCAG 2.2 AA) | No faults, in both modes |

81 checks in `tests/use.mjs`. **Not tested:** a real phone or laptop, Firefox and Safari.

### On a Pixel

On 2026-12-26 the finished site ran on the user's Android emulator (Pixel 10 Pro XL, Android 17, Chrome 145), with real swipes and finger events: scrolling, menu, Learn more, the line, the hub, the tour, dark mode, sideways, sleep, and another app in between. It showed what no browser on a PC did:

| Seen on the Pixel | Now |
|---|---|
| When the address bar went away, the veil behind the text ended too early and left a bare strip at the bottom | It reaches as far down as the picture |
| In light mode the veil lay over the lower keys of the hub | It begins just above the text, wherever that is |
| The sharpness was lowered because of pauses while loading, although it helped nothing: the emulator shows about 20 pictures a second on every page. Phones that save power do the same with 30 | Loading does not count. Where less sharpness makes nothing faster, the site goes back to full sharpness |
| A lowered sharpness came back in the middle of scrolling | It stays |
| Sideways, the arrows of the chapters stood in the middle | They follow the window |

The emulator itself crashed several times while the page was loaded anew. Its record says why: a fault in `goldfish_sync`, the emulator's own graphics driver, in the kernel. Real phones do not have it. A real phone is still not tested.

### Before it goes online

Done, see sections 22 and 23: the download address, a contact address, the web address, and the terms.

## 19. More like a photograph, and the other screens

Built on 2026-12-26. The user said: "it is still not looking like real like graphics. improve the textures more and more depth", and that the many devices HubMods works on were only written about, not shown.

**What made it look drawn, and what replaced it**

| Before | Now |
|---|---|
| One large soft lamp, its shadows stored in the models | A parallel sun through a window with panes (`experience/materials/sun.js`). Its shadows are drawn once by the graphics card and are sharp near a thing, softer farther away. A plant at the window, never seen, throws soft shadows of leaves on desk and hub. Stored in the models is only what comes back from other things |
| Things mirrored a made-up studio | They mirror a photographed room (`room.webp`, 10 KB) |
| The desk mirrored only the strips on the wall, by formula | The desk mirrors what stands on it, sharp at its foot and softer farther up (`experience/pool.ts`) |
| Drawn landscapes on the monitor and the hub | Photographs (`workshop/photos.py`) |
| Pale oak, tinted brown | A walnut scan of 1 m. Each slat has its own tone |
| Leaves of nine corners in one green | Bent leaves with veins and spots, which the sun shines through |
| Colours of a drawing | The curve of a film (ACES), a cool shade against a warm sun, a little glow around bright things, darker corners, and a trace of grain (`experience/blur.ts`) |
| The veil under the text covered part of the keys | It lies behind the hub now |

**The chapter "Your screens"** (`anywhere`, between "Try it yourself" and "How it works", and in the navigation as Screens). Left of the desk stands a sideboard with eight screens in their real sizes, from 5.5 to 15.6 inches: phone, Echo Show 5, Nest Hub, Lenovo Smart Display 8, Nest Hub Max, tablet, a laptop with Chrome, Echo Show 15. The camera passes along them, they wake one after the other, and under each stands what it is and whether it was tried. "Tested" is only said of the Nest Hub (2nd gen) and Chrome on Windows, as in [SCREENS.md](SCREENS.md); all others say "Should work". They carry no logos. The details below the film show the same row as a picture above the table. The sideboard is a file of its own (566 KB, phones 380 KB) that loads after everything else.

**Measured**

| | Limit | Now |
|---|---|---|
| First scene, desktop and phone | 5 and 2.5 MB | 4.77 and 2.38 MB |
| Drawings for a picture | 150, except Before / After | at most 150, in the evening (`tests/calls.mjs`). Before / After 229 |
| RTX 4060 Ti, 1440 x 900 | 60 a second | 180, sharpness 2 of 2 |
| Intel UHD 770, 1440 x 900 | 60 a second | 114, 95 of 100 within 16.7 ms, sharpness 1.25 of 2 (1.5 before) |
| Intel UHD 770, phone set | 30 a second | 167, sharpness 1.5 of 1.5 |
| First text and largest part | 2.5 s | 0.42 to 0.69 s |

The programs for the graphics card are now made beside the page (`compileAsync`): the longest pause while loading fell from 1.4 to 0.14 seconds, and the 3D is there after 8.1 instead of 9.0 seconds at 10 Mbit/s.

All 98 checks of `tests/use.mjs` passed twice in a row, and `tests/audit.mjs`, `tests/journey.mjs` and `workshop/check.mjs` found nothing. Not tested again since: the Pixel emulator, and as before a real phone, Firefox and Safari.

## 20. Four corrections

Made on 2026-12-26, after the user looked at section 19.

| What the user saw | Cause | Now |
|---|---|---|
| The monitor is too bright | It shone at full power, and its glow lay over the text and the frame | Its brightness belongs to the light of a chapter (`monitor` in `experience/chapters.ts`): 0.7 by day, 0.4 in the evening |
| The graphics card and a fan are in each other | The card was 318 mm long, and stood 38 mm in the front fans and 3 mm in the fan of the cooler | 268 mm long and 16 mm lower: 10 mm free in front, 12 mm above |
| An error in the preview | A browser extension writes marks (`bis_skin_checked`) into the page before React looks at it. The finished site does not report that | A script takes them away, only in the preview |
| The tour is too fast at first and then too slow | It rushed to the overview in 3 seconds, and then ran at three speeds | One pace from wherever it is started, `pace` in `experience/chapters.ts`. In the chapter Deck the lines are spread more evenly, so that each can still be read |

By the user's wish the tests were not run after these changes, only at the end of all changes. `tests/use.mjs` and `tests/journey.mjs` already know the new pace.

## 21. Less of a template

Built on 2026-12-26. The user asked for a list of everything that looked generated, and went through its 16 points one at a time, keeping or refusing each.

| # | Kept | What changed |
|---|---|---|
| 1 | Yes | The page below begins with the real app: its window, photographed from its own files (`tests/window.mjs`), and a recording of its page |
| 2, 3 | Yes | The first sentence says what HubMods does. Headlines are plain sentences without a full stop |
| 4 | Yes | The film begins close to the hub, which fills 30 % of the width instead of 9 % |
| 5 | Yes | The first button works: "Try it yourself". "Coming soon" stands there once, as text. With a `download.url`, the download buttons come by themselves |
| 6, 7 | Yes | Two different sides of the wall, things somebody uses, large bulbs, a round lamp, whole light tiles, no light sticks |
| 8 | Yes | The monitor shows HubMods' own window, this website, its code and `docs/SCREENS.md`. The song exists. Invented are only the readings, the weather and the clock, and the panel says "Demo data" |
| 9 | Yes | Each device on the sideboard shows another layout of the app |
| 10 | Yes | A case of dark metal with wooden slats, no glowing rings |
| 11 | No | A plain area instead of the soft veil behind the text |
| 12 | Yes | No chapter has the form of the one before: app keys, live numbers, steps, one paragraph, one sentence. Nothing flies in |
| 13 | No | The dark bar, amber buttons and another typeface |
| 14 | Yes | The chip shows the name and a line for how far one is, no number |
| 15 | Yes | The length stays. "Skip to details" goes past the film |
| 16 | Yes | All texts checked against the app and the README, and made less stiff |

**After that,** also asked for by the user: a header without a bar, in which the page goes out of focus step by step (`.edge` in `globals.css`), with the app's icon. The recording has no controls and repeats itself. The fans turn whenever one of them is in the picture, with about 30 pictures a second while nothing else moves, and no picture is drawn where none can be seen. The line of light from the PC to the hub is gone, because no cable is needed.

**Measured at the end**

| | Limit | Now |
|---|---|---|
| `tests/use.mjs` | | 98 of 98 |
| Accessibility (axe-core, WCAG 2.2 AA) | | No faults, in both modes |
| First scene, desktop and phone | 5 and 2.5 MB | 4.70 and 2.34 MB |
| Drawings for a picture | 150, except Before / After | 149 at most. Before / After 228 |
| RTX 4060 Ti, 1440 x 900 | 60 a second | 179, sharpness 2 of 2 |
| Intel UHD 770, 1440 x 900 | 60 a second | 107, 95 of 100 within 16.8 ms, sharpness 1 of 2 |
| Intel UHD 770, phone set | 30 a second | 160, sharpness 1.5 of 1.5 |
| Largest part of the first view | 2.5 s | 0.49 s, and 0.73 s on slow 4G with a slow processor |

Not tested: a real phone or laptop, Firefox and Safari.

## 22. On Cloudflare Pages

Online since 2026-12-26: https://hubmods.pages.dev. One full visit loads 7.6 MB on a computer and 4.2 MB on a phone. Cloudflare Pages does not limit that; the free plan of Firebase Hosting ends at 10 GB a month, about 1,300 visits.

The installer (4.4 MB) lay beside the page at first. Chrome blocked it there as "suspicious", because it is new and not signed, but let the same file through from GitHub. So the repository is public since 2026-12-26, and the buttons lead to the release there. This is no promise: Chrome can still warn somebody. On a PC the header, the start and the end have download buttons; a phone gets "Try it yourself" and "Send to my PC". Beside the last button a link explains why Windows warns. `website/publish.mjs` checks that app, page and installer are the same version and that GitHub has the same file, and looks for private paths. The steps are in `website/README.md`.

A push to `main` that changes the website puts it online by itself, with `.github/workflows/website.yml`.

`tests/use.mjs` downloads the installer through all three buttons and compares it with the original.

## 23. Contact, free, and the terms

- The page says that HubMods is free: under both download buttons, in the questions, and in the data for search engines.
- The contact address stands in the footer and at the end of the terms.
- `docs/TERMS.md` is finished. It names India, and describes the app of today: no parts under the LGPL any more, the driver of the extra monitor, what the log holds, and what comes from the internet. No lawyer has checked it.
- The page `/terms` shows that file, so there is only one text. `tests/audit.mjs` looks at it too.
- `publish.mjs` lets the contact address through, and still stops at any other private address.

## 24. Lazy loading

Until 2026-12-26 the 3D loaded the pictures of all chapters right after the start. Now `experience/ahead.ts` reads from the story which pictures each chapter shows, and `experience/Stage.tsx` loads them while the visitor moves towards them: two chapters ahead, one back, and first the chapter a click in the menu leads to.

| Without scrolling | Before | Now |
|---|---|---|
| Computer | 9.9 MB | 5.6 MB |
| Phone | 5.0 MB | 3.2 MB |

- The sideboard stands at the edge of the picture from the end of the start on. So its model comes with the first movement, and only in upright windows later. The pictures on its eight screens always come later.
- `experience/fetch-picture.ts` lets the browser unpack a picture beside the page and gives the graphics card one at a time. Without that, scrolling stopped for up to 0.1 s.
- The recording gets its first picture only when it is near. The screenshots below the film waited already.
- `tests/use.mjs lazy` checks what is not loaded, and that every chapter has its pictures in time with 10 Mbit/s and on a phone with 4G. `tests/speed.mjs ... fresh` scrolls while it is still loading. The other tests ask for everything first.

## 25. Sharp on phones

On a real phone everything looked blurred. The 3D was drawn with 1.5 points for each one of the page, and on a slow phone with 1, while its screen has 2.6 to 3.

- `stepsFor` in `experience/Stage.tsx`: a phone starts with every point its screen has (2.6 if it has three). A slow one gets fewer for what is behind the hub, but only while the picture moves: standing still, it is as clear as on a fast phone. The hub itself never gets fewer than 1.75. Computers are as before.
- What the hub shows is 1536 instead of 1024 points wide on phones (`tests/pictures.mjs phone`).
- In upright windows the lens is half as wide open, so the background is softer than the hub, but not lost.
- The start pictures and the film as pictures have more points for phones.

Intel UHD 770 with the phone set: 77 pictures a second, 154 before. Start on a phone: 3.2 MB, as before.
