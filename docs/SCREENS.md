# Which screens can show the deck

As of version 0.1.9, 2026-12-22. Of the smart displays, only the Nest Hub (2nd gen) was tested on the real device, because it is the only one at hand. Everything else is based on research and on trying the page at the device's screen size in a desktop browser. **Say so on the website until somebody confirms a device.**

There are two ways to show the deck:

1. **Google Cast.** HubMods opens the page on the display, keeps it there and brings it back. The user only chooses the display.
2. **The browser of the screen.** The user opens the address that HubMods shows, compares a number and allows the screen once. HubMods cannot open the page by itself or bring it back.

| Device | Screen | How | State |
|---|---|---|---|
| Nest Hub (2nd gen) | 7", 1024 × 600 | Cast | **Tested** |
| Nest Hub (1st gen) | 7", 1024 × 600 | Cast | Expected. Another project casts pages to it with the same receiver |
| Nest Hub Max | 10", 1280 × 800 | Cast | Expected. Same system, larger screen |
| Lenovo Smart Display 8 | 8", 1280 × 800 | Cast | Expected. Another project casts pages to it with the same receiver |
| Lenovo Smart Display 7 and 10, JBL Link View, LG ThinQ | 7" to 10" | Cast | Unknown. Old devices that get no updates |
| Echo Show 5, 8, 10, 15, 21 | 5.5" to 21" | Browser | Expected. See the limits below |
| Echo Show 8 and 11 of 2025 (Vega OS) | 8", 11" | Browser | Uncertain. Their browser is new and reported to do less |
| Chrome on a Windows PC | any | Browser | **Tested** with 0.1.9: number, permission, keys |
| Fire tablets, iPads, Android tablets, phones | any | Browser | Expected. Turn off the automatic screen lock |
| Echo Show models without a browser, Echo Spot, Echo Hub | | | Unknown |
| TVs with Google Cast | any | Cast | Shows the deck, but has no touch screen |

## Limits on the Echo Show

- There is no Cast, and no way for a PC to open a page on it. The user says "Alexa, open Silk" and opens the address. A bookmark saves typing it again.
- The browser goes back to the home screen after about ten minutes. The page plays silence to prevent that, which starts with the first touch ("Tap to start"). People report that this works on many models, but not always.
- After a restart of the Echo Show, or when Alexa shows something else, the user has to open the page again.

## Size of the keys

Calculated for the whole screen. The browser's own bars take some of it until the page is in full screen.

| Screen | 8 × 4 | 5 × 3 | Info bar | Dials | Dials XL |
|---|---|---|---|---|---|
| Nest Hub, 7" | 17 mm | 28 mm | 31 mm | 22 mm | 15 mm |
| Nest Hub Max, 10" | 25 mm | 41 mm | 43 mm | 33 mm | 21 mm |
| Echo Show 5 | 14 mm | 19 mm | 21 mm | 15 mm | 10 mm |
| Echo Show 8 | 20 mm | 33 mm | 35 mm | 26 mm | 17 mm |
| Echo Show 15 | 41 mm | 62 mm | 70 mm | 51 mm | 33 mm |

## Safety

A deck can start programs on the PC, so a browser gets nothing but a question until it is allowed. It shows a number of four digits, and the HubMods window shows the same number with **Allow** and **Refuse**. The browser then keeps a secret in a cookie that scripts cannot read, and HubMods keeps only its fingerprint. Removing a screen in the window cuts it off at once.

## If somebody reports a problem

The log says which browser connected and how large its page is, for example `page on 192.168.0.50: browser 1280x800@1, Mozilla/5.0 …`.

## Sources

- [continuously_casting_dashboards](https://github.com/b0mbays/continuously_casting_dashboards): tested with the Lenovo Smart Display 8 and the Nest Hub (1st gen)
- [keep-silk-open](https://github.com/mehowq/keep-silk-open): why the Echo Show closes its browser, and what prevents it
- [Amazon developer forum](https://community.amazondeveloper.com/t/apl-openurl-on-echo-show-8-vega-os-opens-an-in-app-webview-instead-of-silk-localstorage-disabled-many-sites-unusable/30060): the browser of the Echo Show 8 of 2025
- [Amazon device specifications](https://developer.amazon.com/docs/device-specs/device-specifications-echo-show.html)
