# Stream Deck models, and which ones HubMods should offer

Researched on 2026-12-22, with Stream Deck app 8.0.0.24582. Sources are at the end.

## Result

HubMods pretends to be Elgato's Network Dock, so it can only offer models that the dock supports. Those have six different layouts. HubMods has three of them. **Two of the other three are worth building: the Neo and the + XL.** The third, the Mini, would be worse than the custom 3 × 2 grid HubMods already has.

| Layout | Models with it | In HubMods | Decision |
|---|---|---|---|
| 8 × 4 | XL, XL 2022, Module 32 | Yes | Done |
| 5 × 3 | Stream Deck 2019, MK.2, MK.2 Scissor Keys, Module 15 | Yes | Done |
| 4 × 2, touch strip, 4 dials | + | Yes, since 0.1.5 | Done |
| 4 × 2, info bar, 2 touch points | Neo | No | **Build first** |
| 9 × 4, touch strip, 6 dials | + XL | No | **Build second** |
| 3 × 2 | Mini, Mini 2022, Mini Discord, Module 6 | No, but custom 3 × 2 | Skip |

Models with the same layout differ in their case, keys or cable, and in the product number they report. On a Hub they would look and work the same, so one of each layout is enough.

## All models

"Dock" says whether Elgato lists the model as working with its Network Dock.

| Model | Keys | Extras | Product ID | Key picture | Dock |
|---|---|---|---|---|---|
| Mini (2019, 2022, Discord), Module 6 | 6 (3 × 2) | | 0063, 0090, 00B3, 00B8 | 80 px, BMP | Yes |
| Neo | 8 (4 × 2) | Info bar 248 × 58 px, 2 touch points | 009A | 96 px | Yes |
| + | 8 (4 × 2) | Touch strip 800 × 100 px, 4 dials | 0084 | 120 px | Yes |
| Stream Deck, first version of 2017 | 15 (5 × 3) | | 0060 | Protocol not documented | No |
| Stream Deck 2019, MK.2, Scissor Keys, Module 15 | 15 (5 × 3) | | 006D, 0080, 00A5, 00B9 | 72 px | Yes |
| XL, XL 2022, Module 32 | 32 (8 × 4) | | 006C, 008F, 00BA | 96 px | Yes |
| + XL | 36 (9 × 4) | Touch strip 1200 × 100 px, 6 dials | 00C6 | 112 px | Yes |
| Studio | 32 (16 × 2) | 2 dials with light rings, fits a 19-inch rack | 00AA | Not documented | No |
| Pedal | 3 pedals | No display | 0086 | None | "Support pending" |
| Mobile | Up to 64 | App for phones and tablets | | | No |
| Virtual Stream Deck | 1 to 64 | On the PC's own screen | | | No |
| Corsair Galleon 100 SD | 12 (3 × 4) | Keyboard with a display and 2 dials | | | No |
| Corsair G-Keys, Voyager, SCUF controllers | 6 to 10 | Keys without a display | | | No |

Elgato's pages disagree about the Pedal: the dock's own page lists it as "DHCP only" in one place and "support pending" in another.

The app also contains the names "Stream Deck + MK2", "+ Lever", "Stream Deck X", "Stream Deck Console" and "Galleon PRO 80 SD". No public information about them was found, so they are left out.

## How they fit on the Hub

The Nest Hub (2nd gen) has a 7-inch screen with 1024 × 600 px. Calculated with HubMods' layout:

| Layout | Key on the screen | Picture enlarged | Remark |
|---|---|---|---|
| 8 × 4 | 17 mm | 1.2 × | Sharp |
| + | 22 mm, dials 17 mm | 1.2 × | Sharp |
| Neo | 30 mm | 2.1 × | Large and easy to hit, a little soft |
| 5 × 3 | 28 mm | 2.6 × | Softer |
| + XL | 15 mm, dials 13 mm | 0.9 × | Sharpest, but everything is small |
| Mini | 42 mm | 3.5 × | Blurry. Custom 3 × 2 has the same size with 2.9 × |

The + XL would suit a larger screen better, such as the Nest Hub Max. HubMods' page adapts to the screen size, but it was never tried on one.

## Build first: Neo

**What it adds:** large keys, a bar that shows the time or the page, and two touch points that turn pages, so no key is lost to that.

**What is known** (from Elgato's documentation):

- Product 0x009A, screen 480 × 320 px, 8 keys of 96 px, pictures turned by 180°.
- The touch points count as keys 8 and 9, so the key report has 10 entries.
- The info bar gets its picture with command `0x0B` (whole) or `0x0C` (part), like the touch strip of the +, but turned by 180°. HubMods already understands both commands.
- Touch points have pictures of 96 × 16 px.

**What has to be found out by trying:**

- Which firmware version the app accepts. The + was refused until it reported 2.00.
- How the app colours the touch points: with a picture, or with the "fill key with colour" command.

**Effort:** small to medium. The new parts are the info bar and the touch points on the page.

## Build second: + XL

**What it adds:** 36 keys and 6 dials, more than any other model.

**What is known:** it works like the +, with a 9 × 4 grid, 6 dials, a 1200 × 100 px strip and a 1280 × 800 px screen. Pictures are turned by 90° to the left, so width and height are swapped.

**What has to be found out by trying:** the firmware version, and whether 13 mm dials can be turned well with a finger. If not, turning could react to moving a finger sideways, or a held dial could grow while it is used.

**Effort:** small, because the dials and the strip exist. Most of the work is trying it on the Hub.

## After that

**App keys for every layout.** They only exist for 8 × 4 so far. The dials suit zoom and brush size in Photoshop, or moving through the timeline in Premiere. For most people this is probably worth more than another layout.

## Not worth building

- **Mini:** older protocol with different commands and BMP pictures, for a worse result than custom 3 × 2.
- **Other models with a layout HubMods has:** they would look the same.
- **Pedal:** no display, and the dock's support is unclear.
- **Studio, Mobile, Virtual, Corsair and SCUF devices, first version of 2017:** the dock does not support them, so the app would not accept them this way.

## Sources

- Elgato, HID documentation: [overview](https://docs.elgato.com/streamdeck/hid/), [general](https://docs.elgato.com/streamdeck/hid/general), [Neo](https://docs.elgato.com/streamdeck/hid/stream-deck-neo), [+](https://docs.elgato.com/streamdeck/hid/stream-deck-plus), [+ XL](https://docs.elgato.com/streamdeck/hid/stream-deck-plus-xl), [Mini](https://docs.elgato.com/streamdeck/hid/mini), [15 keys](https://docs.elgato.com/streamdeck/hid/stream-deck-classic), [XL](https://docs.elgato.com/streamdeck/hid/stream-deck-xl)
- Elgato, [models the Network Dock supports](https://www.elgato.com/us/en/explorer/products/stream-deck/stream-deck-network-dock-overview/)
- Elgato, [comparison of all devices](https://www.elgato.com/us/en/explorer/products/stream-deck/stream-deck-device-comparison/), updated 10 April 2026
- Elgato, [device types for plugin developers](https://github.com/elgatosf/schemas/blob/main/src/streamdeck/plugins/device-type.ts)
- Elgato, [specifications of the Studio](https://help.elgato.com/hc/en-us/articles/29982976486669-Elgato-Stream-Deck-Studio-Technical-Specifications)
- python-elgato-streamdeck, [product IDs](https://github.com/abcminiuser/python-elgato-streamdeck/blob/master/src/StreamDeck/ProductIDs.py), for the Studio and the Pedal
- The device names inside StreamDeck.exe 8.0.0.24582, and the sizes of HubMods' own page
