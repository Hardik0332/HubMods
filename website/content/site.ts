// All texts, links and facts of the website. Nothing is written anywhere else.
//
// TODO, waiting for facts:
//   download.url   the installer has no public address yet, so the button says "Coming soon"
//   contact        an address for questions, and the terms of use (docs/TERMS.md has gaps)
//   address        the web address, for the preview when somebody shares the page

export const site = {
  name: 'HubMods',
  title: 'HubMods: Stream Deck keys on your smart display',
  description:
    'A Windows app that turns a smart display into a touch Stream Deck, a second screen for Windows, or a desk panel.',
  /** What the picture for links shows. */
  share: 'A desk in the evening: a monitor, a PC, and a small display with coloured keys, before a wall with strips of warm light.',
  address: null as string | null,
  contact: null as string | null,
  download: {
    url: null as string | null,
    version: '0.12.2',
    size: '4.4 MB',
    systems: 'Windows 11, or Windows 10 version 2004 or later, 64-bit',
    label: 'Download for Windows',
    waiting: 'Coming soon',
  },
} as const;

export type Text = {
  label?: string;
  title?: string;
  text?: string;
  /** One sentence instead of a title and a text. */
  line?: boolean;
  /** Sentences of one paragraph. The one that is happening is the darkest. */
  beats?: string[];
  /** Keys with a symbol of interface/icons.ts. The one whose app is in front is lit. */
  apps?: { name: string; icon: string }[];
  note?: string;
  list?: { name: string; text: string; chapter?: string }[];
  steps?: string[];
  /** What the picture shows, for people who do not see it. */
  picture: string;
};

export const texts = {
  arrival: {
    label: 'HubMods for Windows',
    title: 'Stream Deck keys on your smart display',
    text: 'It can also be a second screen for Windows, or show music and PC load.',
    picture: 'A small white display with 32 colourful keys stands on a wooden desk, under a wide monitor. Then the whole desk comes into view.',
  },
  setup: {
    label: 'The setup',
    title: 'Put the display under your monitor. It needs no cable to the PC, only the same home network.',
    line: true,
    picture: 'The same desk from the side. The light settles on the small display.',
  },
  compare: {
    label: 'Before and after',
    title: 'Fewer small windows on your monitor',
    picture: 'Before: a monitor full of windows and small meters, and a display that only shows the time. After: one calm window, and a display with keys for the app in use.',
  },
  dive: { picture: 'The view moves close to the small display, until it faces its screen.' },
  tabs: {
    label: 'Overview',
    title: 'HubMods has three tabs',
    list: [
      { name: 'Deck', text: 'Stream Deck keys to touch.', chapter: 'deck' },
      { name: 'Display', text: 'A second screen for Windows.', chapter: 'display' },
      { name: 'Panel', text: 'Clock, weather, music and how busy your PC is.', chapter: 'panel' },
    ],
    picture: 'The screen of the display from the front.',
  },
  deck: {
    label: 'Deck',
    title: 'The keys change with the app you use',
    apps: [{ name: 'Code', icon: 'CodeXml' }, { name: 'Browser', icon: 'Globe' }, { name: 'Document', icon: 'FileText' }],
    text: 'Up to 36 keys, set up in the Stream Deck app.',
    picture: 'The display shows 32 keys. When another app comes to the front on the monitor, they become the keys for that app.',
  },
  display: {
    label: 'Display',
    title: 'A small second monitor with touch',
    beats: ['Your display becomes a screen of Windows.', 'Move a window over from your monitor.', 'Touch it, and Windows answers.'],
    note: 'Made for windows and tools. There is no sound, and it is not meant for games or films.',
    picture: 'The display shows a Windows desktop. A window with a list of tasks moves there from the monitor.',
  },
  panel: {
    label: 'Panel',
    title: 'Shows how busy your PC is',
    note: 'Example numbers. The panel is drawn by PhoneBox, a free program by another maker.',
    picture: 'The display shows a clock, a song and readings. While the fans of the PC speed up, the readings climb.',
  },
  try: {
    label: 'Try it yourself',
    title: 'You can use this display',
    text: 'Press a key, tick a task, or change between Deck, Display and Panel.',
    note: 'Demo data. Nothing on your PC is touched.',
    picture: 'The display from the front. Its picture can be used like the real one.',
  },
  anywhere: {
    label: 'Your screens',
    title: 'Use a screen you already have',
    picture: 'A sideboard with eight screens in a row, from small to large: a phone, five smart displays, a tablet and a laptop. One after the other they wake and show HubMods.',
  },
  how: {
    label: 'How it works',
    title: 'How to set it up',
    steps: ['Run the installer', 'Choose your screen', 'Choose what it shows'],
    note: 'Deck also needs the Stream Deck app and Linux for Windows. Panel needs PhoneBox. HubMods leads you to each of them.',
    picture: 'PC and display next to each other. A line of light runs from one to the other.',
  },
  download: {
    label: 'HubMods',
    title: 'Get HubMods for Windows',
    picture: 'The desk from the beginning, with everything switched on.',
  },
} satisfies Record<string, Text>;

export type ChapterId = keyof typeof texts;

/** What stands under each device on the sideboard (experience/row.js). From docs/SCREENS.md: `sure` only if
 *  it was tried on the real device. */
export const row = {
  title: 'Screens for HubMods',
  sure: 'Tested',
  likely: 'Should work',
  devices: {
    phone: { name: 'Phone', size: '6.1 in' },
    small: { name: 'Echo Show 5', size: '5.5 in' },
    hub: { name: 'Nest Hub (2nd gen)', size: '7 in', sure: true },
    eight: { name: 'Lenovo Smart Display 8', size: '8 in' },
    ten: { name: 'Nest Hub Max', size: '10 in' },
    tablet: { name: 'Tablet', size: '11 in' },
    browser: { name: 'Chrome on Windows', size: 'Any size', sure: true },
    wall: { name: 'Echo Show 15', size: '15.6 in' },
  } as Record<'phone' | 'small' | 'hub' | 'eight' | 'ten' | 'tablet' | 'browser' | 'wall', { name: string; size: string; sure?: boolean }>,
} as const;

export const nav: { name: string; to: ChapterId; from: ChapterId[] }[] = [
  { name: 'Overview', to: 'tabs', from: ['arrival', 'setup', 'compare', 'dive', 'tabs'] },
  { name: 'Deck', to: 'deck', from: ['deck'] },
  { name: 'Display', to: 'display', from: ['display'] },
  { name: 'Panel', to: 'panel', from: ['panel', 'try'] },
  { name: 'Screens', to: 'anywhere', from: ['anywhere'] },
  { name: 'How it works', to: 'how', from: ['how'] },
];

export const theme = { name: 'Dark mode', toDark: 'Turn the lights on', toLight: 'Let the sun in' } as const;
export const lost = { title: 'This page does not exist.', text: 'The address may have a typo, or the page has moved.', back: 'To the start' } as const;
/** The way past the film, to the page below it. */
export const skip = { short: 'Skip', long: 'Skip to details' } as const;
export const tour = { play: 'Play tour', stop: 'Stop tour', says: 'The tour plays by itself. Any key stops it.' } as const;

// ---- Learn more: what each tab can do. All of it is in HubMods' own window or in its documents.

export type Row = { name?: string; text: string };
export type Sheet = { title: string; text: string; groups: { title: string; rows: Row[]; names?: readonly string[] }[]; needs: Row[]; link?: { text: string; url: string } };

export const links = {
  streamDeck: 'https://www.elgato.com/s/stream-deck-app',
  phoneBox: 'https://github.com/ersinkoc/phonebox/releases/latest',
} as const;

const SWITCH = 'Small buttons at the top of the screen switch between Deck, Display and Panel. You choose which of them are there.';

export const more: Record<'deck' | 'display' | 'panel', Sheet> = {
  deck: {
    title: 'Deck in detail',
    text: 'The Stream Deck app sees your display as a deck. What a key does, its icon, your profiles and plugins are set there.',
    groups: [
      {
        title: 'Six layouts',
        rows: [
          { name: '8 × 4', text: '32 keys' },
          { name: '5 × 3', text: '15 bigger keys' },
          { name: 'Custom', text: 'A smaller part of the 8 × 4 deck, such as 6 × 3' },
          { name: 'Info bar', text: '8 big keys' },
          { name: 'Dials', text: '8 keys and 4 dials' },
          { name: 'Dials XL', text: '36 keys and 6 dials' },
        ],
      },
      {
        title: 'Keys for your apps',
        rows: [{ text: 'Open Word, and the deck shows keys for Word. HubMods makes them for the apps it finds on your PC, and leaves your own profiles alone. It knows 22 apps:' }],
        names: ['Chrome', 'Edge', 'Brave', 'Firefox', 'File Explorer', 'Word', 'Excel', 'PowerPoint', 'Outlook', 'Zoom', 'VLC', 'Photoshop', 'Premiere Pro', 'After Effects', 'Figma', 'Cinema 4D', 'DaVinci Resolve', 'VS Code', 'Antigravity', 'Visual Studio', 'Android Studio', 'IntelliJ IDEA'],
      },
      {
        title: 'Look',
        rows: [
          { name: 'Keys', text: 'You choose the gap, the corners and the background.' },
          { name: 'Dim clock', text: 'When nobody touches the deck, it can show a clock: at night, any time or never. The first touch brings the deck back without pressing a key.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'After a restart of your PC, the deck is back within about 30 seconds.' },
          { text: 'The keys do not follow your app while the window of the Stream Deck app is open.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'The Stream Deck app, version 8.0, and Linux for Windows (WSL). HubMods can install Linux for you.' }],
    link: { text: 'Stream Deck app', url: links.streamDeck },
  },
  display: {
    title: 'Display in detail',
    text: 'Windows treats your display as a monitor of its own. Or it shows a copy of a screen you already have.',
    groups: [
      {
        title: 'Two ways',
        rows: [
          { name: 'Extend', text: 'More room for your windows. The extra monitor has the size of your display, and its place on your desktop is remembered.' },
          { name: 'Copy', text: 'The same picture as on one of your screens.' },
        ],
      },
      {
        title: 'Touch',
        rows: [{ text: 'Your finger works as on a touch screen. You can turn that off, so that the display only shows.' }],
      },
      {
        title: 'Picture',
        rows: [
          { name: 'Text', text: 'Is always sharp.' },
          { name: 'Videos', text: 'You choose: best picture, balanced or smoothest.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'There is no sound, and protected films stay black. It is not meant for games.' },
          { text: 'The extra monitor needs a driver. HubMods adds and removes it, and Windows asks you first.' },
          { text: 'It is part of your desktop only while your display shows it.' },
          { text: 'Everyone who can see the display sees what is on it. The picture stays in your home network, but is not encrypted there.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'Nothing else.' }],
  },
  panel: {
    title: 'Panel in detail',
    text: 'The panel of PhoneBox on your display: clock, weather, music, how busy your PC is, and buttons. It needs neither a deck nor an extra monitor.',
    groups: [
      {
        title: 'What you can set',
        rows: [
          { name: 'Pages', text: 'You choose its pages and buttons in PhoneBox.' },
          { name: 'Clock', text: '12-hour or 24-hour.' },
          { name: 'Size', text: 'Small, medium, large or huge.' },
        ],
      },
      {
        title: 'How to use it',
        rows: [
          { name: 'Swipe', text: 'To turn its pages.' },
          { name: 'Hold', text: 'To move a slider, hold your finger on it for a moment first.' },
          { name: 'Music', text: 'A song only jumps to another time if the music app allows it.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'Your display draws the panel itself, which makes swiping smooth. If its browser is too old for that, it gets pictures.' },
          { text: 'HubMods starts PhoneBox when the panel needs it.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'PhoneBox, a free program by another maker. Get it only from its page on GitHub.' }],
    link: { text: 'PhoneBox on GitHub', url: links.phoneBox },
  },
};

// ---- the page below the film

export const details = {
  /** The app as it is, not in 3D: tests/window.mjs makes the pictures from its own files. */
  app: {
    title: 'The real app',
    text: 'From here on, nothing is 3D. This is the HubMods window on your PC.',
    window: { name: 'window-deck', says: 'The HubMods window with its three tabs. Deck is open: a preview of the display with 32 keys, and next to it six layouts to choose from.' },
    recording: { name: 'deck', says: 'Recording: a key is pressed, the keys change for another app, become larger, and give way to a dim clock.', title: 'The page on your display', text: 'Recorded from the page that HubMods opens there. A key is pressed, the keys change with the app, they get bigger, and at night a dim clock takes over.' },
    others: [
      { name: 'window-display', says: 'The Display tab: use the display as an extra monitor, or as a copy of your screen.', text: 'Display: an extra monitor, or a copy of the one you have.' },
      { name: 'window-panel', says: 'The Panel tab: a preview with clock, music and readings, and settings for clock and size.', text: 'Panel: clock, music and readings, drawn by PhoneBox.' },
    ],
    note: 'Photographed from version 0.12.2, with sample data.',
  },
  needs: {
    title: 'What you need',
    rows: [
      { name: 'Windows', text: site.download.systems + '.' },
      { name: 'A screen', text: 'A display with Google Cast, or anything with a browser, on the same network as your PC.' },
      { name: 'For Deck', text: 'The Stream Deck app, version 8.0, and Linux for Windows (WSL), which HubMods can install.' },
      { name: 'For Panel', text: 'PhoneBox, a free program by another maker.' },
    ],
  },
  screens: {
    picture: 'From left to right: Echo Show 15, a laptop with Chrome, a tablet, Nest Hub Max, Lenovo Smart Display 8, Nest Hub, Echo Show 5 and a phone. Each shows another page of HubMods: many keys or large ones, dials, the panel, or a Windows screen.',
    title: 'Which screens work',
    text: 'HubMods is new, and was tried on few devices. This is what is known today.',
    head: ['Screen', 'How it opens', 'State'],
    /** From docs/SCREENS.md. "Tested" only if it was the real device. */
    rows: [
      { name: 'Nest Hub (2nd gen)', how: 'By itself', state: 'Tested', sure: true },
      { name: 'Chrome on a Windows PC', how: 'In its browser', state: 'Tested', sure: true },
      { name: 'Nest Hub (1st gen), Nest Hub Max, Lenovo Smart Display 8', how: 'By itself', state: 'Should work' },
      { name: 'Echo Show 5, 8, 10, 15 and 21', how: 'In its browser', state: 'Should work' },
      { name: 'Tablets and phones', how: 'In their browser', state: 'Should work' },
      { name: 'Echo Show 8 and 11 of 2025', how: 'In its browser', state: 'Not known' },
      { name: 'TVs with Google Cast', how: 'By itself', state: 'Should show it, but cannot be touched' },
    ] as { name: string; how: string; state: string; sure?: boolean }[],
    note: '“By itself” means that you choose the display in HubMods once. In a browser, you open an address that HubMods shows, and allow it on your PC.',
  },
  questions: {
    title: 'Questions',
    groups: [
      {
        title: 'About HubMods',
        rows: [
          { ask: 'Why does Windows warn me about the installer?', answer: 'Because it is not signed yet. Choose “More info”, then “Run anyway”.' },
          { ask: 'Do I have to keep its window open?', answer: 'No. Your display goes on when you close it. You find HubMods next to the clock of Windows, where you can also switch between Deck, Display and Panel.' },
          { ask: 'Who can use my deck?', answer: 'Only the display you chose, this PC, and browsers that you allowed after comparing a number. Anyone who can touch the display can press its keys.' },
          { ask: 'What does HubMods send out?', answer: 'It has no account, no advertising and no usage tracking. Pictures and touches stay in your home network. A Google display loads a small page from the internet to open the deck.' },
          { ask: 'Does the second screen have sound?', answer: 'No. It is made for windows and tools, not for games or films.' },
          { ask: 'Can it use two displays at once?', answer: 'It opens itself on one Google display at a time. Other screens can open it in their browser.' },
        ],
      },
      {
        title: 'If something does not work',
        rows: [
          { ask: 'My display is not found.', answer: 'It must be on, and on the same network as this PC. A guest network does not work.' },
          { ask: 'The display is found, but stays as it is.', answer: 'Windows Firewall may keep it out. Allow HubMods there, for private and public networks.' },
          { ask: 'The deck is empty.', answer: 'The keys come from the Stream Deck app, so it has to be running. It looks for the deck every 30 seconds.' },
          { ask: 'The deck does not change with my app.', answer: 'Close the window of the Stream Deck app. It does not switch keys while it is open.' },
          { ask: 'Touching the display does nothing in Windows.', answer: 'Turn on “Touches control Windows” in the Display tab.' },
          { ask: 'The panel says it waits for PhoneBox.', answer: 'PhoneBox is closed. Start it in the Panel tab.' },
        ],
      },
    ],
  },
  notes: {
    title: 'What is new',
    /** From the history of the app, newest first. */
    rows: [
      { name: '0.12', text: 'Your display draws the panel itself, so swiping is smooth. The preview in the window sleeps and wakes with the display.' },
      { name: '0.11', text: 'The settings show what HubMods uses on your display and on your PC.' },
      { name: '0.10', text: 'A simpler window: two questions at the start, and one button in each tab. The panel has a 12-hour or 24-hour clock.' },
      { name: '0.9', text: 'Ready-made keys for nine more apps: Word, Excel, PowerPoint, Outlook, Zoom, Figma, Cinema 4D, Firefox and Antigravity.' },
      { name: '0.8', text: 'The Panel: clock, weather, music and how busy your PC is.' },
      { name: '0.7', text: 'Videos on the display play as real video.' },
    ],
    current: 'Version 0.12.2 is from 25 December 2026.',
  },
  small: 'HubMods is an unofficial, personal project. It is not made, approved or supported by Elgato, Google, Amazon or Microsoft. Stream Deck, Nest Hub, Echo Show and Windows are trademarks of their owners.',
  owner: '© 2026 Hardik Rathod',
} as const;

/** Under the large button, for the device the visitor uses. */
export const devices = {
  windows11: 'Works with your Windows 11.',
  windows10: 'Works with your Windows 10.',
  windows: 'For your Windows PC.',
  old: 'This Windows is too old. HubMods needs Windows 11, or Windows 10 version 2004 or later.',
  other: 'HubMods runs only on Windows 11 and Windows 10. This device has another system.',
  phone: 'HubMods runs on a Windows PC, not on this device.',
  send: 'Send to my PC',
  copy: 'Copy link',
  copied: 'Link copied',
  failed: 'Copy it from the address bar',
} as const;
