// All texts, links and facts of the website. Nothing is written anywhere else.
//
// address        where the page is, for search engines and for the preview when somebody shares it
// download.url   the installer in the release on GitHub. publish.mjs compares it with the one in ../dist. With null, the buttons say "Coming soon"
// contact        the address for questions. The page /terms shows ../docs/TERMS.md

export const site = {
  name: 'HubMods',
  title: 'HubMods: Stream Deck keys on your smart display',
  description:
    'A Windows app that turns a smart display into a touch Stream Deck, a second monitor, a panel with clock and music, or a dashboard.',
  /** What the picture for links shows. */
  share: 'A desk in the evening: a monitor, a PC, and a small display with coloured keys, before a wall with strips of warm light.',
  address: 'https://hubmods.pages.dev' as string | null,
  contact: 'hardikrathod.dev@gmail.com' as string | null,
  download: {
    url: 'https://github.com/Hardik0332/HubMods/releases/download/v0.14.2/HubMods-Setup-0.14.2.exe' as string | null,
    version: '0.14.2',
    size: '4.4 MB',
    systems: 'Windows 11, or Windows 10 version 2004 or later, 64-bit',
    price: 'Free',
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
    text: 'It can also be a second monitor, or show your music and how busy your PC is.',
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
    title: 'One display, four jobs',
    list: [
      { name: 'Deck', text: 'Stream Deck keys to touch.', chapter: 'deck' },
      { name: 'Display', text: 'A second monitor for Windows.', chapter: 'display' },
      { name: 'Panel', text: 'Music, and how busy your PC is.', chapter: 'panel' },
      { name: 'DashHub', text: 'Music, apps and lights, on cards.', chapter: 'dashhub' },
    ],
    picture: 'The screen of the display from the front.',
  },
  deck: {
    label: 'Deck',
    title: 'The keys change with the app you use',
    apps: [{ name: 'Code', icon: 'CodeXml' }, { name: 'Browser', icon: 'Globe' }, { name: 'Document', icon: 'FileText' }],
    text: 'Up to 36 keys. You set them up in the Stream Deck app.',
    picture: 'The display shows 32 keys. When another app comes to the front on the monitor, they become the keys for that app.',
  },
  display: {
    label: 'Display',
    title: 'A small second monitor with touch',
    beats: ['Windows sees your display as another monitor.', 'Drag a window onto it.', 'Then use it with your finger.'],
    note: 'There is no sound, so it is good for tools and lists, not for films or games.',
    picture: 'The display shows a Windows desktop. A window with a list of tasks moves there from the monitor.',
  },
  panel: {
    label: 'Panel',
    title: 'See how busy your PC is',
    note: 'Example numbers. The panel comes from PhoneBox, a free program from another developer.',
    picture: 'The display shows a clock, a song and readings. While the fans of the PC speed up, the readings climb.',
  },
  dashhub: {
    label: 'DashHub',
    title: 'Your music, apps and lights on one page',
    text: 'Press a card, and something happens on your PC or in your room.',
    note: 'DashHub is a free program by Alexis Thierry-Bellefond. HubMods installs it with one click.',
    picture: 'The parts of the panel change places and become cards: a clock, the weather, a song, four apps, a voice chat, and sliders for the lamp and the sound.',
  },
  try: {
    label: 'Try it yourself',
    title: 'Try the display right here',
    text: 'Press the keys and watch the small PC. The buttons at the top of the display lead to Display, Panel and DashHub.',
    note: 'This is only a demo. Nothing happens on your real PC.',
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
    note: 'That is all for Display. Deck also needs the Stream Deck app and Linux for Windows. Panel and DashHub use programs from other developers. HubMods helps you install all of them.',
    picture: 'The desk from the side, with the PC, the monitor and the display.',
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
  { name: 'Panel', to: 'panel', from: ['panel'] },
  { name: 'DashHub', to: 'dashhub', from: ['dashhub', 'try'] },
  { name: 'Screens', to: 'anywhere', from: ['anywhere'] },
  { name: 'How it works', to: 'how', from: ['how'] },
];

/** What can be done with the things on the desk. */
export const hands = {
  all: 'Things on the desk to try', hint: 'Press the keys. Drag to look around.',
  hub: 'Press a key', monitor: 'Switch the app', lamp: 'Switch the lamp', on: 'Turn on', off: 'Turn off', music: 'Play or pause', device: 'Change what it shows', window: 'Drag me to the display', drag: 'Drag it yourself',
  landed: 'Now the window is on your display', further: 'Drag it down to the display', 
} as const;

/** Quiet clicks for keys and lamps. Every visit begins without them. */
/** Who plays the songs of the panel. The licence of the second one asks for the name. The files: public/music/README.txt. */
export const music = {
  title: 'Music on Panel and DashHub, from Wikimedia Commons:',
  players: [
    { song: 'Gymnopédie No. 1', by: 'played by Robin Alciatore', licence: 'public domain, from Musopen', url: 'https://commons.wikimedia.org/wiki/File:Erik_Satie_-_gymnopedies_-_la_1_ere._lent_et_douloureux.ogg', terms: '' },
    { song: 'Clair de lune', by: 'played by Laurens Goedhart', licence: 'CC BY 3.0', url: 'https://commons.wikimedia.org/?curid=35176940', terms: 'https://creativecommons.org/licenses/by/3.0/' },
    { song: 'Prelude in C', by: 'played by Kimiko Ishizaka', licence: 'CC0', url: 'https://commons.wikimedia.org/wiki/File:Kimiko_Ishizaka_-_Bach_-_Well-Tempered_Clavier,_Book_1_-_01_Prelude_No._1_in_C_major,_BWV_846.ogg', terms: '' },
  ],
} as const;
export const sound = { name: 'Sound', toOn: 'Turn the sound on', toOff: 'Turn the sound off' } as const;

export const theme = { name: 'Dark mode', toDark: 'Turn the lights on', toLight: 'Let the sun in' } as const;
export const lost = { title: 'There is no page here', text: 'Maybe there is a typo in the address, or the page has moved.', back: 'Go to the start' } as const;
/** The way past the film, to the page below it. */
export const skip = { short: 'Skip', long: 'Skip to details' } as const;
export const tour = { play: 'Play tour', stop: 'Stop tour', says: 'The tour plays by itself. Any key stops it.' } as const;

// ---- Learn more: what each tab can do. All of it is in HubMods' own window or in its documents.

export type Row = { name?: string; text: string };
export type Sheet = { title: string; text: string; groups: { title: string; rows: Row[]; names?: readonly string[] }[]; needs: Row[]; link?: { text: string; url: string } };

export const links = {
  streamDeck: 'https://www.elgato.com/s/stream-deck-app',
  phoneBox: 'https://github.com/ersinkoc/phonebox/releases/latest',
  dashHub: 'https://github.com/alexistb2904/DashHub',
  /** HubMods itself, and who made it. */
  gitHub: 'https://github.com/Hardik0332/HubMods',
  maker: 'https://github.com/Hardik0332',
} as const;

const SWITCH = 'With the small buttons at the top of the display, you switch between Deck, Display, Panel and DashHub. You choose which ones you want there.';

export const more: Record<'deck' | 'display' | 'panel' | 'dashhub', Sheet> = {
  deck: {
    title: 'Deck in detail',
    text: 'The Stream Deck app sees your display as a deck. You set up keys, icons, profiles and plugins there.',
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
        rows: [{ text: 'Open Word, and you get keys for Word. HubMods makes them for the apps it finds on your PC, and does not touch your own profiles. It knows 22 apps:' }],
        names: ['Chrome', 'Edge', 'Brave', 'Firefox', 'File Explorer', 'Word', 'Excel', 'PowerPoint', 'Outlook', 'Zoom', 'VLC', 'Photoshop', 'Premiere Pro', 'After Effects', 'Figma', 'Cinema 4D', 'DaVinci Resolve', 'VS Code', 'Antigravity', 'Visual Studio', 'Android Studio', 'IntelliJ IDEA'],
      },
      {
        title: 'Look',
        rows: [
          { name: 'Keys', text: 'You choose how far apart they are, how round, and the colour behind them.' },
          { name: 'Dim clock', text: 'If you do not use the deck for a while, it can show a dim clock: only at night, always, or never. The first touch brings the keys back and does not press one.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'When you restart your PC, the deck takes up to about 30 seconds to come back.' },
          { text: 'While the window of the Stream Deck app is open, the keys do not change with your app.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'The Stream Deck app, version 8.0, and Linux for Windows (WSL). HubMods can install Linux for you.' }],
    link: { text: 'Stream Deck app', url: links.streamDeck },
  },
  display: {
    title: 'Display in detail',
    text: 'Your display is an extra monitor for Windows. Or it shows a copy of a screen you already have.',
    groups: [
      {
        title: 'Two ways',
        rows: [
          { name: 'Extend', text: 'More room for your windows. The extra monitor has the size of your display, and HubMods remembers where you put it.' },
          { name: 'Copy', text: 'The same picture as on one of your screens.' },
        ],
      },
      {
        title: 'Touch',
        rows: [{ text: 'You use Windows with your finger. If you only want to look, you can turn touch off.' }],
      },
      {
        title: 'Picture',
        rows: [
          { name: 'Text', text: 'Always sharp.' },
          { name: 'Videos', text: 'You choose: best picture, balanced or smoothest.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'There is no sound, protected films stay black, and it is not made for games.' },
          { text: 'You can remove the driver of the extra monitor again in HubMods.' },
          { text: 'The extra monitor is only there while your display shows it.' },
          { text: 'Everyone who can see the display sees what is on it. The picture stays in your home network, but is not encrypted there.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'No other program. For the extra monitor, HubMods adds a driver, and Windows asks you first.' }],
  },
  panel: {
    title: 'Panel in detail',
    text: 'PhoneBox shows a clock, the weather, your music, how busy your PC is, and buttons. HubMods puts that on your display. You need neither the deck nor the extra monitor for it.',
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
          { name: 'Hold', text: 'Keep your finger on a slider for a moment before you move it.' },
          { name: 'Music', text: 'A song only jumps to another time if the music app allows it.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'Swiping is smooth, because your display draws the panel itself. If its browser is too old for that, HubMods sends it pictures.' },
          { text: 'HubMods starts PhoneBox when the panel needs it.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'PhoneBox, a free program from another developer. HubMods installs it with one click, from its page on GitHub.' }],
    link: { text: 'PhoneBox on GitHub', url: links.phoneBox },
  },
  dashhub: {
    title: 'DashHub in detail',
    text: 'DashHub shows cards for your music, games, Discord, lights and more. It is a program by Alexis Thierry-Bellefond, and HubMods puts it on your display.',
    groups: [
      {
        title: 'What you can set',
        rows: [
          { name: 'Cards', text: 'You choose its pages, cards and colours in DashHub.' },
          { name: 'Access', text: 'DashHub asks you once before your display may use it.' },
        ],
      },
      {
        title: 'Good to know',
        rows: [
          { text: 'HubMods starts DashHub when your display needs it.' },
          { text: 'DashHub 0.5.6 does not show the cover of a song yet, and swiping in it can lag on a Nest Hub. The DashHub tab in HubMods has three lines that make swiping smooth. Its maker has fixed both for the next version.' },
          { text: SWITCH },
        ],
      },
    ],
    needs: [{ text: 'DashHub, a free program from another developer. HubMods installs it with one click, from its page on GitHub.' }],
    link: { text: 'DashHub on GitHub', url: links.dashHub },
  },
};

// ---- the page below the film

export const details = {
  /** The app as it is, not in 3D: tests/window.mjs makes the pictures from its own files. */
  app: {
    title: 'The real app',
    text: 'No more 3D from here on. This is what HubMods looks like on your PC.',
    window: { name: 'window-deck', says: 'The HubMods window with its four tabs. Deck is open: a preview of the display with 32 keys, and next to it six layouts to choose from.' },
    recording: { name: 'deck', says: 'Recording: a key is pressed, the keys change for another app, become larger, and give way to a dim clock.', title: 'On your display', text: 'This is a recording of the page that HubMods opens there. You see a key being pressed, the keys changing with the app, a layout with bigger keys, and the dim clock for the night.' },
    others: [
      { name: 'window-display', says: 'The Display tab: use the display as an extra monitor, or as a copy of your screen.', text: 'Display: an extra monitor, or a copy of the one you have' },
      { name: 'window-panel', says: 'The Panel tab: a preview with clock, music and readings, and settings for clock and size.', text: 'Panel: clock, music and how busy your PC is, from PhoneBox' },
      { name: 'window-dashhub', says: 'The DashHub tab: a preview with clock, music, apps, a voice chat and sliders, and next to it who made DashHub.', text: 'DashHub: widgets for music, games, Discord, lights and more' },
      { name: 'window-settings', says: 'The settings: a notice at the top says that a new version of PhoneBox is available, with a button to update it.', text: 'Settings: your screens, and updates with one click' },
    ],
    note: 'Pictures of version 0.14.1, with example data. PhoneBox and DashHub are shown with the data of their public demos.',
  },
  needs: {
    title: 'What you need',
    rows: [
      { name: 'Windows', text: site.download.systems + '. If WebView2 from Microsoft is missing, HubMods shows you where to get it. It is free.' },
      { name: 'A screen', text: 'A display with Google Cast, or anything with a browser, on the same network as your PC.' },
      { name: 'For Deck', text: 'The free Stream Deck app, version 8.0, and Linux for Windows (WSL). HubMods can install Linux for you.' },
      { name: 'For Panel', text: 'PhoneBox, a free program by Ersin KOÇ. HubMods installs it with one click.' },
      { name: 'For DashHub', text: 'DashHub, a free program by Alexis Thierry-Bellefond. HubMods installs it with one click, and you allow your display in it once.' },
    ],
  },
  screens: {
    picture: 'From left to right: Echo Show 15, a laptop with Chrome, a tablet, Nest Hub Max, Lenovo Smart Display 8, Nest Hub, Echo Show 5 and a phone. Each shows another page of HubMods: many keys or large ones, dials, the panel, or a Windows screen.',
    title: 'Which screens work',
    text: 'HubMods is new. So far it has been tested on two screens: a Nest Hub (2nd gen) and a PC with Chrome. Most others should work, but nobody has tried them yet.',
    head: ['Screen', 'How it opens', 'State'],
    /** From docs/SCREENS.md. "Tested" only if it was the real device. */
    rows: [
      { name: 'Nest Hub (2nd gen)', how: 'By itself', state: 'Tested', sure: true },
      { name: 'Chrome on a Windows PC', how: 'In its browser', state: 'Tested', sure: true },
      { name: 'Nest Hub (1st gen), Nest Hub Max, Lenovo Smart Display 8', how: 'By itself', state: 'Should work' },
      { name: 'Echo Show 5, 8, 10, 15 and 21', how: 'In its browser', state: 'Should work' },
      { name: 'Tablets and phones', how: 'In their browser', state: 'Should work' },
      { name: 'Echo Show 8 and 11 of 2025', how: 'In its browser', state: 'Unclear' },
      { name: 'TVs with Google Cast', how: 'By itself', state: 'Should show it, but has no touch' },
    ] as { name: string; how: string; state: string; sure?: boolean }[],
    note: '“By itself” means: you choose the display in HubMods once, and it opens there. In a browser, you type in the address that HubMods shows you, and allow it on your PC.',
  },
  questions: {
    title: 'Questions',
    groups: [
      {
        title: 'About HubMods',
        rows: [
          { ask: 'Does HubMods cost anything?', answer: 'No. HubMods is free and open source, under the MIT License. You can use it at home and at work.' },
          { ask: 'Why does Windows warn me about the installer?', answer: 'Because it is not signed yet. Choose “More info”, then “Run anyway”.' },
          { ask: 'Do I have to keep its window open?', answer: 'No. You can close it, and your display keeps running. HubMods is then next to the clock of Windows. There you can also switch between Deck, Display, Panel and DashHub.' },
          { ask: 'What happens when my PC sleeps?', answer: 'Your display goes back to its own clock. When you are back at your PC, it shows HubMods again.' },
          { ask: 'How do I get new versions?', answer: 'HubMods tells you when there is a new version of itself, PhoneBox or DashHub, and installs it when you click “Update”. You can turn that off. Version 0.12.2 and older cannot do that yet: download the new one here.' },
          { ask: 'Do I need PhoneBox and DashHub?', answer: 'Only for the tabs Panel and DashHub. They are programs from other developers, and HubMods installs one only if you click its button.' },
          { ask: 'Who can use my deck?', answer: 'Only the display you chose, this PC, and browsers that you allowed after comparing a number. Anyone who can touch the display can press its keys.' },
          { ask: 'What does HubMods send out?', answer: 'There is no account, no advertising and no tracking. Pictures and touches stay in your home network. Only a Google display loads a small page and a script from the internet, to open HubMods. Twice a day, HubMods asks GitHub for new versions, if you want that. PhoneBox and DashHub may load things such as the weather.' },
          { ask: 'Does the second screen have sound?', answer: 'No. It is good for tools and lists, not for films or games.' },
          { ask: 'Can it use two displays at once?', answer: 'HubMods opens itself on one Google display at a time. On other screens, you can open it in the browser.' },
        ],
      },
      {
        title: 'If something does not work',
        rows: [
          { ask: 'HubMods does not find my display', answer: 'Is it on, and in the same network as your PC? A guest network does not work.' },
          { ask: 'My display is on, but HubMods cannot reach it', answer: 'Sometimes a display lets nobody connect any more, until it is started anew. Unplug it for ten seconds, then plug it in again. HubMods comes back by itself.' },
          { ask: 'HubMods finds the display, but nothing happens on it', answer: 'The Windows Firewall may be blocking it. Allow HubMods there, for private and public networks.' },
          { ask: 'The deck is empty', answer: 'The keys come from the Stream Deck app, so it has to be running. It looks for the deck every 30 seconds.' },
          { ask: 'The keys do not change with my app', answer: 'Close the window of the Stream Deck app. As long as it is open, the keys stay the same.' },
          { ask: 'Nothing happens in Windows when I touch the display', answer: 'Turn on “Touches control Windows” in the Display tab.' },
          { ask: 'The panel says it is waiting for PhoneBox', answer: 'PhoneBox is closed. Start it in the Panel tab.' },
          { ask: 'DashHub says that my display has no access yet', answer: 'DashHub asks you before a new screen may use it. Open DashHub, go to Settings, then Devices, and allow the address that your display shows.' },
          { ask: 'Swiping in DashHub lags on my Nest Hub', answer: 'Click “Copy the lines” in the DashHub tab, and paste them in DashHub under Settings, Appearance, Custom CSS.' },
        ],
      },
    ],
  },
  notes: {
    title: 'What is new',
    /** From the history of the app, newest first. */
    rows: [
      { name: '0.14', text: 'HubMods tells you about new versions of itself, PhoneBox and DashHub, and installs them with one click. If a display is on but lets nobody connect, it says what helps.' },
      { name: '0.13', text: 'DashHub as a fourth choice for your display. PhoneBox and DashHub can be installed with one click. Your display is free again when the PC sleeps or shuts down. HubMods is open source.' },
      { name: '0.12', text: 'Your display draws the panel itself, so swiping is smooth. The preview in the window sleeps and wakes with the display.' },
      { name: '0.11', text: 'The settings show what HubMods uses on your display and on your PC.' },
      { name: '0.10', text: 'A simpler window: two questions at the start, and one button in each tab. The panel has a 12-hour or 24-hour clock.' },
      { name: '0.9', text: 'Ready-made keys for nine more apps: Word, Excel, PowerPoint, Outlook, Zoom, Figma, Cinema 4D, Firefox and Antigravity.' },
      { name: '0.8', text: 'The Panel: clock, weather, music and how busy your PC is.' },
      { name: '0.7', text: 'Videos on the display play as real video.' },
    ],
    current: 'Version 0.14.2 is from 29 December 2026.',
  },
  small: 'HubMods is an unofficial, personal project. It is not made, approved or supported by Elgato, Google, Amazon or Microsoft. Stream Deck, Nest Hub, Echo Show and Windows are trademarks of their owners. PhoneBox and DashHub are programs from other developers, and not a part of HubMods.',
  owner: 'Hardik Rathod',
} as const;

/** Under the large button, for the device the visitor uses. */
export const devices = {
  windows11: 'This PC has Windows 11. That works.',
  windows10: 'This PC has Windows 10. That works.',
  windows: 'For your Windows PC.',
  old: 'This Windows is too old for HubMods. It needs Windows 11, or Windows 10 version 2004 or later.',
  other: 'HubMods only runs on Windows 10 and 11, not on this computer.',
  phone: 'You install HubMods on your Windows PC, not here.',
  send: 'Send to my PC',
  copy: 'Copy link',
  copied: 'Link copied',
  failed: 'Copy it from the address bar',
} as const;
