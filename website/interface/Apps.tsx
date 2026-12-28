'use client';
// Programs on the hub while it is a second monitor: a list, a drawing and a calculator.
import { useEffect, useRef, useState } from 'react';
import { HIGH, WIDE, type Rect } from './data';
import * as icons from './icons';

export type Program = 'tasks' | 'draw' | 'sum';
export const PROGRAMS: { id: Program; name: string; icon: keyof typeof icons; colour: string }[] = [
  { id: 'tasks', name: 'To do', icon: 'List', colour: '#3a6ea5' }, { id: 'draw', name: 'Draw', icon: 'Paintbrush', colour: '#b4553f' }, { id: 'sum', name: 'Calculator', icon: 'Calculator', colour: '#33353a' },
];
/** A window as in Windows: it can be moved, brought to the front, made small or large, and closed.
 *  under: the place under a finger, in points of the hub. Above its upper edge lies the monitor. */
export function Frame({ title, place, under, move, leave, drop, front, small, large, close, big, away, z, children }: { title: string; place: Rect; under: (x: number, y: number) => [number, number] | null; move: (x: number, y: number, over: boolean) => void; leave: () => void; drop: () => void; front: () => void; small: () => void; large: () => void; close: () => void; big: boolean; away: boolean; z: number; children: React.ReactNode }) {
  const held = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const at = big ? { x: 0, y: 0, w: WIDE, h: HIGH - 46 } : place;
  const end = () => { const was = held.current; held.current = null; if (was?.moved) drop(); };
  return (
    <div className="hub-window" inert={away} onPointerDown={front} style={{ left: at.x, top: at.y, width: at.w, height: at.h, zIndex: z, ...(big ? { borderRadius: 0, paddingTop: 34 } : {}) }}>
      <header
        onDoubleClick={(event) => { if (!(event.target as Element).closest('button')) large(); }}
        onPointerDown={(event) => { if (big || (event.target as Element).closest('button')) return; const from = under(event.clientX, event.clientY); if (!from) return; event.currentTarget.setPointerCapture(event.pointerId); held.current = { x: from[0] - place.x, y: from[1] - place.y, moved: false }; }}
        onPointerMove={(event) => {
          const h = held.current;
          if (!h) return;
          const now = under(event.clientX, event.clientY);
          // Between the two screens there is nothing to lie on: it waits at the edge.
          const page = event.currentTarget.closest('#hub-page')!.getBoundingClientRect();
          if (now ? now[1] < 24 : event.clientY < page.top + page.height / 2) leave();
          if (now) { h.moved = true; move(now[0] - h.x, now[1] - h.y, now[1] < 0); }
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <span>{title}</span>
        <div className="hub-buttons">
          <button type="button" aria-label={`Minimise ${title}`} onClick={small}><icons.ChevronDown size={20} aria-hidden /></button>
          <button type="button" aria-label={`${big ? 'Restore' : 'Maximise'} ${title}`} onClick={large}><icons.Square size={16} aria-hidden /></button>
          <button type="button" aria-label={`Close ${title}`} onClick={close} className="hub-close"><icons.X size={20} aria-hidden /></button>
        </div>
      </header>
      {children}
    </div>
  );
}

const PENS = ['#1f2023', '#d6483f', '#e08a2e', '#2f9a5f', '#2f6fd6'];
/** A sheet to draw on with a finger. */
export function Draw({ said }: { said: (what: string) => void }) {
  const sheet = useRef<HTMLCanvasElement>(null);
  const [colour, setColour] = useState(PENS[4]);
  const last = useRef<[number, number] | null>(null);
  const at = (event: React.PointerEvent): [number, number] => { const { left, top, width, height } = sheet.current!.getBoundingClientRect(); return [((event.clientX - left) / width) * 1040, ((event.clientY - top) / height) * 560]; };
  const line = (to: [number, number]) => {
    const pen = sheet.current!.getContext('2d')!;
    const from = last.current ?? to;
    pen.strokeStyle = colour; pen.lineWidth = 11; pen.lineCap = 'round';
    pen.beginPath(); pen.moveTo(...from); pen.lineTo(to[0] + 0.01, to[1]); pen.stroke();
    last.current = to;
  };
  // A first drawing, so that it is clear what this is.
  useEffect(() => {
    const pen = sheet.current!.getContext('2d')!;
    pen.strokeStyle = '#c9c5bd'; pen.lineWidth = 9; pen.lineCap = pen.lineJoin = 'round';
    pen.beginPath(); pen.roundRect(380, 150, 280, 180, 34); pen.moveTo(450, 380); pen.lineTo(590, 380); pen.stroke();
    for (let i = 0; i < 6; i++) { pen.beginPath(); pen.roundRect(414 + (i % 3) * 76, 184 + Math.floor(i / 3) * 62, 54, 44, 10); pen.stroke(); }
  }, []);
  return (
    <div className="hub-draw">
      <canvas
        ref={sheet} width={1040} height={560} role="img" aria-label="A sheet to draw on"
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); last.current = null; line(at(event)); }}
        onPointerMove={(event) => { if (last.current) line(at(event)); }}
        onPointerUp={() => { if (last.current) said('Your finger draws in Windows, like a mouse.'); last.current = null; }}
        onPointerCancel={() => { last.current = null; }}
      />
      <div>
        {PENS.map((each, i) => <button key={each} type="button" aria-label={`Colour ${i + 1}`} aria-pressed={each === colour} onClick={() => setColour(each)} style={{ background: each }} />)}
        <button type="button" className="hub-clear" onClick={() => { sheet.current!.getContext('2d')!.clearRect(0, 0, 1040, 560); said('An empty sheet.'); }}>Clear</button>
      </div>
    </div>
  );
}

const SIGNS = ['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', 'C', '0', '=', '+'];
export function Sum({ said }: { said: (what: string) => void }) {
  const [{ shown, first, sign, anew }, set] = useState({ shown: '0', first: 0, sign: '', anew: true });
  const count = (a: number, b: number) => ({ '+': a + b, '−': a - b, '×': a * b, '÷': b ? a / b : 0 })[sign] ?? b;
  const press = (key: string) => {
    if (/\d/.test(key)) return set({ shown: anew ? key : (shown + key).slice(0, 9), first, sign, anew: false });
    if (key === 'C') return set({ shown: '0', first: 0, sign: '', anew: true });
    const now = +count(first, Number(shown)).toFixed(6);
    set({ shown: String(now).slice(0, 10), first: now, sign: key === '=' ? '' : key, anew: true });
    if (key === '=') said(`That is ${now}.`);
  };
  return (
    <div className="hub-sum">
      <output aria-live="polite">{shown}</output>
      {SIGNS.map((key) => <button key={key} type="button" data-sign={/\D/.test(key)} aria-pressed={sign !== '' && key === sign} aria-label={{ '÷': 'divided by', '×': 'times', '−': 'minus', '+': 'plus', C: 'clear', '=': 'equals' }[key] ?? key} onClick={() => press(key)}>{key}</button>)}
    </div>
  );
}
