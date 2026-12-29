# Third-party notices

HubMods contains code adapted from, or protocol details learned from, these projects. All are under the MIT License, whose text follows the list.

- **hub-spotify-dashboard**, https://github.com/drumslave-git/hub-spotify-dashboard, Copyright (c) 2026 George Tislenko. `web/receiver.js` is adapted from its Cast receiver.
- **Haukcode.StreamDeck**, https://github.com/HakanL/Haukcode.StreamDeck, Copyright (c) 2026 Hakan Lindestaf. Its recording of a real Network Dock is the source of the replies in `rust/src/dock.rs` and the announcement in `rust/relay/src/mdns.rs`.
- **deck-emulator**, https://github.com/netdude78/deck-emulator, Copyright (c) 2026 David Stoll. Values for the Stream Deck XL.
- **DeckBridge**, https://github.com/lukasMega/DeckBridge, Copyright (c) 2026 Lukas. Protocol details and the idea of a relay in WSL.
- **Virtual Display Driver**, https://github.com/VirtualDrivers/Virtual-Display-Driver, Copyright (c) 2024 Virtual Display. The files in `driver` are its version 26.12.3, unchanged. They are installed only when the user adds the extra monitor.

Permission is hereby granted, free of charge, to any person obtaining a copy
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

The message formats of the Stream Deck + were checked against python-elgato-streamdeck (https://github.com/abcminiuser/python-elgato-streamdeck, by Dean Camera). HubMods contains no code from it.

The panel is drawn by PhoneBox (https://github.com/ersinkoc/phonebox, by Ersin KOÇ), and the DashHub tab shows DashHub (https://github.com/alexistb2904/DashHub, by Alexis Thierry-Bellefond), both under the MIT License. They are programs of their own. HubMods contains no code from them.

That playing silence keeps the browser of an Echo Show open was found by keep-silk-open (https://github.com/mehowq/keep-silk-open). HubMods contains no code from it.
