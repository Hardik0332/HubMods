"""The apps HubMods has keys for: where they are installed, and what the keys do.

Each table of keys has 8 columns and 3 rows, the most useful keys first.
profiles.py arranges them for each deck and adds the keys that all apps share.

A dial is "Label | symbol | turned left | turned right | pressed". A deck with
four dials gets the first three and the volume, one with six gets them all.

A key is "Label | symbol | shortcut | colour", "-" is an empty place. Symbols
are characters of Segoe Fluent Icons, or plain text between quotes. Shortcuts
are the apps' own defaults on Windows.
"""

from __future__ import annotations

import glob
import os
import re
from dataclasses import dataclass

CHROME = """
Back | E72B | Alt+Left | blue
Forward | E72A | Alt+Right | blue
Reload | E72C | Ctrl+R | blue
New tab | E710 | Ctrl+T | green
Close tab | E711 | Ctrl+W | red
Reopen | E81C | Ctrl+Shift+T | green
Prev tab | E76B | Ctrl+Shift+Tab | purple
Next tab | E76C | Ctrl+Tab | purple

Window | E78B | Ctrl+N | green
Private | E727 | Ctrl+Shift+N | grey
Address | E774 | Ctrl+L | blue
Find | E721 | Ctrl+F | orange
Find tab | E773 | Ctrl+Shift+A | orange
Bookmark | E734 | Ctrl+D | orange
History | E823 | Ctrl+H | teal
Downloads | E896 | Ctrl+J | teal

Zoom - | E71F | Ctrl+Minus | grey
100% | "1:1" | Ctrl+0 | grey
Zoom + | E8A3 | Ctrl+Equal | grey
Full | E740 | F11 | grey
Top | E74A | Home | blue
Bottom | E74B | End | blue
Print | E749 | Ctrl+P | teal
DevTools | E943 | F12 | purple
"""

VLC = """
Play | E768 | Space | green
Stop | E71A | S | red
Previous | E892 | P | blue
Next | E893 | N | blue
Full | E740 | F | purple
Open | E8E5 | Ctrl+O | teal
Playlist | EA37 | Ctrl+L | teal
Snapshot | E722 | Shift+S | orange

-1 min | "-1m" | Ctrl+Left | blue
-10 s | "-10" | Alt+Left | blue
-3 s | "-3" | Shift+Left | blue
+3 s | "+3" | Shift+Right | blue
+10 s | "+10" | Alt+Right | blue
+1 min | "+1m" | Ctrl+Right | blue
Frame | E893 | E | purple
Time | E823 | T | grey

Subtitle | E7F0 | V | orange
Audio | E8D6 | B | orange
Sub - | "S-" | G | grey
Sub + | "S+" | H | grey
Slower | "-x" | BracketLeft | teal
Normal | "1x" | Equal | teal
Faster | "+x" | BracketRight | teal
Loop | E8EE | L | purple
"""

PREMIERE = """
Select | E8B0 | V | blue
Razor | E8C6 | C | red
Ripple | E7C2 | B | blue
Track sel | E8AB | A | blue
Slip | E8CB | Y | blue
Pen | ED63 | P | blue
Text | E8D2 | T | blue
Hand | E815 | H | blue

Mark In | "{" | I | green
Mark Out | "}" | O | green
Clear I/O | E711 | Ctrl+Shift+X | grey
Marker | E7C1 | M | green
Cut here | E8C6 | Ctrl+K | red
Trim left | "|<" | Q | orange
Trim right | ">|" | W | orange
Ripple del | E74D | Shift+Delete | red

Undo | E7A7 | Ctrl+Z | grey
Redo | E7A6 | Ctrl+Shift+Z | grey
Transition | E799 | Ctrl+D | purple
Speed | E916 | Ctrl+R | purple
Snap | E71B | S | purple
Fit | E9A6 | Backslash | teal
Save | E74E | Ctrl+S | teal
Export | E72D | Ctrl+M | green
"""

AFTER_EFFECTS = """
Select | E8B0 | V | blue
Hand | E815 | H | blue
Rotate | E7AD | W | blue
Anchor | E7C2 | Y | blue
Shape | E739 | Q | blue
Pen | ED63 | G | blue
Text | E8D2 | Ctrl+T | blue
Preview | E768 | Space | green

Position | "P" | P | orange
Scale | "S" | S | orange
Rotation | "R" | R | orange
Opacity | "T" | T | orange
Keyframes | "U" | U | orange
Easy ease | E9D2 | F9 | purple
Trim in | "[" | Alt+BracketLeft | purple
Trim out | "]" | Alt+BracketRight | purple

New comp | E710 | Ctrl+N | green
Solid | E91F | Ctrl+Y | green
Adjust | E793 | Ctrl+Alt+Y | green
Precomp | E8B7 | Ctrl+Shift+C | teal
Duplicate | E8C8 | Ctrl+D | teal
Split | E8C6 | Ctrl+Shift+D | red
Undo | E7A7 | Ctrl+Z | grey
Render | E72D | Ctrl+M | green
"""

PHOTOSHOP = """
Move | E7C2 | V | blue
Brush | E771 | B | blue
Eraser | E75C | E | blue
Crop | E7A8 | C | blue
Lasso | EF20 | L | blue
Wand | E8B0 | W | blue
Clone | E8C8 | S | blue
Text | E8D2 | T | blue

Smaller | "-" | BracketLeft | orange
Bigger | "+" | BracketRight | orange
Swap col | E8AB | X | orange
New layer | E710 | Ctrl+Shift+N | green
Duplicate | E8C8 | Ctrl+J | green
Merge | E74B | Ctrl+E | green
Group | E8B7 | Ctrl+G | green
Transform | E740 | Ctrl+T | purple

Deselect | E711 | Ctrl+D | red
Invert | E793 | Ctrl+Shift+I | red
Levels | E9D9 | Ctrl+L | purple
Hue | E790 | Ctrl+U | purple
Undo | E7A7 | Ctrl+Z | grey
Redo | E7A6 | Ctrl+Shift+Z | grey
Save | E74E | Ctrl+S | teal
Export | E72D | Ctrl+Alt+Shift+W | teal
"""

RESOLVE = """
Media | E8B7 | Shift+2 | grey
Cut | E8C6 | Shift+3 | grey
Edit | E70F | Shift+4 | grey
Fusion | E945 | Shift+5 | grey
Color | E790 | Shift+6 | grey
Fairlight | E8D6 | Shift+7 | grey
Deliver | E72D | Shift+8 | grey
Projects | E80F | Shift+1 | grey

Select | E8B0 | A | blue
Blade | E8C6 | B | red
Trim | E78A | T | blue
Mark In | "{" | I | green
Mark Out | "}" | O | green
Marker | E7C1 | M | green
Snap | E71B | N | purple
Split | "|" | Ctrl+B | red

Ripple del | E74D | Delete | red
Transition | E799 | Ctrl+T | purple
Speed | E916 | Ctrl+R | purple
Fit | E9A6 | Shift+Z | teal
Viewer | E740 | Ctrl+F | teal
Undo | E7A7 | Ctrl+Z | grey
Redo | E7A6 | Ctrl+Shift+Z | grey
Save | E74E | Ctrl+S | teal
"""

JETBRAINS = """
Run | E768 | Shift+F10 | green
Debug | EBE8 | Shift+F9 | green
Stop | E71A | Ctrl+F2 | red
Build | E90F | Ctrl+F9 | green
Sync | E895 | Ctrl+Shift+O | green
Commit | E8FB | Ctrl+K | teal
Push | E898 | Ctrl+Shift+K | teal
Pull | E896 | Ctrl+T | teal

Actions | E721 | Ctrl+Shift+A | orange
Go to file | E8E5 | Ctrl+Shift+N | orange
Find all | E773 | Ctrl+Shift+F | orange
Recent | E823 | Ctrl+E | orange
Declared | E8A7 | Ctrl+B | blue
Usages | E8FD | Alt+F7 | blue
Quick fix | EA80 | Alt+Return | purple
Generate | E710 | Alt+Insert | purple

Format | E8E4 | Ctrl+Alt+L | purple
Rename | E8AC | Shift+F6 | purple
Comment | "//" | Ctrl+Slash | grey
Breakpt | E7C8 | Ctrl+F8 | red
Step over | E7A6 | F8 | blue
Step into | E74B | F7 | blue
Resume | E893 | F9 | green
Terminal | E756 | Alt+F12 | grey
"""

VS_CODE = """
Commands | E721 | Ctrl+Shift+P | orange
Go to file | E8E5 | Ctrl+P | orange
Find all | E773 | Ctrl+Shift+F | orange
Files | E8B7 | Ctrl+Shift+E | blue
Source | E8AB | Ctrl+Shift+G | teal
Extensions | E74C | Ctrl+Shift+X | teal
Problems | E7BA | Ctrl+Shift+M | red
Terminal | E756 | Ctrl+QuoteLeft | grey

Debug | EBE8 | F5 | green
Run | E768 | Ctrl+F5 | green
Stop | E71A | Shift+F5 | red
Breakpt | E7C8 | F9 | red
Step over | E7A6 | F10 | blue
Step into | E74B | F11 | blue
Back | E72B | Alt+Left | blue
Forward | E72A | Alt+Right | blue

Format | E8E4 | Alt+Shift+F | purple
Rename | E8AC | F2 | purple
Quick fix | EA80 | Ctrl+Period | purple
Declared | E8A7 | F12 | blue
Usages | E8FD | Shift+F12 | blue
Comment | "//" | Ctrl+Slash | grey
Split | E784 | Ctrl+Backslash | grey
Save | E74E | Ctrl+S | teal
"""

VISUAL_STUDIO = """
Debug | EBE8 | F5 | green
Run | E768 | Ctrl+F5 | green
Stop | E71A | Shift+F5 | red
Restart | E72C | Ctrl+Shift+F5 | green
Build | E90F | Ctrl+Shift+B | green
Breakpt | E7C8 | F9 | red
Step over | E7A6 | F10 | blue
Step into | E74B | F11 | blue

Go to | E721 | Ctrl+T | orange
Find all | E773 | Ctrl+Shift+F | orange
Replace | E8AB | Ctrl+Shift+H | orange
Features | E713 | Ctrl+Q | orange
Declared | E8A7 | F12 | blue
Usages | E8FD | Shift+F12 | blue
Peek | E890 | Alt+F12 | blue
Quick fix | EA80 | Ctrl+Period | purple

Step out | E74A | Shift+F11 | blue
Back | E72B | Ctrl+Minus | blue
Forward | E72A | Ctrl+Shift+Minus | blue
Solution | E8B7 | Ctrl+Alt+L | teal
Output | EA37 | Ctrl+Alt+O | teal
Properties | E90F | F4 | teal
Terminal | E756 | Ctrl+QuoteLeft | grey
Save all | E74E | Ctrl+Shift+S | teal
"""

# Explorer is also in front whenever the desktop is. So its profile is a copy of
# the default one, with these keys in the places that are empty there.
EXPLORER = """
New folder | E8F4 | Ctrl+Shift+N | orange
Rename | E8AC | F2 | orange
Copy path | E71B | Ctrl+Shift+C | orange
Search | E721 | Ctrl+F | orange
Back | E72B | Alt+Left | blue
Forward | E72A | Alt+Right | blue
Up | E74A | Alt+Up | blue
New tab | E710 | Ctrl+T | green
Close tab | E711 | Ctrl+W | red
Properties | E946 | Alt+Return | grey
"""


BROWSER_DIALS = """
Tabs | E8A9 | Ctrl+Shift+Tab | Ctrl+Tab | Ctrl+T
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+0
Scroll | E8CB | Up | Down | Home
History | E823 | Alt+Left | Alt+Right | Ctrl+R
Find | E721 | Ctrl+Shift+G | Ctrl+G | Ctrl+F
"""

VLC_DIALS = """
10 s | E916 | Alt+Left | Alt+Right | Space
3 s | E823 | Shift+Left | Shift+Right | E
Speed | E9D2 | BracketLeft | BracketRight | Equal
Track | E893 | P | N | F
Subtitles | E7F0 | G | H | V
"""

PREMIERE_DIALS = """
Frame | E8B2 | Left | Right | Space
Zoom | E8A3 | Minus | Equal | Backslash
Cuts | E8C6 | Up | Down | Ctrl+K
5 frames | E916 | Shift+Left | Shift+Right | M
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"""

AFTER_EFFECTS_DIALS = """
Frame | E8B2 | PageUp | PageDown | Space
Zoom | E8A3 | Comma | Period | Shift+Slash
Keyframe | E9D2 | J | K | F9
10 frames | E916 | Shift+PageUp | Shift+PageDown | B
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"""

PHOTOSHOP_DIALS = """
Brush | E771 | BracketLeft | BracketRight | B
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+0
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
Hardness | E793 | Shift+BracketLeft | Shift+BracketRight | X
Layer | E8B7 | Alt+BracketLeft | Alt+BracketRight | Ctrl+J
"""

RESOLVE_DIALS = """
Frame | E8B2 | Left | Right | Space
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Shift+Z
Cuts | E8C6 | Up | Down | Ctrl+B
1 second | E916 | Shift+Left | Shift+Right | M
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"""

JETBRAINS_DIALS = """
Tabs | E8A9 | Alt+Left | Alt+Right | Ctrl+F4
Went to | E823 | Ctrl+Alt+Left | Ctrl+Alt+Right | Ctrl+B
Problems | E7BA | Shift+F2 | F2 | Alt+Return
Scroll | E8CB | Ctrl+Up | Ctrl+Down | Ctrl+E
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"""

VS_CODE_DIALS = """
Tabs | E8A9 | Ctrl+PageUp | Ctrl+PageDown | Ctrl+W
Went to | E823 | Alt+Left | Alt+Right | F12
Problems | E7BA | Shift+F8 | F8 | Ctrl+Period
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+Numpad0
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
"""

VISUAL_STUDIO_DIALS = """
Tabs | E8A9 | Ctrl+Alt+PageUp | Ctrl+Alt+PageDown | Ctrl+F4
Went to | E823 | Ctrl+Minus | Ctrl+Shift+Minus | F12
Results | E7BA | Shift+F8 | F8 | Ctrl+Period
Zoom | E8A3 | Ctrl+Shift+Comma | Ctrl+Shift+Period | Ctrl+Shift+F
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
"""

EXPLORER_DIALS = """
Select | E8CB | Up | Down | Return
Went to | E823 | Alt+Left | Alt+Right | Alt+Up
Page | E8A5 | PageUp | PageDown | Home
Tabs | E8A9 | Ctrl+Shift+Tab | Ctrl+Tab | Ctrl+T
Undo | E7A7 | Ctrl+Z | Ctrl+Y | F5
"""


@dataclass(frozen=True)
class App:
    name: str  # also the name of its profile
    table: str
    dials: str
    places: tuple[str, ...]  # where the program can be; * stands for a version

    def program(self) -> str:
        """The installed program, the newest version if there are several, or ""."""
        found = [path for place in self.places for path in glob.glob(os.path.expandvars(place))]
        # Stream Deck compares paths letter by letter, so use the exact spelling.
        return os.path.realpath(max(found, key=_version)) if found else ""


def _version(path: str) -> list[int]:
    return [int(number) for number in re.findall(r"\d+", path)]


APPS = (
    App("Chrome", CHROME, BROWSER_DIALS, (
        r"%ProgramFiles%\Google\Chrome\Application\chrome.exe",
        r"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe",
        r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe",
    )),
    App("Edge", CHROME, BROWSER_DIALS, (
        r"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe",
        r"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe",
    )),
    App("Brave", CHROME, BROWSER_DIALS, (
        r"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe",
        r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe",
    )),
    App("File Explorer", EXPLORER, EXPLORER_DIALS, (r"%SystemRoot%\explorer.exe",)),
    App("VLC", VLC, VLC_DIALS, (
        r"%ProgramFiles%\VideoLAN\VLC\vlc.exe", r"%ProgramFiles(x86)%\VideoLAN\VLC\vlc.exe",
    )),
    App("Photoshop", PHOTOSHOP, PHOTOSHOP_DIALS, (r"%ProgramFiles%\Adobe\Adobe Photoshop *\Photoshop.exe",)),
    App("Premiere Pro", PREMIERE, PREMIERE_DIALS, (
        r"%ProgramFiles%\Adobe\Adobe Premiere Pro *\Adobe Premiere Pro.exe",
    )),
    App("After Effects", AFTER_EFFECTS, AFTER_EFFECTS_DIALS, (
        r"%ProgramFiles%\Adobe\Adobe After Effects *\Support Files\AfterFX.exe",
    )),
    App("DaVinci Resolve", RESOLVE, RESOLVE_DIALS, (
        r"%ProgramFiles%\Blackmagic Design\DaVinci Resolve\Resolve.exe",
    )),
    App("VS Code", VS_CODE, VS_CODE_DIALS, (
        r"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe", r"%ProgramFiles%\Microsoft VS Code\Code.exe",
    )),
    App("Visual Studio", VISUAL_STUDIO, VISUAL_STUDIO_DIALS, (
        r"%ProgramFiles%\Microsoft Visual Studio\*\*\Common7\IDE\devenv.exe",
        r"%ProgramFiles(x86)%\Microsoft Visual Studio\*\*\Common7\IDE\devenv.exe",
    )),
    App("Android Studio", JETBRAINS, JETBRAINS_DIALS, (
        r"%ProgramFiles%\Android\Android Studio*\bin\studio64.exe",
        r"%LOCALAPPDATA%\Programs\Android Studio*\bin\studio64.exe",
    )),
    App("IntelliJ IDEA", JETBRAINS, JETBRAINS_DIALS, (
        r"%ProgramFiles%\JetBrains\IntelliJ IDEA*\bin\idea64.exe",
        r"%LOCALAPPDATA%\Programs\IntelliJ IDEA*\bin\idea64.exe",
    )),
)  # fmt: skip
