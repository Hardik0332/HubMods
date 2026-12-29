// The 32 tiles. They are the keys of the deck, then together the desktop, then the parts of the
// panel, and then the cards of DashHub. Nothing is added or taken away: each tile only changes its place, size, corners, height
// and the part of the picture it carries.
import { DASH, HIGH, KEY, keyAt, PANEL, WIDE, type Rect } from '../interface/data.ts';

export const COUNT = 32;
export type Layout = 'deck' | 'display' | 'panel' | 'dashhub';
/** rect in the hub's points. corners: top left, top right, bottom right, bottom left. edges: left, right, top, bottom, 1 if nothing joins there. */
type Tile = { rect: Rect; corners: [number, number, number, number]; edges: [number, number, number, number] };

const grid = (i: number): Tile => {
  const [x, y] = [i % 8, Math.floor(i / 8)];
  return { rect: { x: x * (WIDE / 8), y: y * (HIGH / 4), w: WIDE / 8, h: HIGH / 4 }, corners: [0, 0, 0, 0], edges: [+(x === 0), +(x === 7), +(y === 0), +(y === 3)] };
};
/** Cuts a part of the panel into tiles that join. */
function cut({ x, y, w, h }: Rect, across: number, down: number, r = 24): Tile[] {
  return Array.from({ length: across * down }, (_, k) => {
    const [i, j] = [k % across, Math.floor(k / across)];
    const [left, right, top, bottom] = [i === 0, i === across - 1, j === 0, j === down - 1];
    return { rect: { x: x + (i * w) / across, y: y + (j * h) / down, w: w / across, h: h / down }, corners: [top && left ? r : 0, top && right ? r : 0, bottom && right ? r : 0, bottom && left ? r : 0], edges: [+left, +right, +top, +bottom] };
  });
}
const parts: Tile[] = [...cut(PANEL.clock, 2, 4), ...cut(PANEL.music, 4, 3), ...cut(PANEL.cpu, 2, 1), ...cut(PANEL.gpu, 2, 1), ...cut(PANEL.ram, 2, 1), ...cut(PANEL.net, 2, 1), ...cut(PANEL.memory, 4, 1)];

const cards: Tile[] = [...[0, 1, 2, 3].flatMap((i) => cut({ ...DASH.rail, y: DASH.rail.y + i * 60, h: 48 }, 1, 1, 14)), ...cut(DASH.clock, 3, 2, 18), ...cut(DASH.weather, 3, 1, 18), ...cut(DASH.music, 3, 2, 18), ...[0, 1, 2, 3].flatMap((i) => cut({ ...DASH.apps, x: DASH.apps.x + i * 119, w: 107 }, 1, 1, 18)), ...cut(DASH.talk, 3, 1, 18), ...cut(DASH.light, 3, 1, 18), ...cut(DASH.sound, 3, 1, 18)];

/** Gives every tile the nearest place, so that all ways together are as short as possible (the Hungarian method). */
function nearest(from: Tile[], to: Tile[]) {
  const middle = ({ rect: { x, y, w, h } }: Tile) => [x + w / 2, y + h / 2];
  const cost = from.map((a) => to.map((b) => { const [[ax, ay], [bx, by]] = [middle(a), middle(b)]; return (ax - bx) ** 2 + (ay - by) ** 2; }));
  const n = from.length;
  const [u, v, p, way] = [0, 0, 0, 0].map(() => new Array<number>(n + 1).fill(0));
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const least = new Array<number>(n + 1).fill(Infinity);
    const used = new Array<boolean>(n + 1).fill(false);
    do {
      used[j0] = true;
      let [delta, j1] = [Infinity, 0];
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const now = cost[p[j0] - 1][j - 1] - u[p[j0]] - v[j];
        if (now < least[j]) { least[j] = now; way[j] = j0; }
        if (least[j] < delta) { delta = least[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else least[j] -= delta;
      j0 = j1;
    } while (p[j0]);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const out = new Array<Tile>(n);
  for (let j = 1; j <= n; j++) out[p[j] - 1] = to[j - 1];
  return out;
}
const display = Array.from({ length: COUNT }, (_, i) => grid(i));
const panel = nearest(display, parts);
export const layouts: Record<Layout, Tile[]> = {
  deck: display.map((_, i) => ({ rect: keyAt(i), corners: Array(4).fill(KEY * 0.14) as Tile['corners'], edges: [1, 1, 1, 1] })),
  display,
  panel,
  dashhub: nearest(panel, cards),
};

/** What the tiles do right now. */
export type Tiles = {
  from: Layout; to: Layout;
  /** Pictures on them: the names of the textures. */
  a: string; b: string;
  /** How far they are on the way, and whether they turn over instead of changing their shape. */
  way: number; turn: boolean;
  /** How far they rise out of the glass, 0 to 1, and whether they rise one after the other. */
  lift: number; rising: boolean;
  /** The key under the finger, and how deep it is. */
  key: number; deep: number;
};

const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** One after the other: each tile begins later, by its delay from 0 to 1. */
const after = (way: number, delay: number, spread: number) => Math.min(1, Math.max(0, way * (1 + spread) - delay * spread));
const HEIGHT = 0.0085; // how far a tile rises, in metres
export type Buffers = { rect: Float32Array; state: Float32Array; corners: Float32Array; edges: Float32Array; a: Float32Array; b: Float32Array };
export const newBuffers = (): Buffers => ({ rect: new Float32Array(COUNT * 4), state: new Float32Array(COUNT * 4), corners: new Float32Array(COUNT * 4), edges: new Float32Array(COUNT * 4), a: new Float32Array(COUNT * 4), b: new Float32Array(COUNT * 4) });

/** Fills in where every tile is. `metre` is the size of one point of the hub. */
export function placeTiles(tiles: Tiles, out: Buffers, metre: number) {
  const [from, to] = [layouts[tiles.from], layouts[tiles.to]];
  for (let i = 0; i < COUNT; i++) {
    const [column, row] = [i % 8, Math.floor(i / 8)];
    const [a, b] = [from[i], to[i]];
    // Waves: over the keys from the left, and from the middle when they flow together or apart.
    const delay = tiles.turn ? (column + row * 0.7) / 9.1 : Math.hypot(column - 3.5, (row - 1.5) * 1.6) / 4.24;
    const t = after(tiles.way, tiles.turn || tiles.to === 'panel' || tiles.to === 'dashhub' ? delay : 1 - delay, tiles.turn ? 1.6 : 0.7);
    const s = ease(t);
    const shape = tiles.turn ? 0 : s;
    const mix = (x: number, y: number) => x + (y - x) * shape;
    const [w, h] = [mix(a.rect.w, b.rect.w), mix(a.rect.h, b.rect.h)];
    const [cx, cy] = [mix(a.rect.x + a.rect.w / 2, b.rect.x + b.rect.w / 2), mix(a.rect.y + a.rect.h / 2, b.rect.y + b.rect.h / 2)];
    const rise = tiles.rising ? ease(after(tiles.lift, (column + (3 - row)) / 10, 1.2)) : ease(tiles.lift);
    const press = tiles.key === i ? tiles.deep : 0;
    const k = i * 4;
    out.rect.set([(cx - WIDE / 2) * metre, (HIGH / 2 - cy) * metre, w * metre * (1 - press * 0.04), h * metre * (1 - press * 0.04)], k);
    // While they change places they move at different heights, so that they never cut each other.
    const hop = tiles.turn ? 0 : Math.sin(Math.PI * t) * (0.12 + 0.4 * ((i * 7) % 5) / 5) * Math.min(1, tiles.lift * 2);
    out.state.set([0.00005 + HEIGHT * Math.max(0, rise * (1 - press * 0.72) + hop), tiles.turn ? s : 0, tiles.turn ? +(s > 0.5) : tiles.to === 'panel' || tiles.to === 'dashhub' ? t : ease((t - 0.2) / 0.6), rise], k);
    for (let c = 0; c < 4; c++) {
      out.corners[k + c] = mix(a.corners[c], b.corners[c]) * metre;
      // An edge that joins its neighbour is only smooth when both are there.
      out.edges[k + c] = tiles.turn ? 1 : Math.max(a.edges[c] * (1 - ease((t - 0.7) / 0.3)), b.edges[c] * ease(t / 0.3), t > 0.001 && t < 0.999 ? ease(Math.min(t, 1 - t) * 8) : 0);
    }
    for (const [name, { rect }] of [['a', a], ['b', b]] as const) out[name].set([rect.x / WIDE, 1 - (rect.y + rect.h) / HIGH, rect.w / WIDE, rect.h / HIGH], k);
  }
}
