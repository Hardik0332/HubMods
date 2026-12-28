// Draws a window of the hub as a picture, for the time when it lies on the monitor. It looks as in hub.css.
import { TASKS, type Rect } from './data';
import type { Program } from './Apps';

/** The picture is always this large, in points of the hub, with room for the shadow around the window. */
export const SHEET = { w: 800, h: 580, edge: 70 };
const FONT = '"Inter Variable", sans-serif';

export function paintWindow(canvas: HTMLCanvasElement, id: Program, name: string, { w, h }: Rect, done: readonly boolean[]) {
  const sharp = 1.6;
  [canvas.width, canvas.height] = [SHEET.w * sharp, SHEET.h * sharp];
  const pen = canvas.getContext('2d')!;
  pen.setTransform(sharp, 0, 0, sharp, SHEET.edge * sharp, SHEET.edge * sharp);
  const box = (x: number, y: number, wide: number, high: number, r: number, colour: string) => { pen.fillStyle = colour; pen.beginPath(); pen.roundRect(x, y, wide, high, r); pen.fill(); };
  const write = (text: string, x: number, y: number, size: number, weight = 400, colour = '#1f2023') => { pen.font = `${weight} ${size}px ${FONT}`; pen.fillStyle = colour; pen.fillText(text, x, y); };
  pen.textBaseline = 'middle';
  pen.lineCap = pen.lineJoin = 'round';
  pen.shadowColor = 'rgba(0, 0, 0, .45)'; pen.shadowBlur = 50 * sharp; pen.shadowOffsetY = 18 * sharp;
  box(0, 0, w, h, 14, '#fbfaf8');
  pen.shadowColor = 'transparent';
  pen.save();
  pen.beginPath(); pen.roundRect(0, 0, w, h, 14); pen.clip();
  pen.fillStyle = '#efede8'; pen.fillRect(0, 0, w, 46);
  write(name, 18, 24, 17, 550);
  pen.strokeStyle = '#6d6c69'; pen.lineWidth = 1.7;
  pen.beginPath();
  pen.moveTo(w - 117, 21); pen.lineTo(w - 112, 26); pen.lineTo(w - 107, 21); // small
  pen.roundRect(w - 76, 17, 12, 12, 1.5);
  pen.moveTo(w - 33, 18); pen.lineTo(w - 23, 28); pen.moveTo(w - 23, 18); pen.lineTo(w - 33, 28); // close
  pen.stroke();
  if (id === 'tasks') TASKS.forEach(([task], i) => {
    const y = 60 + i * 56 + 28;
    pen.strokeStyle = done[i] ? '#3d9a68' : '#b9b7b2'; pen.lineWidth = 2;
    pen.beginPath(); pen.arc(40, y, 11, 0, 7); pen.stroke();
    if (done[i]) { pen.beginPath(); pen.moveTo(35, y); pen.lineTo(39, y + 4); pen.lineTo(46, y - 4); pen.stroke(); }
    write(task, 69, y, 21, 400, done[i] ? '#8b8a86' : '#1f2023');
    pen.fillStyle = 'rgba(0, 0, 0, .07)'; pen.fillRect(26, y + 28, w - 52, 1);
  });
  if (id === 'draw') {
    pen.fillStyle = '#fff'; pen.fillRect(0, 46, w, h - 46);
    const sheet = document.querySelector<HTMLCanvasElement>('.hub-draw canvas');
    if (sheet) pen.drawImage(sheet, 0, 46, w, h - 104);
    pen.fillStyle = '#f4f2ee'; pen.fillRect(0, h - 58, w, 58);
    ['#1f2023', '#d6483f', '#e08a2e', '#2f9a5f', '#2f6fd6'].forEach((colour, i) => box(16 + i * 50, h - 48, 38, 38, 19, colour));
    box(w - 92, h - 48, 76, 38, 10, '#1f2023'); write('Clear', w - 75, h - 28, 16, 550, '#fff');
  }
  if (id === 'sum') {
    pen.fillStyle = '#f4f2ee'; pen.fillRect(0, 46, w, h - 46);
    pen.textAlign = 'right';
    write(document.querySelector('.hub-sum output')?.textContent ?? '0', w - 22, 92, 46, 500);
    pen.textAlign = 'center';
    const [wide, high] = [(w - 24 - 21) / 4, (h - 46 - 24 - 66 - 28) / 4];
    ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', 'C', '0', '=', '+'].forEach((key, i) => { const [x, y] = [12 + (i % 4) * (wide + 7), 131 + Math.floor(i / 4) * (high + 7)]; box(x, y, wide, high, 10, /\d/.test(key) ? '#fff' : '#e2dfd8'); write(key, x + wide / 2, y + high / 2 + 1, 25, 500); });
    pen.textAlign = 'left';
  }
  pen.restore();
}
