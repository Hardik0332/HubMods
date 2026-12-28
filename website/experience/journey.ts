// Turns one number, how far the page is scrolled, into everything the scene needs. It remembers
// nothing, so scrolling back plays everything backwards.
import * as THREE from 'three';
import { chapters, compare, load, row, tour, type Close, type HubPicture, type Light, type Lights, type MonitorPicture, type View } from './chapters.ts'; // with its ending, so that the tests can read it too
import { PRESSED, keyAt, taskAt, WINDOW, WINDOW_EDGE } from '../interface/data.ts';
import type { Tiles } from './tiles.ts';
import { ENDS, ROW, SIDE } from './row.js';

/** All chapters together, in hundredths of a screen height. */
export const total = chapters.reduce((sum, { length }) => sum + length, 0);
let begun = 0;
/** Each chapter's share of the way, 0 to 1. */
export const spans = chapters.map(({ length }) => {
  const from = begun / total;
  begun += length;
  return { from, to: begun / total, size: length / total };
});
const REST: [number, number] = [1 / 3, 2 / 3];
const DRIFT = 0.01; // how far the camera moves while it rests, as a share of the way to the next view

export const smooth = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
const inside = (from: number, to: number, x: number) => Math.min(1, Math.max(0, (x - from) / (to - from || 1e-9)));

export function chapterAt(progress: number) {
  const index = Math.max(0, spans.findIndex(({ to }, i) => progress < to || i === spans.length - 1));
  return { index, at: (progress - spans[index].from) / spans[index].size };
}
/** Where a chapter can be read best. */
export function restOf(index: number) {
  const [from, to] = chapters[index].rest ?? REST;
  const at = index === 0 ? 0 : index === chapters.length - 1 ? 1 : (from + to) / 2;
  return spans[index].from + spans[index].size * at;
}
const place = (index: number, at: number) => spans[index].from + spans[index].size * at;
const indexOf = (id: string) => chapters.findIndex((each) => each.id === id);
const ANYWHERE = indexOf('anywhere');

/** The moments that stand still: for less motion, and as pictures where there is no 3D. */
export const stills = chapters.flatMap(({ id, stills: all }, index) => (all ?? [[0, (restOf(index) - spans[index].from) / spans[index].size]]).map(([from, at], k) => ({ key: k ? `${id}-${k + 1}` : id, index, from, progress: spans[index].from + spans[index].size * at })));
export function stillAt(progress: number) {
  const { index, at } = chapterAt(progress);
  return stills.findLast((each) => each.index === index && at >= each.from) ?? stills.find((each) => each.index === index)!;
}

/** 0 is the view of the first chapter, 1 that of the second ... Slow while a chapter rests. */
export function viewAt(progress: number) {
  const rests = chapters.map(({ rest = REST }, i) => [place(i, rest[0]), place(i, rest[1])]);
  for (let i = 0; i < chapters.length; i++) {
    const [from, to] = rests[i];
    const slope = (2 * DRIFT) / Math.max(to - from, 1e-6);
    const [low, high] = [i === 0 ? 0 : -DRIFT, i === chapters.length - 1 ? 0 : DRIFT];
    if (progress <= to || i === chapters.length - 1) return i + low + (high - low) * inside(from, to, progress);
    const next = rests[i + 1][0];
    if (progress < next) {
      // Leaves as slowly as it rested, and arrives just as slowly.
      const [s, long] = [(progress - to) / (next - to), next - to];
      return i + DRIFT + (1 - 2 * DRIFT) * smooth(s) + Math.min(slope * long, 0.2) * (s - smooth(s));
    }
  }
  return chapters.length - 1;
}

/** A value that is given at some places and moves softly between them. */
function along(points: readonly (readonly [number, number])[], x: number) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [[a, from], [b, to]] = [points[i - 1], points[i]];
    if (x < b) return from + (to - from) * smooth(inside(a, b, x));
  }
  return points[points.length - 1][1];
}

// ---- pictures on the screens

type Shown<T> = { now: T; next: T; mix: number };
const FADE = 0.05; // as a share of a chapter of 200
function track<T extends string>(kind: 'hub' | 'monitor') {
  return chapters.flatMap((chapter, i) => (chapter[kind] ?? []).map(([at, picture]) => ({ from: place(i, at), picture: picture as unknown as T })));
}
const [hubs, monitors] = [track<HubPicture>('hub'), track<MonitorPicture>('monitor')];
function shown<T>(all: { from: number; picture: T }[], progress: number): Shown<T> {
  let i = all.length - 1;
  while (i > 0 && all[i].from > progress) i--;
  const long = (FADE * 200) / total;
  return { now: all[Math.max(0, i - 1)].picture, next: all[i].picture, mix: i === 0 ? 1 : smooth(inside(all[i].from, all[i].from + long, progress)) };
}

// ---- light

export type Lamps = { sky: THREE.Color; key: THREE.Color; glow: THREE.Color; inside: THREE.Color; mirror: THREE.Color; wall: THREE.Color; screens: number; monitor: number; lift: number; shape: number; rays: number; turn: number; on: number };
const lamps = (light: Light): Lamps => ({
  sky: new THREE.Color(light.sky[0]).multiplyScalar(light.sky[1]),
  key: new THREE.Color(light.key[0]).multiplyScalar(light.key[1]),
  glow: new THREE.Color(light.glow[0]).multiplyScalar(light.glow[1]),
  inside: new THREE.Color(light.inside[0]).multiplyScalar(light.inside[1]),
  mirror: new THREE.Color(light.mirror[0]).multiplyScalar(light.mirror[1]),
  wall: new THREE.Color(light.wall[0]).multiplyScalar(light.wall[1]),
  screens: light.screens,
  monitor: light.monitor,
  lift: light.lift,
  shape: light.shape,
  rays: light.rays,
  on: Math.min(1, light.glow[1]), // how far the lamps are on
  turn: THREE.MathUtils.degToRad(light.turn),
});
const both = ({ day, evening }: Lights) => ({ day: lamps(day), evening: lamps(evening) });
const lights = chapters.map(({ light }) => both(light));
const old = both(compare.light);
export const newLamps = () => lamps(chapters[0].light.day);
export function mixLamps(out: Lamps, a: Lamps, b: Lamps, t: number) {
  for (const name of ['sky', 'key', 'glow', 'inside', 'mirror', 'wall'] as const) out[name].lerpColors(a[name], b[name], t);
  for (const name of ['screens', 'monitor', 'lift', 'shape', 'rays', 'turn', 'on'] as const) out[name] = a[name] + (b[name] - a[name]) * t;
  return out;
}

// ---- camera

const HUB = { middle: new THREE.Vector3(0, 0.0685, 0.0203), lean: THREE.MathUtils.degToRad(14), wide: 0.1534, high: 0.0899 };
const FOV = 28;
export type Pose = { eye: THREE.Vector3; look: THREE.Vector3; fov: number; shift: THREE.Vector2; roll: number; /** how far the camera can pass along the devices from here */ slide?: number };
const isClose = (view: View): view is Close => 'fill' in view;

function poseOf(view: View, aspect: number): Pose {
  const shift = new THREE.Vector2(...(view.shift ?? [0, 0]));
  if (isClose(view)) {
    const fov = view.fov ?? FOV;
    const open = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)); // what is seen, in height, at a distance of 1
    const far = Math.max(HUB.wide / view.fill / (open * aspect), HUB.high / (view.high ?? 0.7) / open);
    const [yaw, pitch] = [THREE.MathUtils.degToRad(view.yaw ?? 0), HUB.lean + THREE.MathUtils.degToRad(view.pitch ?? 0)];
    const way = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    // Seen from the side and from above, the hub seems to tip over. The camera leans most of that away.
    const right = new THREE.Vector3(0, 1, 0).cross(way).normalize();
    const roll = Math.atan2(way.clone().cross(right).x, right.x) * 0.65;
    return { eye: HUB.middle.clone().addScaledVector(way, far), look: HUB.middle.clone(), fov, shift, roll };
  }
  const [eye, look] = [new THREE.Vector3(...view.eye), new THREE.Vector3(...view.look)];
  const fov = view.fov ?? FOV;
  const across = 2 * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect;
  const far = eye.distanceTo(look);
  if (view.wide && far * across < view.wide) eye.sub(look).setLength(view.wide / across).add(look);
  let slide = 0;
  if (view.along) {
    const free = eye.distanceTo(look) * across * view.along;
    const [left, right] = [ENDS[0] + free / 2, ENDS[1] - free / 2];
    const from = left > right ? SIDE.x : right;
    slide = Math.min(0, left - from);
    if (left > right) slide = 0;
    eye.x += from;
    look.x += from;
  }
  return { eye, look, fov, shift, roll: 0, slide };
}

/** flat: low windows, as on most laptops and on phones held sideways, where the text would not fit
 *  above the desk. The same rules as `wide` and `flat` in globals.css. */
export type Shape = 'wide' | 'tall' | 'flat';
export const shapeOf = (width: number, height: number): Shape => (width / height < 0.8 ? 'tall' : height <= 520 || (height <= 840 && width / height >= 1.6) ? 'flat' : 'wide');
const viewFor = ({ view, tall, flat }: (typeof chapters)[number], shape: Shape) => (shape === 'tall' ? tall : shape === 'flat' ? flat ?? view : view);
/** Where the line of Before / After rests: in the middle of the desk, wherever that is. */
export const middleOf = (shape: Shape) => 0.5 + (viewFor(chapters.find(({ id }) => id === 'compare')!, shape).shift?.[0] ?? 0);

// Look briefly towards the tower as the desk comes into view. Using the
// same curve for focus and framing keeps reverse scrolling in sync.
const reveal = (view: number) => smooth(inside(.065, .51, view)) * (1 - smooth(inside(.51, .97, view)));
const tower = new THREE.Vector3(-.59, .235, -.03);

/** The camera's way for a window of this shape: one smooth curve through all views. */
export function wayFor(aspect: number, shape: Shape = aspect < 0.8 ? 'tall' : 'wide') {
  const poses = chapters.map((chapter) => poseOf(viewFor(chapter, shape), aspect));
  const line = (points: THREE.Vector3[]) => new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const [eyes, looks] = [line(poses.map(({ eye }) => eye)), line(poses.map(({ look }) => look))];
  // Two chapters with the same view are the same point twice, which the curve cannot take.
  const same = poses.map(({ eye }, i) => i > 0 && eye.distanceTo(poses[i - 1].eye) < 1e-5);
  same.forEach((yes, i) => { if (yes) eyes.points[i] = eyes.points[i].clone().addScalar(1e-5); });
  looks.points.forEach((point, i) => { if (i && point.distanceTo(looks.points[i - 1]) < 1e-5) looks.points[i] = point.clone().addScalar(1e-5 * (i % 2 ? 1 : -1)); });
  const last = poses.length - 1;
  /** slid: how far the camera has passed along the devices (see slidAt). */
  return (view: number, out: Pose, slid = 0) => {
    const u = Math.min(last, Math.max(0, view));
    const i = Math.min(last - 1, Math.floor(u));
    const t = u - i;
    eyes.getPoint(u / last, out.eye);
    looks.getPoint(u / last, out.look);
    out.fov = poses[i].fov + (poses[i + 1].fov - poses[i].fov) * t;
    out.roll = poses[i].roll + (poses[i + 1].roll - poses[i].roll) * t;
    out.shift.lerpVectors(poses[i].shift, poses[i + 1].shift, t);
    if (i === 0) {
      const arc = reveal(t);
      out.eye.x -= .31 * arc;
      out.eye.z -= .085 * arc;
      out.look.x -= (shape === 'tall' ? .258 : .33) * arc;
      out.look.y += (shape === 'tall' ? .076 : .04) * arc;
      out.shift.x -= .044 * arc;
      out.fov -= 3.5 * arc;
      out.roll += .008 * arc;
    }
    if (slid) { const by = slid * (poses[ANYWHERE].slide ?? 0); out.eye.x += by; out.look.x += by; }
    return out;
  };
}
/** Points a camera. A shift moves the picture like the lens of an old camera: nothing gets tilted. */
export function aim(camera: THREE.PerspectiveCamera, pose: Pose) {
  camera.position.copy(pose.eye);
  camera.lookAt(pose.look);
  camera.rotateZ(pose.roll);
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  camera.projectionMatrix.elements[8] = -2 * pose.shift.x;
  camera.projectionMatrix.elements[9] = -2 * pose.shift.y;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
/** The corners of the hub's picture, from top left, clockwise. */
export const hubCorners = () => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => new THREE.Vector3(HUB.middle.x + (x * HUB.wide) / 2, HUB.middle.y + (y * HUB.high * Math.cos(HUB.lean)) / 2, HUB.middle.z - (y * HUB.high * Math.sin(HUB.lean)) / 2));

/** How far the camera has passed along the devices: 0 to 1, and back to 0 on the way to the next chapter. */
export function slidAt(progress: number) {
  const at = (progress - spans[ANYWHERE].from) / spans[ANYWHERE].size;
  if (at <= row.slides[0]) return 0;
  const t = inside(row.slides[0], row.slides[1], at);
  // An even pace, that begins and ends softly.
  const soft = 0.18;
  const s = t < soft ? (t * t) / (2 * soft) : t > 1 - soft ? 1 - soft - ((1 - t) * (1 - t)) / (2 * soft) : t - soft / 2;
  return (s / (1 - soft)) * (1 - smooth(viewAt(progress) - ANYWHERE - DRIFT));
}
/** How far away what the lens is focused on is, along the way it looks: the hub, or the devices. */
const FOCUS = [HUB.middle, new THREE.Vector3(SIDE.x, 0.08, SIDE.z + 0.02)];
export const hubFar = ({ eye, look }: Pose, view = 0) => {
  const way = look.clone().sub(eye).normalize();
  const [hub, others] = FOCUS.map((point) => point.clone().sub(eye).dot(way));
  if (view < 1) return THREE.MathUtils.lerp(hub, tower.clone().sub(eye).dot(way), reveal(view));
  return hub + (others - hub) * smooth(1 - Math.abs(view - ANYWHERE));
};
export const newPose = (): Pose => ({ eye: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV, shift: new THREE.Vector2(), roll: 0 });

// ---- everything together

const [COMPARE, DECK, DISPLAY, PANEL] = ['compare', 'deck', 'display', 'panel'].map(indexOf);
const within = (progress: number, i: number) => (progress - spans[i].from) / spans[i].size;
const during = ([from, to]: readonly number[], x: number) => inside(from, to, x);

function tilesAt(progress: number): Tiles | null {
  const [d, s, n] = [DECK, DISPLAY, PANEL].map((i) => within(progress, i));
  const still = { key: -1, deep: 0, rising: false };
  if (d <= tour.deck.rise[0]) return null;
  if (s < tour.display.settle[1]) {
    const lift = s > tour.display.settle[0] ? 1 - during(tour.display.settle, s) : during(tour.deck.rise, d);
    const { turns, press } = tour.deck;
    const last = turns[turns.length - 1];
    if (s >= tour.display.melt[0]) return { ...still, from: 'deck', to: 'display', a: last.to, b: 'display-empty', way: during(tour.display.melt, s), turn: false, lift };
    const k = Math.max(0, turns.findLastIndex(({ at }) => d >= at[0]));
    const deep = smooth(inside(press[0], press[1], d)) * (1 - smooth(inside(press[2], press[3], d)));
    return { from: 'deck', to: 'deck', a: k ? turns[k - 1].to : 'deck-code', b: turns[k].to, way: during(turns[k].at, d), turn: true, lift, rising: true, key: PRESSED, deep };
  }
  const { split, settle } = tour.panel;
  if (n <= split[0] || n >= settle[1]) return null;
  const up = inside(split[0], split[0] + 0.05, n) * (1 - 0.35 * smooth(inside(split[1] - 0.04, split[1] + 0.04, n))) * (1 - during(settle, n));
  return { ...still, from: 'display', to: 'panel', a: 'display', b: 'panel', way: during(split, n), turn: false, lift: up };
}

/** The window on its way, in points of the monitor. Below its lower edge begins the hub, as in Windows. */
export const MONITOR = { wide: 3440, high: 1440 };
export type Moving = { on: number; held: number; monitor: [number, number, number, number]; hub: [number, number, number, number] };
/** The window at this place, in points of the monitor, as parts of both screens. */
export function windowParts(x: number, y: number): Pick<Moving, 'monitor' | 'hub'> {
  const [w, h] = [WINDOW.w + 2 * WINDOW_EDGE, WINDOW.h + 2 * WINDOW_EDGE];
  const rect = (left: number, top: number, wide: number, high: number): Moving['hub'] => [left / wide, 1 - (top + h) / high, w / wide, h / high];
  return { monitor: rect(x, y, MONITOR.wide, MONITOR.high), hub: rect(x - MONITOR.wide / 2 + 512, y - MONITOR.high, 1024, 600) };
}
function windowAt(progress: number): Moving | null {
  const s = within(progress, DISPLAY);
  const { window: comes, drag, tick } = tour.display;
  if (s <= comes[0] || s >= tick + 0.03) return null;
  const way = smooth(during(drag, s));
  const [w, h] = [WINDOW.w + 2 * WINDOW_EDGE, WINDOW.h + 2 * WINDOW_EDGE];
  const hub = [WINDOW.x - WINDOW_EDGE, WINDOW.y - WINDOW_EDGE];
  const x = hub[0] + MONITOR.wide / 2 - 512 - 170 * (1 - way);
  const y = hub[1] + MONITOR.high - (1 - way) * 980;
  const rect = (left: number, top: number, wide: number, high: number): Moving['hub'] => [left / wide, 1 - (top + h) / high, w / wide, h / high];
  return {
    on: smooth(during(comes, s)) * (1 - smooth(inside(tick, tick + 0.03, s))),
    held: smooth(inside(drag[0] - 0.05, drag[0] - 0.025, s)) * (1 - smooth(inside(drag[1] + 0.005, drag[1] + 0.03, s))),
    monitor: rect(x, y, MONITOR.wide, MONITOR.high),
    hub: rect(x - MONITOR.wide / 2 + 512, y - MONITOR.high, 1024, 600),
  };
}

/** A finger: where, in points of the hub, how clearly it is seen, and the ring it makes. */
export type Touch = { x: number; y: number; on: number; ring: number; onKey: boolean };
function touchAt(progress: number): Touch | null {
  for (const [i, { touch }, down, point] of [
    [DECK, tour.deck, tour.deck.press[1], keyAt(PRESSED)], [DISPLAY, tour.display, tour.display.tick, { ...taskAt(2), w: 28 }],
  ] as const) {
    const x = within(progress, i);
    if (x <= touch[0] || x >= touch[1]) continue;
    const on = smooth(inside(touch[0], touch[0] + 0.022, x)) * (1 - smooth(inside(touch[1] - 0.025, touch[1], x)));
    return { x: point.x + point.w / 2, y: point.y + point.h / 2, on, ring: inside(down, down + 0.06, x), onKey: i === DECK };
  }
  return null;
}

/** The veil under the text beside the hub: how strong it is on the left and on the right. */
export function veilAt(progress: number): [left: number, right: number] {
  const { index, at } = chapterAt(progress);
  const { stands, text = [1 / 3 - 0.1, 2 / 3 + 0.1], id } = chapters[index];
  if (stands === 'top' || id === 'dive') return [0, 0];
  const seen = (index ? smooth(inside(text[0] - 0.06, text[0] + 0.02, at)) : 1) * // at the start it is there from the beginning
    (1 - smooth(inside(text[1] - 0.02, text[1] + 0.06, at)));
  return stands === 'left' ? [seen, 0] : [0, seen];
}

/** Where the picture is a page: 1. Shortly before, the glass stops to mirror, because a page does not. */
function pageAt(index: number, at: number) {
  const range = tour.page[chapters[index].id];
  if (!range) return { page: false, plain: 0 };
  const plain = smooth(inside(range[0] - 0.12, range[0], at)) * (1 - smooth(inside(range[1], range[1] + 0.12, at)));
  return { page: at >= range[0] && at <= range[1], plain };
}
export type Scene = {
  view: number; index: number; at: number;
  hub: Shown<HubPicture>; monitor: Shown<MonitorPicture>;
  load: number;
  /** The devices on the sideboard: how far each is awake, and how clearly the words about it are seen. */
  row: { power: number; words: number }[];
  /** The old state on the left of `line` (0 to 1 of the width), if there is one. */
  before: { line: number; mix: number } | null;
  tiles: Tiles | null; window: Moving | null; touch: Touch | null;
  page: boolean; plain: number;
};
const rowAt = (at: number) => ROW.map((_: unknown, i: number) => {
  const power = smooth(inside(row.wakes + i * row.each, row.wakes + i * row.each + row.long, at));
  return { power, words: power * (1 - smooth(inside(row.ends[0], row.ends[1], at))) };
});
/** moved: how far the line of Before / After was moved by hand. middle: where it rests. */
export function sceneAt(progress: number, moved = 0, middle = 0.5): Scene {
  const { index, at } = chapterAt(progress);
  const local = (i: number) => (progress - spans[i].from) / spans[i].size;
  let before: Scene['before'] = null;
  const c = local(COMPARE);
  if (c > compare.arrives[0] && c < 1) {
    const half = along(compare.line, c);
    const line = half < 0.5 ? half * 2 * middle : 1 - (1 - half) * 2 * (1 - middle);
    const [a, b] = compare.hand;
    const hand = smooth(inside(a - 0.05, a, c)) * (1 - smooth(inside(b, b + 0.05, c)));
    const placed = Math.min(1, Math.max(0, line + moved * hand));
    if (placed > 0) before = { line: placed, mix: smooth(inside(compare.arrives[0], compare.arrives[1], c)) };
  }
  return { view: viewAt(progress), index, at, hub: shown(hubs, progress), monitor: shown(monitors, progress), load: along(load, local(PANEL)), row: rowAt(local(ANYWHERE)), before, tiles: tilesAt(progress), window: windowAt(progress), touch: touchAt(progress), ...pageAt(index, at) };
}
const [day, evening] = [newLamps(), newLamps()];
/** dark: 0 is the light mode, 1 the dark one, where it is evening. */
export function lampsAt(view: number, dark: number, out: Lamps) {
  const u = Math.min(chapters.length - 1, Math.max(0, view));
  const i = Math.min(chapters.length - 2, Math.floor(u));
  mixLamps(day, lights[i].day, lights[i + 1].day, u - i);
  mixLamps(evening, lights[i].evening, lights[i + 1].evening, u - i);
  return mixLamps(out, day, evening, dark);
}
/** How wide the lens is open, in metres: 0 shows everything sharp. */
export function openAt(view: number) {
  const u = Math.min(chapters.length - 1, Math.max(0, view));
  const i = Math.min(chapters.length - 2, Math.floor(u));
  const [a, b] = [chapters[i].lens ?? 0, chapters[i + 1].lens ?? 0];
  return (a + (b - a) * (u - i) + 2.2 * reveal(u)) / 1000;
}
/** The light of Before. */
export const oldLamps = (dark: number, out: Lamps) => mixLamps(out, old.day, old.evening, dark);
