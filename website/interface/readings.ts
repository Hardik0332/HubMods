// Draws the numbers of the panel. The 3D screen and the version that can be touched both use this,
// so they always look the same.
import { clock, DASH, NUMBERS_AREA, PANEL, READINGS_AREA, SONGS } from './data';

export type Readings = { cpu: number; gpu: number; ram: number; net: number; video: number };
export const CALM: Readings = { cpu: 12, gpu: 6, ram: 38, net: 1.4, video: 21 };
export const BUSY: Readings = { cpu: 87, gpu: 94, ram: 71, net: 8.6, video: 78 };
const POINTS = 16;
export type Past = Record<keyof Readings, number[]>;

const wave = (i: number, k: number) => Math.sin(i * 2.1 + k * 1.7) * 2.2;
/** The readings while the PC is this busy (0 to 1), and how they got there. */
export function readingsAt(load: number): { now: Readings; past: Past } {
  const now = {} as Readings;
  const past = {} as Past;
  (Object.keys(CALM) as (keyof Readings)[]).forEach((name, k) => {
    const to = CALM[name] + (BUSY[name] - CALM[name]) * load;
    now[name] = to;
    const scale = name === 'net' ? 8 : 1;
    past[name] = Array.from({ length: POINTS }, (_, i) => { const way = Math.min(1, 0.12 + i / 9); return Math.max(0, (CALM[name] + (to - CALM[name]) * way) * scale + wave(i, k)); });
  });
  return { now, past };
}

const FONT = '"Inter Variable", sans-serif';
export type Song = { which: number; second: number; plays: boolean };
/** What the panel plays, exactly where the page has it (Panel in Hub.tsx). */
function drawCover(pen: CanvasRenderingContext2D, which: number, left: number, top: number, size: number, round: number) {
  if (which) { // the picture of the first song is in the texture
    pen.save();
    pen.beginPath(); pen.roundRect(left, top, size, size, round); pen.clip();
    const part = (each: number) => (each * size) / 190;
    const fill = which === 1 ? pen.createRadialGradient(left + part(129), top + part(57), 0, left + part(129), top + part(57), part(185)) : pen.createLinearGradient(left + part(48), top + part(13), left + part(142), top + part(177));
    for (const [at, colour] of which === 1 ? [[0, '#f3ead2'], [0.13, '#f3ead2'], [0.14, '#31507a'], [0.7, '#14233c']] as const : [[0, '#c9793f'], [0.55, '#7b3327'], [1, '#2c1716']] as const) fill.addColorStop(at, colour);
    pen.fillStyle = fill; pen.fillRect(left, top, size, size);
    pen.restore();
  }
}
/** Play or Pause, as Lucide draws them. */
function drawPlay(pen: CanvasRenderingContext2D, plays: boolean, left: number, top: number, size: number, colour: string, wide: number) {
  pen.save();
  pen.translate(left, top); pen.scale(size / 24, size / 24);
  pen.strokeStyle = colour; pen.lineWidth = wide; pen.lineCap = pen.lineJoin = 'round';
  pen.beginPath();
  if (plays) { pen.roundRect(14, 3, 5, 18, 1); pen.roundRect(5, 3, 5, 18, 1); } else { pen.moveTo(5.5, 3.6); pen.lineTo(19.6, 12); pen.lineTo(5.5, 20.4); pen.closePath(); }
  pen.stroke();
  pen.restore();
}
function drawSong(pen: CanvasRenderingContext2D, { which, second, plays }: Song) {
  const { name, by, long } = SONGS[which];
  const [x, y] = [PANEL.music.x + 1, PANEL.music.y + 1]; // inside its border
  drawCover(pen, which, x + 24, y + 24, 190, 18);
  pen.textAlign = 'left';
  pen.fillStyle = '#f4f3f0';
  pen.font = `650 31px ${FONT}`;
  pen.letterSpacing = '-0.62px';
  pen.fillText(name, x + 238, y + 129);
  pen.letterSpacing = '0px';
  pen.fillStyle = '#a5a5aa';
  pen.font = `400 19px ${FONT}`;
  pen.fillText(by, x + 238, y + 158.5);
  pen.font = `400 14px ${FONT}`;
  pen.fontVariantCaps = 'normal';
  pen.fillText(clock(second), x + 24, y + 265.5);
  pen.textAlign = 'right';
  pen.fillText(clock(long), x + 630, y + 265.5);
  pen.fillStyle = '#f4f3f0';
  if (second) { pen.beginPath(); pen.roundRect(x + 24, y + 238, Math.max(5, (606 * second) / long), 5, 2.5); pen.fill(); }
  pen.beginPath(); pen.arc(x + 149, y + 313, 33, 0, 7); pen.fill();
  drawPlay(pen, plays, x + 135, y + 299, 28, '#111', 2.4);
}
/** The same on DashHub's card (interface/DashHub.tsx). left, top: where the card is on this canvas, scale: how large. */
export function drawDashSong(pen: CanvasRenderingContext2D, { which, second, plays }: Song, left: number, top: number, scale: number) {
  const { name, by, long } = SONGS[which];
  const { w, h } = DASH.music;
  pen.setTransform(scale, 0, 0, scale, left, top);
  pen.clearRect(0, 0, w, h);
  pen.textBaseline = 'alphabetic';
  drawCover(pen, which, 16, 16, 148, 16);
  pen.textAlign = 'left';
  pen.fillStyle = '#f6f1f1';
  pen.font = `600 25px ${FONT}`;
  pen.letterSpacing = '-0.25px';
  pen.fillText(name, 180, 61);
  pen.letterSpacing = '0px';
  pen.fillStyle = '#c9bfc1';
  pen.font = `400 17px ${FONT}`;
  pen.fillText(by, 180, 86);
  pen.font = `400 15px ${FONT}`;
  pen.fillText(clock(second), 18, 228.5);
  pen.textAlign = 'right';
  pen.fillText(clock(long), w - 18, 228.5);
  if (second) { pen.fillStyle = '#d4808b'; pen.beginPath(); pen.roundRect(18, 200, Math.max(5, ((w - 36) * second) / long), 5, 2.5); pen.fill(); }
  pen.fillStyle = '#7c313c';
  pen.beginPath(); pen.roundRect(236, 105, 68, 56, 28); pen.fill();
  drawPlay(pen, plays, 257, 120, 26, '#fff', 2.2);
}

/** song: only for the 3D. The page has it as real buttons. */
export function drawReadings(pen: CanvasRenderingContext2D, { now, past }: { now: Readings; past: Past }, song?: Song) {
  const area = song ? READINGS_AREA : NUMBERS_AREA;
  const { width } = pen.canvas;
  const scale = width / area.w;
  pen.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  pen.clearRect(area.x, area.y, area.w, area.h);
  pen.textBaseline = 'alphabetic';
  pen.fontKerning = 'normal';
  if (song) drawSong(pen, song);
  const stat = (name: 'cpu' | 'gpu' | 'ram' | 'net', value: string, unit: string, colour: string) => {
    const { x, y, w, h } = PANEL[name];
    pen.textAlign = 'left';
    pen.fillStyle = '#f4f3f0';
    pen.font = `600 27px ${FONT}`;
    pen.fillText(value, x + 17, y + 62);
    const wide = pen.measureText(value).width;
    pen.fillStyle = '#a5a5aa';
    pen.font = `400 15px ${FONT}`;
    pen.fillText(unit, x + 21 + wide, y + 62);
    pen.beginPath();
    past[name].forEach((each, i) => pen.lineTo(x + w - 14 - 52 + (i * 52) / (POINTS - 1), y + h - 14 - Math.min(34, each * 0.34)));
    pen.strokeStyle = colour;
    pen.lineWidth = 2;
    pen.lineJoin = 'round';
    pen.lineCap = 'round';
    pen.stroke();
  };
  stat('cpu', now.cpu.toFixed(0), '%', '#3fc9b5');
  stat('gpu', now.gpu.toFixed(0), '%', '#9ccc4e');
  stat('ram', now.ram.toFixed(0), '%', '#c7a6f2');
  stat('net', now.net.toFixed(1), 'MB/s', '#f0a948');
  const { x, y, w } = PANEL.memory;
  const row = (top: number, text: string, share: number, colour: string) => {
    pen.textAlign = 'right';
    pen.fillStyle = '#f4f3f0';
    pen.font = `400 15px ${FONT}`;
    pen.fillText(text, x + w - 21, y + top + 14);
    pen.fillStyle = colour;
    pen.beginPath();
    pen.roundRect(x + 21, y + top + 25, Math.max(7, ((w - 42) * share) / 100), 7, 4);
    pen.fill();
  };
  row(46, `${(now.ram * 0.32).toFixed(1)} / 32 GB`, now.ram, '#c7a6f2');
  row(90, `${(now.video * 0.12).toFixed(1)} / 12 GB`, now.video, '#9ccc4e');
  row(134, '412 / 931 GB', 44, '#9aa3ad');
}
