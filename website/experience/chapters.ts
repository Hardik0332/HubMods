// The whole story. To change it, change this file: how long each chapter is, where the camera
// rests, how the light is and what the two screens show.
//
// `at` counts within a chapter, from 0 (it begins) to 1 (the next one begins).
import type { ChapterId } from '@/content/site';

type Three = [number, number, number];

/** A free view: from `eye` to `look`. `wide` metres have to fit into the picture across. With `along`,
 *  the camera passes along the devices on the sideboard while the chapter rests, from right to left, as
 *  far as they do not fit into the picture. It is the part of the picture's width that is free for them. */
export type Free = { eye: Three; look: Three; fov?: number; wide?: number; shift?: [number, number]; along?: number };
/** A view of the hub: its picture fills `fill` of the width, but at most `high` of the height.
 *  `yaw` and `pitch` are degrees away from looking at it squarely. */
export type Close = { fill: number; high?: number; yaw?: number; pitch?: number; fov?: number; shift?: [number, number] };
/** `shift` moves the picture by parts of the screen, right and up, without tilting anything. */
export type View = Free | Close;

/** [colour, strength]. sky: the room, key: the sun, glow: every lamp on the wall and the desk,
 *  inside: the light in the PC, mirror: the room that things mirror, wall: its paint. screens: how much of the
 *  pictures' light falls on the desk, monitor: how bright the monitor is, as with its own setting. lift: how much a bright room lights its dark corners. shape: how much the sun shines through a window,
 *  rays: how well its rays can be seen in the air.
 *  turn: how far the room that is mirrored is turned, in degrees. */
export type Light = { sky: [string, number]; key: [string, number]; glow: [string, number]; inside: [string, number]; mirror: [string, number]; wall: [string, number]; screens: number; monitor: number; lift: number; shape: number; rays: number; turn: number };
/** Light mode: the sun shines in, and the lamps are off. Dark mode: it is evening, and they are on. */
export type Lights = { day: Light; evening: Light };

const DAY: Light = { sky: ['#c3d9f8', 0.42], key: ['#ffd5a0', 3.2], glow: ['#ffb45c', 0], inside: ['#ffd6a6', 0.4], mirror: ['#ffffff', 0.9], wall: ['#ffffff', 1], screens: 0.3, monitor: 0.7, lift: 0.095, shape: 1, rays: 1, turn: 0 };
const EVENING: Light = { sky: ['#b4cbf0', 0.4], key: ['#b3cdf5', 0.8], glow: ['#ffb675', 2.5], inside: ['#ffae5c', 1.15], mirror: ['#d3e0f8', 0.85], wall: ['#c9c2bb', 0.8], screens: 1.7, monitor: 0.62, lift: 0.05, shape: 1, rays: 0.38, turn: 30 };
const WIDE: Lights = { day: DAY, evening: EVENING };
/** The first light, before it moves over the desk. */
const FIRST: Lights = { day: { ...DAY, turn: -40, rays: 1.6 }, evening: { ...EVENING, rays: 0.68 } };
/** Close to the hub, the room steps back a little. */
const CLOSE: Lights = {
  day: { ...DAY, sky: ['#e3eaf4', 0.6], key: ['#ffecd2', 1.25], screens: 0.6, rays: 0.35, mirror: ['#ffffff', 1.3], turn: 100 },
  evening: { ...EVENING, sky: ['#cbcdd2', 0.36], key: ['#d3dae8', 0.5], glow: ['#ffb468', 1.9], mirror: ['#ffe0c2', 1.05], screens: 2.6, turn: 100 },
};
/** The PC at work is seen best when a little less falls on it from outside. */
const WORK: Lights = { day: { ...CLOSE.day, sky: ['#e3eaf4', 0.55], key: ['#ffecd2', 1.1] }, evening: { ...CLOSE.evening, sky: ['#cbcdd2', 0.32], key: ['#d3dae8', 0.42], glow: ['#ffb468', 1.75] } };

/** The sideboard has fewer lamps of its own, and white things in the full sun. */
const ROW: Lights = {
  day: { ...DAY, key: ['#ffe6c4', 1.75], turn: 100 },
  evening: { ...EVENING, sky: ['#d2ceca', 0.42], key: ['#ece2d4', 0.52], glow: ['#ffb468', 3], mirror: ['#ffdcb8', 0.95], screens: 2.3, turn: 100 },
};

export type HubPicture = 'deck-browser' | 'deck-code' | 'deck-document' | 'display-empty' | 'display' | 'panel' | 'panel-ways' | 'dashhub' | 'idle';
export type MonitorPicture = 'app' | 'browser' | 'code' | 'document' | 'desktop' | 'before';

export type Chapter = {
  id: ChapterId;
  /** Screen heights to scroll. On phones all are shorter by the same part. */
  length: number;
  view: View;
  /** The same for windows that are taller than 5 to 4. */
  tall: View;
  /** And for low windows, where the text stands on the left. Without it, `view` is used. */
  flat?: View;
  light: Lights;
  /** How wide the lens is open, in millimetres. The wider, the softer is what lies away from the hub. */
  lens?: number;
  /** Where the text stands: on the wall above the desk, or beside the hub. */
  stands: 'top' | 'left' | 'right';
  /** Between these the camera nearly stands still. */
  rest?: [number, number];
  /** While these last, the text can be read. */
  text?: [number, number];
  hub?: [at: number, picture: HubPicture][];
  monitor?: [at: number, picture: MonitorPicture][];
  /** When each beat of the text begins. */
  beats?: number[];
  /** The moments that show the chapter without movement, one for each beat: from when, and which.
   *  For less motion, and as pictures where there is no 3D. Without them, where the chapter rests. */
  stills?: [from: number, at: number][];
};

const ARRIVAL: Free = { eye: [0, 0.52, 2.25], look: [0, 0.425, 0], wide: 1.9, shift: [0, -0.035] };
const ARRIVAL_TALL: Free = { eye: [0, 0.6, 2.4], look: [0, 0.23, 0], fov: 34, wide: 1.22, shift: [0, -0.17] };
const ARRIVAL_FLAT: Free = { eye: [0, 0.46, 2.05], look: [0, 0.33, 0], wide: 1.9, shift: [0.19, -0.02] };
const SQUARE: Close = { fill: 0.5, high: 0.62, shift: [0.18, -0.02] };
const SQUARE_TALL: Close = { fill: 0.88, shift: [0, 0.13] };

/** The start: close to the hub, with the desk and the wall behind it. */
const START: Close = { fill: 0.342, high: 0.54, yaw: -35, pitch: -2, fov: 53, shift: [0.138, 0.012] };
const START_TALL: Close = { fill: 0.78, yaw: -19, pitch: -2, fov: 40, shift: [0.015, 0.2] };

export const chapters: Chapter[] = [
  {
    id: 'arrival', length: 120, stands: 'left', light: FIRST, lens: 1.7, rest: [0, 0.5], text: [0, 0.62],
    view: START, tall: START_TALL,
    hub: [[0, 'deck-browser']], monitor: [[0, 'app']],
  },
  {
    id: 'setup', length: 130, stands: 'top', light: WIDE, lens: 3.5,
    view: { eye: [0.93, 0.72, 1.6], look: [-0.073, 0.181, -0.02], wide: 1.69, shift: [0, -0.133] },
    tall: { eye: [0.82, 0.74, 1.48], look: [-0.112, 0.16, 0], wide: 1.23, shift: [0, -0.116] },
    flat: { eye: [1.02, 0.5, 1.42], look: [-0.06, 0.2, -0.02], wide: 1.6, shift: [0.17, -0.04] },
  },
  {
    id: 'compare', length: 200, stands: 'top', light: WIDE, rest: [0.3, 0.8], text: [0.2, 0.86],
    view: { eye: [0, 0.44, 1.8], look: [0, 0.365, 0], wide: 1.4 },
    tall: { eye: [0, 0.5, 1.9], look: [0, 0.2, 0], wide: 0.62, shift: [0, -0.08] },
    flat: { eye: [0, 0.42, 1.7], look: [0, 0.27, 0], wide: 1.5, shift: [0.19, -0.02] },
    stills: [[0, 0.24], [0.3, 0.54]],
    hub: [[0.86, 'deck-code']], monitor: [[0.86, 'code']],
  },
  {
    id: 'dive', length: 180, stands: 'left', light: CLOSE, lens: 9, rest: [0.78, 1],
    view: { fill: 0.6, high: 0.66 }, tall: { fill: 0.92 },
  },
  {
    id: 'tabs', length: 80, stands: 'left', light: CLOSE, lens: 9, rest: [0.3, 0.8], text: [0.16, 0.86],
    view: SQUARE, tall: { ...SQUARE_TALL, shift: [0, 0.168] }, // four parts stand below it
  },
  {
    id: 'deck', length: 280, stands: 'left', light: CLOSE, lens: 8, rest: [0.15, 0.88], text: [0.08, 0.92], beats: [0, 0.34, 0.585],
    stills: [[0, 0.33], [0.34, 0.555], [0.585, 0.7]],
    view: { fill: 0.37, high: 0.5, yaw: -17, pitch: -3, shift: [0.17, -0.16] },
    tall: { fill: 0.84, yaw: -14, pitch: -1, shift: [0, 0.08] },
    monitor: [[0.435, 'browser'], [0.71, 'document']],
  },
  {
    id: 'display', length: 260, stands: 'left', light: CLOSE, lens: 5, rest: [0.13, 0.86], text: [0.08, 0.92], beats: [0, 0.38, 0.65],
    stills: [[0, 0.37], [0.38, 0.625], [0.65, 0.76]],
    view: { fill: 0.35, high: 0.5, yaw: 5, pitch: -2, shift: [0.17, -0.17] },
    tall: { fill: 0.84, shift: [0, 0.125] },
    hub: [[0.29, 'display-empty'], [0.63, 'display']],
    monitor: [[0.2, 'desktop']],
  },
  {
    id: 'panel', length: 260, stands: 'right', light: WORK, lens: 7, rest: [0.13, 0.86], text: [0.08, 0.92], beats: [0, 0.37, 0.65],
    stills: [[0, 0.345], [0.37, 0.56], [0.65, 0.82]],
    view: { fill: 0.29, high: 0.46, yaw: 38, pitch: -4, fov: 36, shift: [-0.06, -0.1] },
    tall: { fill: 0.78, yaw: 22, pitch: -3, shift: [0.03, 0.12] },
    hub: [[0.27, 'panel'], [0.95, 'panel-ways']], // the buttons come back when the panel lies in the glass again
    monitor: [[0.02, 'code']],
  },
  {
    id: 'dashhub', length: 200, stands: 'left', light: CLOSE, lens: 7, rest: [0.2, 0.82], text: [0.14, 0.9],
    stills: [[0, 0.56]],
    view: { fill: 0.36, high: 0.5, yaw: -21, pitch: -4, shift: [0.17, -0.13] },
    tall: { fill: 0.84, yaw: -12, pitch: -2, shift: [0, 0.12] },
    hub: [[0.34, 'dashhub']], monitor: [[0.04, 'desktop']],
  },
  {
    id: 'try', length: 100, stands: 'left', light: CLOSE, lens: 9, rest: [0.25, 0.8], text: [0.16, 0.86],
    view: SQUARE, tall: SQUARE_TALL,
    hub: [[0.03, 'deck-browser']], monitor: [[0.03, 'browser']],
  },
  {
    id: 'anywhere', length: 280, stands: 'top', light: ROW, lens: 14, rest: [0.24, 0.84], text: [0.16, 0.89],
    stills: [[0, 0.3], [0.4, 0.54], [0.66, 0.8]],
    view: { eye: [0, 0.36, 1.3], look: [0, 0.1, -0.21], wide: 1.12, shift: [0, -0.115], along: 1 },
    tall: { eye: [0, 0.42, 1.5], look: [0, 0.08, -0.21], wide: 0.56, shift: [0, -0.1], along: 1 },
    flat: { eye: [0, 0.36, 1.42], look: [0, 0.1, -0.21], wide: 1.7, shift: [0.2, -0.03], along: 0.6 },
  },
  {
    id: 'how', length: 190, stands: 'top', light: WIDE, lens: 3.5, rest: [0.42, 0.8], text: [0.36, 0.86],     view: { eye: [0.5, 0.5, 1.62], look: [-0.24, 0.16, -0.02], wide: 1.95, shift: [0, -0.2] },
    tall: { eye: [0.35, 0.55, 1.7], look: [-0.24, 0.16, 0], wide: 0.8, shift: [0, -0.22] },
    flat: { eye: [0.46, 0.46, 1.5], look: [-0.2, 0.19, -0.02], wide: 1.9, shift: [0.17, -0.04] },
    hub: [[0.1, 'deck-browser']], monitor: [[0.1, 'app']],
  },
  {
    id: 'download', length: 130, stands: 'top', light: WIDE, lens: 8, rest: [0.4, 1], text: [0.34, 1.6],
    view: ARRIVAL, tall: ARRIVAL_TALL, flat: ARRIVAL_FLAT,
  },
];

/** Before / After: what the left side of the line shows, and when the line moves from right to left. */
export const compare = {
  light: { day: { ...DAY, sky: ['#dde2e7', 0.86], key: ['#eef1f4', 0.2], inside: ['#ffd6a6', 0.08], screens: 0, mirror: ['#ffffff', 0.8], wall: ['#d3d6d9', 0.8], shape: 0, rays: 0 }, evening: { ...EVENING, sky: ['#b9c2cf', 0.5], key: ['#c9d2df', 0.14], glow: ['#ffb05c', 0], inside: ['#ffae5c', 0.1], mirror: ['#d5dce6', 0.5], screens: 0.7, shape: 0 } } as Lights,
  hub: 'idle' as HubPicture,
  monitor: 'before' as MonitorPicture,
  /** The old state fades in, before the line comes. */
  arrives: [0.02, 0.2] as const,
  line: [[0.26, 1], [0.44, 0.5], [0.64, 0.5], [0.82, 0]] as [number, number][],
  /** Here it can be moved by hand. */
  hand: [0.4, 0.68] as const,
};

/** How busy the PC is, 0 to 1: fans, glow and readings follow. In the chapter "panel". */
export const load: [number, number][] = [[0.36, 0], [0.5, 1], [0.62, 1], [0.76, 0]];

/** The devices on the sideboard, in the chapter "anywhere": when the camera passes along them, when the
 *  first one wakes and how long after it each of the next, and when the words about them go. */
export const row = { slides: [0.28, 0.82], wakes: 0.13, each: 0.056, long: 0.05, ends: [0.87, 0.92] } as const;

/** The tours of the tabs. All times are parts of the chapter with the same name. */
export const tour = {
  deck: {
    /** The keys rise out of the glass, one after the other. */
    rise: [0.16, 0.3],
    /** A finger presses one key, and the browser opens on the monitor (see `monitor` above). */
    touch: [0.345, 0.56],
    press: [0.39, 0.412, 0.46, 0.5],
    /** Another app is in front, and the keys turn over to its keys. */
    turns: [
      { at: [0.585, 0.69], to: 'deck-browser' },
      { at: [0.76, 0.865], to: 'deck-document' },
    ] as { at: [number, number]; to: HubPicture }[],
  },
  display: {
    /** The keys flow together to one surface, which sinks back into the glass. */
    melt: [0.14, 0.3],
    settle: [0.3, 0.36],
    /** A window comes to the monitor, is dragged over its lower edge, and arrives on the hub. */
    window: [0.24, 0.3],
    drag: [0.41, 0.59],
    /** A finger ticks a task. */
    touch: [0.655, 0.775],
    tick: 0.7,
  },
  panel: {
    /** The surface comes apart into the readings, which stay a little above the glass. */
    split: [0.14, 0.31],
    settle: [0.86, 0.94],
  },
  dashhub: {
    /** The parts of the panel change places and become the cards. */
    split: [0.14, 0.42],
    settle: [0.86, 0.94],
  },
  /** Here the picture on the hub is a real page that can be touched. */
  page: { tabs: [0.3, 0.78], try: [0.26, 0.8] } as Partial<Record<ChapterId, [number, number]>>,
};

/** Play tour: how fast it runs, in hundredths of a screen height a second. The same everywhere. */
export const pace = 22;
