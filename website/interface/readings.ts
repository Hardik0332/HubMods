// Draws the numbers of the panel. The 3D screen and the version that can be touched both use this,
// so they always look the same.
import { PANEL, READINGS_AREA } from './data';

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
export function drawReadings(pen: CanvasRenderingContext2D, { now, past }: { now: Readings; past: Past }) {
  const { width } = pen.canvas;
  const scale = width / READINGS_AREA.w;
  pen.setTransform(scale, 0, 0, scale, -READINGS_AREA.x * scale, -READINGS_AREA.y * scale);
  pen.clearRect(READINGS_AREA.x, READINGS_AREA.y, READINGS_AREA.w, READINGS_AREA.h);
  pen.textBaseline = 'alphabetic';
  pen.fontKerning = 'normal';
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
