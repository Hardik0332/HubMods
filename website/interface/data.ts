// What the hub shows, for the 3D pictures and for the version that can be touched. Everything here
// is in the hub's own points, 1024 x 600.
export const WIDE = 1024;
export const HIGH = 600;

export const COLOURS = {
  blue: ['#2F6FD6', '#1B3F8F'], green: ['#2FA866', '#14603A'], red: ['#D6483F', '#84231D'], orange: ['#E08A2E', '#8F4D10'],
  purple: ['#8A55D0', '#4B2A80'], teal: ['#25A0A6', '#0F5A60'], grey: ['#5C6470', '#2F343C'],
} as const;
export type App = 'browser' | 'code' | 'document';
/** What stands on a key, its symbol (or "=text"), its colour, and what it sends to the PC. */
export type Key = { label: string; icon: string; colour: keyof typeof COLOURS; sends?: string; does?: string; opens?: App };

const APP: Record<App, Key> = {
  browser: { label: 'Browser', icon: 'Globe', colour: 'orange', does: 'open your browser', opens: 'browser' },
  code: { label: 'Code', icon: 'CodeXml', colour: 'orange', does: 'open your code editor', opens: 'code' },
  document: { label: 'Document', icon: 'FileText', colour: 'orange', does: 'open your document', opens: 'document' },
};
const MEDIA: Key[] = [
  { label: 'Prev', icon: 'SkipBack', colour: 'grey', does: 'go back one song' }, { label: 'Play', icon: 'Play', colour: 'grey', does: 'start or stop the music' },
  { label: 'Next', icon: 'SkipForward', colour: 'grey', does: 'skip to the next song' }, { label: 'Mute', icon: 'VolumeX', colour: 'grey', does: 'turn the sound off' },
  { label: 'Vol -', icon: 'Volume1', colour: 'grey', does: 'make it quieter' }, { label: 'Vol +', icon: 'Volume2', colour: 'grey', does: 'make it louder' },
];
// Texts, colours and shortcuts are those of HubMods (rust/src/app_keys.rs: CHROME, VS_CODE, WORD).
const table = (text: string): Key[] => text.trim().split('\n').map((line) => { const [label, icon, sends, colour] = line.split('|').map((each) => each.trim()); return { label, icon, sends, colour: colour as Key['colour'] }; });
export const DECKS: Record<App, Key[]> = {
  browser: [...table(`
Back|ArrowLeft|Alt + Left|blue
Forward|ArrowRight|Alt + Right|blue
Reload|RotateCw|Ctrl + R|blue
New tab|Plus|Ctrl + T|green
Close tab|X|Ctrl + W|red
Reopen|History|Ctrl + Shift + T|green
Prev tab|ChevronLeft|Ctrl + Shift + Tab|purple
Next tab|ChevronRight|Ctrl + Tab|purple
Window|AppWindow|Ctrl + N|green
Private|EyeOff|Ctrl + Shift + N|grey
Address|Link|Ctrl + L|blue
Find|Search|Ctrl + F|orange
Find tab|TextSearch|Ctrl + Shift + A|orange
Bookmark|Star|Ctrl + D|orange
History|Clock|Ctrl + H|teal
Downloads|Download|Ctrl + J|teal
Zoom -|ZoomOut|Ctrl + Minus|grey
100%|=1:1|Ctrl + 0|grey
Zoom +|ZoomIn|Ctrl + Plus|grey
Full|Maximize2|F11|grey
Top|ArrowUp|Home|blue
Bottom|ArrowDown|End|blue
Print|Printer|Ctrl + P|teal
DevTools|Braces|F12|purple`), APP.document, APP.code, ...MEDIA],
  code: [...table(`
Commands|Search|Ctrl + Shift + P|orange
Go to file|FileSearch|Ctrl + P|orange
Find all|ScanSearch|Ctrl + Shift + F|orange
Files|Folder|Ctrl + Shift + E|blue
Source|GitBranch|Ctrl + Shift + G|teal
Extensions|Blocks|Ctrl + Shift + X|teal
Problems|TriangleAlert|Ctrl + Shift + M|red
Terminal|SquareTerminal|Ctrl + \`|grey
Debug|Bug|F5|green
Run|Play|Ctrl + F5|green
Stop|Square|Shift + F5|red
Breakpt|CircleDot|F9|red
Step over|Redo2|F10|blue
Step into|ArrowDown|F11|blue
Back|ArrowLeft|Alt + Left|blue
Forward|ArrowRight|Alt + Right|blue
Format|TextAlignStart|Alt + Shift + F|purple
Rename|TextCursorInput|F2|purple
Quick fix|Lightbulb|Ctrl + .|purple
Declared|SquareArrowOutUpRight|F12|blue
Usages|List|Shift + F12|blue
Comment|=//|Ctrl + /|grey
Split|Columns2|Ctrl + \\|grey
Save|Save|Ctrl + S|teal`), APP.browser, APP.document, ...MEDIA],
  document: [...table(`
Bold|Bold|Ctrl + B|blue
Italic|Italic|Ctrl + I|blue
Underline|Underline|Ctrl + U|blue
Heading 1|=H1|Ctrl + Alt + 1|orange
Heading 2|=H2|Ctrl + Alt + 2|orange
Normal|=Aa|Ctrl + Shift + N|orange
Bullets|List|Ctrl + Shift + L|purple
Comment|MessageSquare|Ctrl + Alt + M|green
Left|TextAlignStart|Ctrl + L|grey
Center|TextAlignCenter|Ctrl + E|grey
Right|TextAlignEnd|Ctrl + R|grey
Indent|ListIndentIncrease|Ctrl + M|grey
Smaller|AArrowDown|Ctrl + Shift + ,|blue
Bigger|AArrowUp|Ctrl + Shift + .|blue
Copy look|Paintbrush|Ctrl + Alt + C|purple
Paste look|ClipboardPaste|Ctrl + Alt + V|purple
Track|PencilLine|Ctrl + Shift + E|green
Link|Link|Ctrl + K|teal
Page break|FilePlus|Ctrl + Enter|teal
Find|Search|Ctrl + F|orange
Replace|=a>b|Ctrl + H|orange
Spelling|=abc|F7|green
Undo|Undo2|Ctrl + Z|grey
Save|Save|Ctrl + S|teal`), APP.browser, APP.code, ...MEDIA],
};
/** The key that is pressed in the film: it opens the browser. */
export const PRESSED = 24;

// ---- places

export type Rect = { x: number; y: number; w: number; h: number };
const GAP = 12;
export const KEY = (WIDE - 9 * GAP) / 8;
export const keyAt = (i: number): Rect => ({ x: GAP + (i % 8) * (KEY + GAP), y: 53 + Math.floor(i / 8) * (KEY + GAP), w: KEY, h: KEY });

/** The songs of the panel. All of them may be used freely: see public/music/README.txt.
 *  from: the second just before the first note. long: from there to the end, in seconds. gain: makes them equally loud. */
export const SONGS = [
  { name: 'Gymnopédie No. 1', by: 'Erik Satie', long: 181, cover: '', file: '/music/gymnopedie-1.mp3', from: 2.05, gain: 1.5 },
  { name: 'Clair de lune', by: 'Debussy', long: 301, cover: 'radial-gradient(circle at 68% 30%, #f3ead2 0 13%, #31507a 14%, #14233c 70%)', file: '/music/clair-de-lune.mp3', from: 2.3, gain: 1 },
  { name: 'Prelude in C', by: 'Johann Sebastian Bach', long: 156, cover: 'linear-gradient(150deg, #c9793f, #7b3327 55%, #2c1716)', file: '/music/prelude-in-c.mp3', from: 1.3, gain: 2.2 },
];
/** Minutes and seconds. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The window that moves from the monitor to the hub. */
export const WINDOW: Rect = { x: 212, y: 76, w: 600, h: 420 };
/** Around its picture there is room for its shadow. */
export const WINDOW_EDGE = 70;
export const TASKS = [['Run the installer', true], ['Choose the screen', true], ['Pick the keys', false], ['Put it under the monitor', false]] as const;
export const taskAt = (i: number): Rect => ({ x: WINDOW.x + 26, y: WINDOW.y + 60 + i * 56, w: WINDOW.w - 52, h: 56 });

export const PANEL = {
  clock: { x: 0, y: 40, w: 338, h: 345 },
  music: { x: 350, y: 16, w: 656, h: 369 },
  cpu: { x: 18, y: 397, w: 156, h: 84 },
  gpu: { x: 184, y: 397, w: 156, h: 84 },
  ram: { x: 18, y: 493, w: 156, h: 84 },
  net: { x: 184, y: 493, w: 156, h: 84 },
  memory: { x: 350, y: 397, w: 656, h: 180 },
} satisfies Record<string, Rect>;
/** The cards of DashHub's first page, and the row of buttons on its left. */
export const DASH = {
  rail: { x: 12, y: 46, w: 48, h: 542 },
  clock: { x: 72, y: 46, w: 464, h: 162 },
  weather: { x: 72, y: 220, w: 464, h: 82 },
  music: { x: 548, y: 46, w: 464, h: 256 },
  apps: { x: 72, y: 314, w: 464, h: 150 },
  talk: { x: 548, y: 314, w: 464, h: 150 },
  light: { x: 72, y: 476, w: 464, h: 112 },
  sound: { x: 548, y: 476, w: 464, h: 112 },
} satisfies Record<string, Rect>;
/** The parts of the panel that change: its numbers, and on the 3D the song too. readings.ts draws them. */
export const NUMBERS_AREA: Rect = { x: 18, y: 397, w: 988, h: 180 };
export const READINGS_AREA: Rect = { x: 18, y: 16, w: 988, h: 561 };
