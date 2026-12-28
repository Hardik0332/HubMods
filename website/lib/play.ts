// What the visitor does with the things on the desk. The page and the 3D both change it, and the 3D
// (Stage.tsx) moves everything softly to where it belongs. Nothing here is sent anywhere.
import { chapters, type HubPicture, type MonitorPicture } from '@/experience/chapters';
import { total } from '@/experience/journey';
import type { App, Key } from '@/interface/data';
import { hear, hearVolume } from './sound';
import { live, useStore } from './store';

/** A picture that gives way to another one. null: what the story shows here. */
export type Slot = { from: string | null; to: string | null; mix: number };
const slot = (): Slot => ({ from: null, to: null, mix: 1 });

export const play = {
  /** Looking around: how far the camera is turned about what it looks at, in radians, and where it wants to be. */
  turn: { x: 0, y: 0, toX: 0, toY: 0, held: false, since: 0 },
  hub: slot(), monitor: slot(), row: new Map<string, Slot>(),
  /** Pictures that are needed at once, whatever the chapter. */
  wants: [] as string[],
  /** Where in the film the visitor chose something. Scrolling on gives the story back. */
  at: -1,
  /** The work of the PC, 0 to 1. held: a slider says how much. until: when it is done by itself. */
  work: { now: 0, to: 0, held: false, until: 0 },
  /** How busy the PC is right now, by the story or by hand. */
  busy: 0,
  /** Lamps that were switched by hand: on or off, and how far they are. */
  lamps: new Map<string, { on: boolean; t: number }>(),
  /** A finger on the glass of the hub, in its points, and the key below it. */
  touch: null as { x: number; y: number; key: number; t: number } | null,
  /** The window in the chapter "Display", in points of the monitor. The hub lies below its lower edge. */
  window: null as { x: number; y: number; toX: number; toY: number; held: boolean; mix: number } | null,
  /** The hub is used where it stands: its real page lies on the glass. 0 to 1. */
  page: { now: 0, to: 0 },
  /** The window was dragged onto the hub by hand. */
  landed: false,
  /** The camera steps back, so that both screens are seen: 0 to 1. */
  back: { now: 0, to: 0 },
  /** What the monitor says for a moment. */
  note: { title: '', keys: [] as string[], level: -1, t: 9, fresh: false },
  /** The hub goes out and on again. */
  blink: 1,
  volume: 42,
};

const change = (each: Slot, to: string | null) => { if (each.to === to) return; each.from = each.mix > 0.5 ? each.to : each.from; each.to = to; each.mix = 0; };
let quiet = 0;
/** Says in the page what happened. */
export function tell(said: string) {
  useStore.setState({ said });
  clearTimeout(quiet);
  quiet = window.setTimeout(() => useStore.setState({ said: '' }), 3200);
}
/** Shows a small message on the monitor, as Windows does when the volume changes. */
export function note(title: string, keys: string[] = [], level = -1) { Object.assign(play.note, { title, keys, level, t: 0, fresh: true }); live.draw(); }

export function choose({ hub, monitor }: { hub?: HubPicture; monitor?: MonitorPicture }) {
  if (hub) { play.wants.push(`hub-${hub}`); change(play.hub, hub); }
  if (monitor) { play.wants.push(`monitor-${monitor}`); change(play.monitor, monitor); }
  play.at = live.progress;
  live.draw();
}
/** Another app comes to the front, and the keys follow it. */
export function openApp(app: App, keys = true) {
  useStore.setState({ picked: app });
  hear('turn');
  tell({ browser: 'The browser is in front', code: 'The code editor is in front', document: 'The document is in front' }[app]);
  choose({ monitor: app, ...(keys ? { hub: `deck-${app}` as HubPicture } : {}) });
}
export function chooseRow(id: string, picture: string) {
  const each = play.row.get(id) ?? slot();
  play.row.set(id, each);
  play.wants.push(picture);
  change(each, picture);
  hear('tap');
  live.draw();
}
/** Gives everything back to the story. */
export function letGo() {
  change(play.hub, null);
  change(play.monitor, null);
  for (const each of play.row.values()) change(each, null);
  play.window = null;
  play.landed = false;
  play.back.to = 0;
  play.page.to = 0;
  play.at = -1;
  Object.assign(play.work, { to: 0, held: false });
  if (useStore.getState().picked || useStore.getState().using) useStore.setState({ picked: null, using: false });
}
/** The visitor scrolled on, about half a screen from where something was chosen. */
export const movedOn = () => play.at >= 0 && Math.abs(live.progress - play.at) * total > 45;
useStore.subscribe((now, before) => { if (now.chapter !== before.chapter) { letGo(); if (now.said && now.said === before.said) useStore.setState({ said: '' }); } });

/** What a key does, on the monitor and in words. */
export function pressKey(key: Key) {
  if (key.opens) { openApp(key.opens); note(key.label, ['opened']); return tell(`${key.label} comes to the front, and the keys follow`); }
  const louder = { 'Vol +': 6, 'Vol -': -6 }[key.label];
  if (louder) play.volume = Math.min(100, Math.max(0, play.volume + louder));
  if (louder) hearVolume(play.volume / 100);
  if (louder) note('Volume', [`${play.volume} %`], play.volume / 100);
  else note(key.label, key.sends?.split(' + ') ?? []);
  tell(louder ? `Volume ${play.volume} %` : key.sends ? `${key.label}: your PC gets ${key.sends}` : key.label);
}
/** Lays the real page on the hub, with what the hub shows now. */
export function useHub() {
  if (play.page.to) return;
  const { hub } = live.shown;
  const tab = hub.startsWith('panel') ? 'panel' : hub.startsWith('display') ? 'display' : 'deck';
  useStore.setState({ using: true, used: true, tab });
  if (tab === 'panel') choose({ hub: 'panel-ways' });
  play.page.to = 1;
  play.at = live.progress;
  live.draw();
}
export const LAMP: Record<string, string> = { strips: 'light strips', bulb_glow_1: 'bulb', bulb_glow_2: 'bulb', tiles_glow_left: 'light panels', sign_glow: 'sign', globe_glow: 'round lamp', lamp_light: 'desk lamp' };
export function switchLamp(name: string, on: boolean) {
  tell(`The ${LAMP[name]} ${/s$/.test(LAMP[name]) ? 'are' : 'is'} ${on ? 'on' : 'off'}`);
  play.lamps.set(name, { on, t: 0 });
  hear(on ? 'on' : 'off');
  live.draw();
}
export function givePcWork() {
  Object.assign(play.work, { to: 1, held: false, until: performance.now() + 5200 });
  hear('key');
  note('Your PC gets to work');
  tell('The fans speed up');
  live.draw();
}
/** Puts the window on the monitor, for the visitor to drag. */
export function offerWindow() {
  play.wants.push('hub-display-empty', 'monitor-desktop', 'window', 'window-held');
  const y = innerWidth < innerHeight ? 800 : 640; // an upright window sees less of the monitor
  play.window = { x: 1720 - 370, y, toX: 1720 - 370, toY: y, held: false, mix: 0 };
  play.back.to = 1;
  hear('pick');
  play.at = live.progress;
  tell('Take the window and drag it down to the display');
  live.draw();
}
/** share: 0 to 1. */
export function setWork(share: number) { play.at = live.progress; Object.assign(play.work, { to: share, held: true }); live.draw(); }
/** The three steps of the chapter "How it works". */
let shown = 0;
export function doStep(step: number) {
  hear(step === 1 ? 'found' : 'tap');
  if (step === 0) { choose({ monitor: 'app' }); note('HubMods is installed', ['0.12.2']); tell('HubMods is on your PC'); }
  if (step === 1) { play.blink = 0; choose({ hub: 'deck-browser' }); note('Nest Hub found', ['connected']); tell('HubMods opens on your screen'); }
  if (step === 2) {
    const [hub, name] = ([['display', 'Display'], ['panel-ways', 'Panel'], ['deck-browser', 'Deck']] as const)[shown++ % 3];
    choose({ hub });
    note(`Now on your screen: ${name}`);
    tell(`Your screen shows ${name}`);
  }
}
export const chapterNow = () => chapters[useStore.getState().chapter].id;
