//! The apps HubMods has keys for: where they are installed, and what the keys do.
//!
//! Each table of keys has 8 columns and 3 rows, the most useful keys first. profiles.rs
//! arranges them for each deck and adds the keys that all apps share.
//!
//! A dial is "Label | symbol | turned left | turned right | pressed". A deck with four dials
//! gets the first three and the volume, one with six gets them all.
//!
//! A key is "Label | symbol | shortcut | colour". Symbols are characters of Segoe Fluent
//! Icons, or plain text between quotes. Shortcuts are the apps' own defaults on Windows.

use std::path::{Path, PathBuf};

pub struct App {
    /// Also the name of its profile.
    pub name: &'static str,
    pub table: &'static str,
    pub dials: &'static str,
    /// Where the program can be. * stands for a version.
    pub places: &'static [&'static str],
}

impl App {
    /// The installed program, the newest version if there are several.
    pub fn program(&self) -> Option<PathBuf> {
        newest(self.places.iter().flat_map(|place| find(&expand(place))))
    }

    /// Whether this is Explorer, which is in front whenever the desktop is.
    pub fn is_explorer(&self) -> bool {
        self.table == EXPLORER
    }
}

pub fn newest(found: impl Iterator<Item = PathBuf>) -> Option<PathBuf> {
    let best =
        found.map(|path| (version(&path), path)).reduce(|best, next| if next.0 > best.0 { next } else { best })?;
    // Stream Deck compares paths letter by letter, so use the exact spelling.
    let exact = best.1.canonicalize().ok()?;
    Some(exact.to_str().and_then(|text| text.strip_prefix(r"\\?\")).map_or(exact.clone(), PathBuf::from))
}

/// All numbers in a path, to compare two versions.
fn version(path: &Path) -> Vec<u64> {
    let text = path.to_string_lossy();
    text.split(|each: char| !each.is_ascii_digit()).filter_map(|digits| digits.parse().ok()).collect()
}

/// Puts in what stands between percent signs. Without such a variable the place cannot exist.
fn expand(place: &str) -> String {
    let parts = place.split('%').enumerate();
    parts.map(|(at, part)| if at % 2 == 0 { part.into() } else { std::env::var(part).unwrap_or_default() }).collect()
}

/// The files that fit. A * stands for any part of one name.
pub fn find(place: &str) -> Vec<PathBuf> {
    let mut found = vec![PathBuf::new()];
    for name in place.split(['\\', '/']) {
        found = if name.contains('*') {
            let inside = found.iter().filter_map(|folder| folder.read_dir().ok()).flatten().flatten();
            let mut all: Vec<_> =
                inside.filter(|each| fits(&each.file_name().to_string_lossy(), name)).map(|each| each.path()).collect();
            all.sort();
            all
        } else if name.ends_with(':') {
            vec![PathBuf::from(format!("{name}\\"))]
        } else {
            found.into_iter().map(|folder| folder.join(name)).collect()
        };
    }
    found.retain(|path| path.is_file());
    found
}

fn fits(name: &str, pattern: &str) -> bool {
    let (name, pattern) = (name.to_lowercase(), pattern.to_lowercase());
    let mut parts = pattern.split('*');
    let Some(mut rest) = parts.next().and_then(|start| name.strip_prefix(start)) else { return false };
    let parts: Vec<&str> = parts.collect();
    let Some((end, middle)) = parts.split_last() else { return rest.is_empty() };
    for part in middle {
        let Some(at) = rest.find(part) else { return false };
        rest = &rest[at + part.len()..];
    }
    rest.ends_with(end)
}

pub const CHROME: &str = r#"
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
"#;

pub const VLC: &str = r#"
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
"#;

pub const PREMIERE: &str = r#"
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
"#;

pub const AFTER_EFFECTS: &str = r#"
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
"#;

pub const PHOTOSHOP: &str = r#"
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
"#;

pub const RESOLVE: &str = r#"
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
"#;

pub const JETBRAINS: &str = r#"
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
"#;

pub const VS_CODE: &str = r#"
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
"#;

pub const VISUAL_STUDIO: &str = r#"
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
"#;

pub const FIREFOX: &str = r#"
Back | E72B | Alt+Left | blue
Forward | E72A | Alt+Right | blue
Reload | E72C | Ctrl+R | blue
New tab | E710 | Ctrl+T | green
Close tab | E711 | Ctrl+W | red
Reopen | E81C | Ctrl+Shift+T | green
Prev tab | E76B | Ctrl+PageUp | purple
Next tab | E76C | Ctrl+PageDown | purple

Window | E78B | Ctrl+N | green
Private | E727 | Ctrl+Shift+P | grey
Address | E774 | Ctrl+L | blue
Find | E721 | Ctrl+F | orange
Reader | E736 | F9 | orange
Bookmark | E734 | Ctrl+D | orange
History | E823 | Ctrl+H | teal
Downloads | E896 | Ctrl+J | teal

Zoom - | E71F | Ctrl+Minus | grey
100% | "1:1" | Ctrl+0 | grey
Zoom + | E8A3 | Ctrl+Equal | grey
Full | E740 | F11 | grey
Mute tab | E74F | Ctrl+M | red
Snapshot | E722 | Ctrl+Shift+S | teal
Print | E749 | Ctrl+P | teal
DevTools | E943 | F12 | purple
"#;

/// Copying a look has other shortcuts here than in PowerPoint. In versions before Microsoft 365
/// they were the same.
pub const WORD: &str = r#"
Bold | E8DD | Ctrl+B | blue
Italic | E8DB | Ctrl+I | blue
Underline | E8DC | Ctrl+U | blue
Heading 1 | "H1" | Ctrl+Alt+1 | orange
Heading 2 | "H2" | Ctrl+Alt+2 | orange
Normal | "Aa" | Ctrl+Shift+N | orange
Bullets | E8FD | Ctrl+Shift+L | purple
Comment | E90A | Ctrl+Alt+M | green

Left | E8E4 | Ctrl+L | grey
Center | E8E3 | Ctrl+E | grey
Right | E8E2 | Ctrl+R | grey
Indent | E72A | Ctrl+M | grey
Smaller | E8E7 | Ctrl+Shift+Comma | blue
Bigger | E8E8 | Ctrl+Shift+Period | blue
Copy look | E771 | Ctrl+Alt+C | purple
Paste look | E77F | Ctrl+Alt+V | purple

Track | E70F | Ctrl+Shift+E | green
Link | E71B | Ctrl+K | teal
Page break | E7C3 | Ctrl+Return | teal
Find | E721 | Ctrl+F | orange
Replace | "a>b" | Ctrl+H | orange
Spelling | "abc" | F7 | green
Undo | E7A7 | Ctrl+Z | grey
Save | E74E | Ctrl+S | teal
"#;

pub const EXCEL: &str = r#"
Sum | "Σ" | Alt+Equal | green
Edit | E70F | F2 | blue
Fill down | E74B | Ctrl+D | blue
Fill right | E72A | Ctrl+R | blue
Insert | E710 | Ctrl+Shift+Equal | green
Delete | E738 | Ctrl+Minus | red
Filter | E71C | Ctrl+Shift+L | orange
Table | E80A | Ctrl+T | orange

Number | "0.0" | Ctrl+Shift+1 | purple
Currency | "$" | Ctrl+Shift+4 | purple
Percent | "%" | Ctrl+Shift+5 | purple
Date | E787 | Ctrl+Shift+3 | purple
Format | E713 | Ctrl+1 | purple
Bold | E8DD | Ctrl+B | blue
Border | E739 | Ctrl+Shift+7 | grey
Chart | E9D2 | Alt+F1 | green

Today | E8BF | Ctrl+Semicolon | teal
Formulas | "fx" | Ctrl+QuoteLeft | teal
Paste as | E77F | Ctrl+Alt+V | teal
New sheet | E7C3 | Shift+F11 | green
Find | E721 | Ctrl+F | orange
Recalc | E72C | F9 | grey
Undo | E7A7 | Ctrl+Z | grey
Save | E74E | Ctrl+S | teal
"#;

/// The first row is for showing the slides, the others for making them.
pub const POWERPOINT: &str = r#"
Start | E768 | F5 | green
From here | E893 | Shift+F5 | green
Back | E72B | PageUp | blue
Next | E72A | PageDown | blue
Laser | E754 | Ctrl+L | red
Pen | ED63 | Ctrl+P | orange
Black | E708 | Period | grey
End | E711 | Escape | red

New slide | E710 | Ctrl+M | green
Duplicate | E8C8 | Ctrl+D | green
Group | E8B7 | Ctrl+G | purple
Ungroup | E8E5 | Ctrl+Shift+G | purple
Forward | E74A | Ctrl+Shift+BracketRight | purple
Backward | E74B | Ctrl+Shift+BracketLeft | purple
Copy look | E771 | Ctrl+Shift+C | purple
Paste look | E77F | Ctrl+Shift+V | purple

Bold | E8DD | Ctrl+B | blue
Smaller | E8E7 | Ctrl+Shift+Comma | blue
Bigger | E8E8 | Ctrl+Shift+Period | blue
Center | E8E3 | Ctrl+E | blue
Comment | E90A | Ctrl+Alt+M | teal
Guides | ED5E | Alt+F9 | grey
Undo | E7A7 | Ctrl+Z | grey
Save | E74E | Ctrl+S | teal
"#;

/// The Outlook of Microsoft Office. The new one from the store is another program.
pub const OUTLOOK: &str = r#"
New mail | E710 | Ctrl+Shift+M | green
Reply | E8CA | Ctrl+R | blue
Reply all | E8C2 | Ctrl+Shift+R | blue
Forward | E89C | Ctrl+F | blue
Send | E724 | Ctrl+Return | green
Delete | E74D | Delete | red
Move | E8DE | Ctrl+Shift+V | orange
Flag | E7C1 | Insert | orange

Read | E8C3 | Ctrl+Q | teal
Unread | E91F | Ctrl+U | teal
Search | E721 | Ctrl+E | orange
Inbox | E8B7 | Ctrl+Shift+I | blue
Mail | E715 | Ctrl+1 | purple
Calendar | E787 | Ctrl+2 | purple
Check mail | E72C | F9 | grey
Print | E749 | Ctrl+P | grey

Event | E8D1 | Ctrl+Shift+A | green
Meeting | E716 | Ctrl+Shift+Q | green
Contact | E8FA | Ctrl+Shift+C | green
Task | E73E | Ctrl+Shift+K | green
Day | E8BF | Ctrl+Alt+1 | purple
Work week | E8C0 | Ctrl+Alt+2 | purple
Month | E787 | Ctrl+Alt+4 | purple
Undo | E7A7 | Ctrl+Z | grey
"#;

pub const FIGMA: &str = r#"
Move | E8B0 | V | blue
Frame | "[ ]" | F | blue
Rectangle | E739 | R | blue
Ellipse | EA3A | O | blue
Pen | ED63 | P | blue
Text | E8D2 | T | blue
Comment | E90A | C | orange
Hand | E815 | H | blue

Component | EA86 | Ctrl+Alt+K | purple
Layout | E80A | Shift+A | purple
Group | E8B7 | Ctrl+G | green
Ungroup | E8E5 | Ctrl+Shift+G | green
Duplicate | E8C8 | Ctrl+D | green
Front | E74A | BracketRight | teal
Back | E74B | BracketLeft | teal
Flip | E8AB | Shift+H | teal

Copy look | E771 | Ctrl+Alt+C | purple
Paste look | E77F | Ctrl+Alt+V | purple
Pick color | EF3C | I | orange
Export | E72D | Ctrl+Shift+E | green
Actions | E721 | Ctrl+K | orange
Fit | E9A6 | Shift+1 | grey
Hide UI | E890 | Ctrl+Backslash | grey
Undo | E7A7 | Ctrl+Z | grey
"#;

/// From the shortcuts in the program's own resources, 2026.
pub const CINEMA_4D: &str = r#"
Move | E7C2 | E | blue
Scale | E740 | T | blue
Rotate | E7AD | R | blue
Select | E8B0 | Space | blue
Axis | "XYZ" | L | orange
Editable | E70F | C | orange
Extrude | E898 | D | purple
Inset | E73F | I | purple

Play | E768 | F8 | green
Record | E7C8 | F9 | red
Autokey | "A" | Ctrl+F9 | red
Start | E892 | Shift+F | blue
End | E893 | Shift+G | blue
Prev key | E76B | Ctrl+F | purple
Next key | E76C | Ctrl+G | purple
All views | E80A | F5 | grey

Frame sel | E8A3 | S | teal
Fit object | E7B8 | O | teal
Fit all | E9A6 | H | teal
Render | E722 | Ctrl+R | green
To viewer | E72D | Shift+R | green
Settings | E713 | Ctrl+B | grey
Undo | E7A7 | Ctrl+Z | grey
Save | E74E | Ctrl+S | teal
"#;

pub const ZOOM: &str = r#"
Mute | E720 | Alt+A | red
Video | E714 | Alt+V | red
Share | E7F4 | Alt+S | green
Hand | E815 | Alt+Y | orange
Chat | E8BD | Alt+H | blue
People | E716 | Alt+U | blue
Speaker | E77B | Alt+F1 | purple
Gallery | E80A | Alt+F2 | purple

Clap | "clap" | Alt+Shift+4 | orange
Like | E8E1 | Alt+Shift+5 | orange
Heart | EB52 | Alt+Shift+6 | orange
Laugh | E76E | Alt+Shift+7 | orange
Party | "tada" | Alt+Shift+9 | orange
Reactions | E899 | Ctrl+Shift+Y | orange
Invite | E8FA | Alt+I | blue
Copy link | E71B | Alt+Shift+I | blue

Record | E7C8 | Alt+R | red
Cloud rec | E753 | Alt+C | red
Pause rec | E769 | Alt+P | grey
Hold share | E71A | Alt+T | grey
Camera | E89E | Alt+N | grey
Mute all | E74F | Alt+M | grey
Full | E740 | Alt+F | grey
Leave | E711 | Alt+Q | red
"#;

/// Explorer is also in front whenever the desktop is. So its profile is a copy of the default
/// one, with these keys in the places that are empty there.
pub const EXPLORER: &str = r#"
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
"#;

pub const BROWSER_DIALS: &str = r#"
Tabs | E8A9 | Ctrl+Shift+Tab | Ctrl+Tab | Ctrl+T
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+0
Scroll | E8CB | Up | Down | Home
History | E823 | Alt+Left | Alt+Right | Ctrl+R
Find | E721 | Ctrl+Shift+G | Ctrl+G | Ctrl+F
"#;

pub const VLC_DIALS: &str = r#"
10 s | E916 | Alt+Left | Alt+Right | Space
3 s | E823 | Shift+Left | Shift+Right | E
Speed | E9D2 | BracketLeft | BracketRight | Equal
Track | E893 | P | N | F
Subtitles | E7F0 | G | H | V
"#;

pub const PREMIERE_DIALS: &str = r#"
Frame | E8B2 | Left | Right | Space
Zoom | E8A3 | Minus | Equal | Backslash
Cuts | E8C6 | Up | Down | Ctrl+K
5 frames | E916 | Shift+Left | Shift+Right | M
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"#;

pub const AFTER_EFFECTS_DIALS: &str = r#"
Frame | E8B2 | PageUp | PageDown | Space
Zoom | E8A3 | Comma | Period | Shift+Slash
Keyframe | E9D2 | J | K | F9
10 frames | E916 | Shift+PageUp | Shift+PageDown | B
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"#;

pub const PHOTOSHOP_DIALS: &str = r#"
Brush | E771 | BracketLeft | BracketRight | B
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+0
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
Hardness | E793 | Shift+BracketLeft | Shift+BracketRight | X
Layer | E8B7 | Alt+BracketLeft | Alt+BracketRight | Ctrl+J
"#;

pub const RESOLVE_DIALS: &str = r#"
Frame | E8B2 | Left | Right | Space
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Shift+Z
Cuts | E8C6 | Up | Down | Ctrl+B
1 second | E916 | Shift+Left | Shift+Right | M
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"#;

pub const JETBRAINS_DIALS: &str = r#"
Tabs | E8A9 | Alt+Left | Alt+Right | Ctrl+F4
Went to | E823 | Ctrl+Alt+Left | Ctrl+Alt+Right | Ctrl+B
Problems | E7BA | Shift+F2 | F2 | Alt+Return
Scroll | E8CB | Ctrl+Up | Ctrl+Down | Ctrl+E
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+S
"#;

pub const VS_CODE_DIALS: &str = r#"
Tabs | E8A9 | Ctrl+PageUp | Ctrl+PageDown | Ctrl+W
Went to | E823 | Alt+Left | Alt+Right | F12
Problems | E7BA | Shift+F8 | F8 | Ctrl+Period
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Ctrl+Numpad0
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
"#;

pub const VISUAL_STUDIO_DIALS: &str = r#"
Tabs | E8A9 | Ctrl+Alt+PageUp | Ctrl+Alt+PageDown | Ctrl+F4
Went to | E823 | Ctrl+Minus | Ctrl+Shift+Minus | F12
Results | E7BA | Shift+F8 | F8 | Ctrl+Period
Zoom | E8A3 | Ctrl+Shift+Comma | Ctrl+Shift+Period | Ctrl+Shift+F
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
"#;

pub const EXPLORER_DIALS: &str = r#"
Select | E8CB | Up | Down | Return
Went to | E823 | Alt+Left | Alt+Right | Alt+Up
Page | E8A5 | PageUp | PageDown | Home
Tabs | E8A9 | Ctrl+Shift+Tab | Ctrl+Tab | Ctrl+T
Undo | E7A7 | Ctrl+Z | Ctrl+Y | F5
"#;

pub const WORD_DIALS: &str = r#"
Page | E7C3 | PageUp | PageDown | Ctrl+Home
Size | E8D2 | Ctrl+BracketLeft | Ctrl+BracketRight | Ctrl+Space
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
Words | E8AB | Ctrl+Left | Ctrl+Right | Ctrl+F
Paragraph | E8CB | Alt+Shift+Up | Alt+Shift+Down | Ctrl+M
"#;

pub const EXCEL_DIALS: &str = r#"
Sheet | E7C3 | Ctrl+PageUp | Ctrl+PageDown | Shift+F11
Row | E8CB | Up | Down | F2
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
Column | E8AB | Left | Right | Ctrl+Space
Screen | E8A5 | PageUp | PageDown | Ctrl+Home
"#;

pub const POWERPOINT_DIALS: &str = r#"
Slide | E7C3 | PageUp | PageDown | F5
Size | E8D2 | Ctrl+Shift+Comma | Ctrl+Shift+Period | Ctrl+B
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
Layer | E81E | Ctrl+Shift+BracketLeft | Ctrl+Shift+BracketRight | Ctrl+G
Order | E8CB | Ctrl+Up | Ctrl+Down | Ctrl+D
"#;

pub const OUTLOOK_DIALS: &str = r#"
Mails | E8CB | Up | Down | Return
Read | E736 | Shift+Space | Space | Ctrl+Q
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Delete
Opened | E715 | Ctrl+Comma | Ctrl+Period | Ctrl+R
Day | E787 | Left | Right | Ctrl+2
"#;

pub const FIGMA_DIALS: &str = r#"
Zoom | E8A3 | Ctrl+Minus | Ctrl+Equal | Shift+1
Layer | E81E | Ctrl+BracketLeft | Ctrl+BracketRight | Ctrl+G
Undo | E7A7 | Ctrl+Z | Ctrl+Shift+Z | Ctrl+D
Across | E8AB | Shift+Left | Shift+Right | Shift+2
Down | E8CB | Shift+Up | Shift+Down | Shift+A
"#;

pub const CINEMA_4D_DIALS: &str = r#"
Frame | E8B2 | F | G | F8
Key | E9D2 | Ctrl+F | Ctrl+G | F9
Undo | E7A7 | Ctrl+Z | Ctrl+Y | Ctrl+S
View | E823 | Ctrl+Shift+Z | Ctrl+Shift+Y | H
Ends | E916 | Shift+F | Shift+G | F5
"#;

pub const ZOOM_DIALS: &str = r#"
Gallery | E80A | PageUp | PageDown | Alt+A
Tabs | E8A9 | Ctrl+Shift+Tab | Ctrl+Tab | Ctrl+F
Chats | E8BD | Ctrl+Up | Ctrl+Down | Ctrl+N
Size | E8A3 | Ctrl+Minus | Ctrl+Equal | Alt+H
History | E823 | Alt+Left | Alt+Right | Alt+V
"#;

pub static APPS: [App; 22] = [
    App {
        name: "Chrome",
        table: CHROME,
        dials: BROWSER_DIALS,
        places: &[
            r#"%ProgramFiles%\Google\Chrome\Application\chrome.exe"#,
            r#"%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"#,
            r#"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"#,
        ],
    },
    App {
        name: "Edge",
        table: CHROME,
        dials: BROWSER_DIALS,
        places: &[
            r#"%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"#,
            r#"%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"#,
        ],
    },
    App {
        name: "Brave",
        table: CHROME,
        dials: BROWSER_DIALS,
        places: &[
            r#"%ProgramFiles%\BraveSoftware\Brave-Browser\Application\brave.exe"#,
            r#"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"#,
        ],
    },
    App {
        name: "Firefox",
        table: FIREFOX,
        dials: BROWSER_DIALS,
        places: &[
            r#"%ProgramFiles%\Mozilla Firefox\firefox.exe"#,
            r#"%ProgramFiles(x86)%\Mozilla Firefox\firefox.exe"#,
            r#"%LOCALAPPDATA%\Mozilla Firefox\firefox.exe"#,
        ],
    },
    App { name: "File Explorer", table: EXPLORER, dials: EXPLORER_DIALS, places: &[r#"%SystemRoot%\explorer.exe"#] },
    App {
        name: "Word",
        table: WORD,
        dials: WORD_DIALS,
        places: &[
            r#"%ProgramFiles%\Microsoft Office\root\Office*\WINWORD.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\root\Office*\WINWORD.EXE"#,
            r#"%ProgramFiles%\Microsoft Office\Office*\WINWORD.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\Office*\WINWORD.EXE"#,
        ],
    },
    App {
        name: "Excel",
        table: EXCEL,
        dials: EXCEL_DIALS,
        places: &[
            r#"%ProgramFiles%\Microsoft Office\root\Office*\EXCEL.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\root\Office*\EXCEL.EXE"#,
            r#"%ProgramFiles%\Microsoft Office\Office*\EXCEL.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\Office*\EXCEL.EXE"#,
        ],
    },
    App {
        name: "PowerPoint",
        table: POWERPOINT,
        dials: POWERPOINT_DIALS,
        places: &[
            r#"%ProgramFiles%\Microsoft Office\root\Office*\POWERPNT.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\root\Office*\POWERPNT.EXE"#,
            r#"%ProgramFiles%\Microsoft Office\Office*\POWERPNT.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\Office*\POWERPNT.EXE"#,
        ],
    },
    App {
        name: "Outlook",
        table: OUTLOOK,
        dials: OUTLOOK_DIALS,
        places: &[
            r#"%ProgramFiles%\Microsoft Office\root\Office*\OUTLOOK.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\root\Office*\OUTLOOK.EXE"#,
            r#"%ProgramFiles%\Microsoft Office\Office*\OUTLOOK.EXE"#,
            r#"%ProgramFiles(x86)%\Microsoft Office\Office*\OUTLOOK.EXE"#,
        ],
    },
    App {
        name: "Zoom",
        table: ZOOM,
        dials: ZOOM_DIALS,
        places: &[
            r#"%APPDATA%\Zoom\bin\Zoom.exe"#,
            r#"%ProgramFiles%\Zoom\bin\Zoom.exe"#,
            r#"%ProgramFiles(x86)%\Zoom\bin\Zoom.exe"#,
        ],
    },
    App {
        name: "VLC",
        table: VLC,
        dials: VLC_DIALS,
        places: &[r#"%ProgramFiles%\VideoLAN\VLC\vlc.exe"#, r#"%ProgramFiles(x86)%\VideoLAN\VLC\vlc.exe"#],
    },
    App {
        name: "Photoshop",
        table: PHOTOSHOP,
        dials: PHOTOSHOP_DIALS,
        places: &[r#"%ProgramFiles%\Adobe\Adobe Photoshop *\Photoshop.exe"#],
    },
    App {
        name: "Premiere Pro",
        table: PREMIERE,
        dials: PREMIERE_DIALS,
        places: &[r#"%ProgramFiles%\Adobe\Adobe Premiere Pro *\Adobe Premiere Pro.exe"#],
    },
    App {
        name: "After Effects",
        table: AFTER_EFFECTS,
        dials: AFTER_EFFECTS_DIALS,
        places: &[r#"%ProgramFiles%\Adobe\Adobe After Effects *\Support Files\AfterFX.exe"#],
    },
    App { name: "Figma", table: FIGMA, dials: FIGMA_DIALS, places: &[r#"%LOCALAPPDATA%\Figma\app-*\Figma.exe"#] },
    App {
        name: "Cinema 4D",
        table: CINEMA_4D,
        dials: CINEMA_4D_DIALS,
        places: &[r#"%ProgramFiles%\Maxon Cinema 4D *\Cinema 4D.exe"#],
    },
    App {
        name: "DaVinci Resolve",
        table: RESOLVE,
        dials: RESOLVE_DIALS,
        places: &[r#"%ProgramFiles%\Blackmagic Design\DaVinci Resolve\Resolve.exe"#],
    },
    App {
        name: "VS Code",
        table: VS_CODE,
        dials: VS_CODE_DIALS,
        places: &[
            r#"%LOCALAPPDATA%\Programs\Microsoft VS Code\Code.exe"#,
            r#"%ProgramFiles%\Microsoft VS Code\Code.exe"#,
        ],
    },
    App {
        name: "Antigravity",
        table: VS_CODE,
        dials: VS_CODE_DIALS,
        places: &[
            r#"%LOCALAPPDATA%\Programs\Antigravity IDE\Antigravity IDE.exe"#,
            r#"%LOCALAPPDATA%\Programs\Antigravity\Antigravity.exe"#,
        ],
    },
    App {
        name: "Visual Studio",
        table: VISUAL_STUDIO,
        dials: VISUAL_STUDIO_DIALS,
        places: &[
            r#"%ProgramFiles%\Microsoft Visual Studio\*\*\Common7\IDE\devenv.exe"#,
            r#"%ProgramFiles(x86)%\Microsoft Visual Studio\*\*\Common7\IDE\devenv.exe"#,
        ],
    },
    App {
        name: "Android Studio",
        table: JETBRAINS,
        dials: JETBRAINS_DIALS,
        places: &[
            r#"%ProgramFiles%\Android\Android Studio*\bin\studio64.exe"#,
            r#"%LOCALAPPDATA%\Programs\Android Studio*\bin\studio64.exe"#,
        ],
    },
    App {
        name: "IntelliJ IDEA",
        table: JETBRAINS,
        dials: JETBRAINS_DIALS,
        places: &[
            r#"%ProgramFiles%\JetBrains\IntelliJ IDEA*\bin\idea64.exe"#,
            r#"%LOCALAPPDATA%\Programs\IntelliJ IDEA*\bin\idea64.exe"#,
        ],
    },
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_newest_version() {
        let folder = tempfile::tempdir().unwrap();
        for name in ["VLC 2", "VLC 10", "Other 99"] {
            std::fs::create_dir(folder.path().join(name)).unwrap();
            std::fs::write(folder.path().join(name).join("Vlc.exe"), "").unwrap();
        }
        std::fs::create_dir(folder.path().join("VLC 11")).unwrap(); // left empty by the uninstaller
        let place = folder.path().join("VLC *").join("vlc.exe");
        let found = newest(find(place.to_str().unwrap()).into_iter()).unwrap();
        assert_eq!(
            found,
            folder.path().canonicalize().unwrap().to_str().unwrap().replace(r"\\?\", "") + r"\VLC 10\Vlc.exe"
        );
        assert!(find(&folder.path().join("no *").join("vlc.exe").to_string_lossy()).is_empty());
    }

    #[test]
    fn names_with_stars() {
        for (name, pattern, wanted) in [
            ("Adobe Photoshop 2026", "Adobe Photoshop *", true),
            ("adobe photoshop 2026", "Adobe Photoshop *", true),
            ("Android Studio", "Android Studio*", true),
            ("Android", "Android Studio*", false),
            ("a-b-c", "a*b*c", true),
            ("a-c-b", "a*b*c", false),
            ("x", "*", true),
        ] {
            assert_eq!(fits(name, pattern), wanted, "{name} {pattern}");
        }
        assert!(expand(r"%SystemRoot%\explorer.exe").to_lowercase().ends_with(r"windows\explorer.exe"));
        assert!(APPS.iter().any(|app| app.is_explorer() && app.program().is_some()));
    }
}
