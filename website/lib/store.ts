// What changes now and then, for the parts made with React. What changes with every picture is in
// `live`, which React does not see.
import { create } from 'zustand';
import type { HubPicture, MonitorPicture } from '@/experience/chapters';
import type { Hands } from '@/experience/hands';
import type { App } from '@/interface/data';

/** front: how many times another app came to the front in this chapter.
 *  warm: everything is loaded, and what comes later is drawn once, unseen. The first drawing takes
 *  the browser up to 0.2 seconds, which would be a jerk in the middle of a scroll. */
type State = { chapter: number; beat: number; front: number; reading: boolean; page: boolean; said: string; loaded: number; ready: boolean; warm: boolean; failed: boolean; slow: boolean; touring: boolean; theme: 'light' | 'dark'; picked: App | null; used: boolean; using: boolean; sound: boolean; layout: 'keys' | 'large' | 'dials' | 'xl'; tab: 'deck' | 'display' | 'panel' | 'dashhub' };
export const useStore = create<State>(() => ({ chapter: 0, beat: 0, front: 0, reading: true, page: false, said: '', loaded: 0, ready: false, warm: false, failed: false, slow: false, touring: false, theme: 'light', picked: null, used: false, using: false, sound: false, layout: 'keys', tab: 'deck' }));

export const live = {
  /** How far the film is scrolled, 0 to 1. */
  progress: 0,
  /** The chapter a click leads to, or -1: its pictures are loaded first. */
  goal: -1,
  /** How far the line of Before / After was moved by hand, in parts of the width. */
  moved: 0,
  /** The power of the two screens, which wake when everything is loaded. */
  power: { hub: 0, monitor: 0 },
  /** What the two screens show now, and where the window of the chapter "Display" is on the monitor. */
  shown: { hub: 'deck-browser' as HubPicture, monitor: 'app' as MonitorPicture, window: null as [number, number] | null },
  /** Moves the windows of the hub, also those on the monitor. Places are in points of the monitor. */
  carry: null as { lift: (x: number, y: number) => void; move: (x: number, y: number) => void; drop: () => void; press: (x: number, y: number) => void; home: () => void } | null,
  /** Places the words about the devices: how clearly each is seen, and where it stands. */
  words: null as ((seen: number[], where: (i: number) => [number, number]) => void) | null,
  /** Shows how busy the PC is, 0 to 1, as numbers beside the hub. */
  load: null as ((load: number) => void) | null,
  /** Tells what lies under a point of the window, and moves the window of the chapter "Display". */
  hands: null as Hands | null,
  /** Places the marks on the things that can be touched: where each is, or null if it is not in the picture. */
  marks: null as ((where: Record<string, [number, number] | null>) => void) | null,
  /** The line that shows how far the film is. */
  bar: null as HTMLElement | null,
  /** The page on the hub, laid on the glass by the stage. */
  page: null as HTMLElement | null,
  /** 0 is the light mode: the sun shines. 1 is the dark mode: the lamps are on. */
  dark: 0,
  /** Asks for a new picture. */
  draw: () => {},
};
