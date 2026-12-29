// The deck in every size and look that the app offers, laid out by the same rules as the real one (web/deck.css and
// web/deck.js of the app). It is only in the window of the app on the page: the 3D has fixed pictures.
import { useRef } from 'react';
import { COLOURS, DECKS, HIGH, KEY, WIDE, type App, type Key } from './data';
import { Face, Icon, useTime, Ways, type Tab } from './Hub';

export type Layout = 'xl' | 'mk2' | 'custom' | 'neo' | 'plus' | 'plusxl';
export type Look = { layout: Layout; custom: [number, number]; gap: number; radius: number; background: string };
export type Dial = { value: string; angle: number };
/** Sizes in units: k key, s strip, d dial, wide all together, tight its share of the gap. */
const MIXED = {
  neo: { cols: 4, rows: 2, k: 205, s: 130, d: 0, wide: 1000, tight: 1, dials: 0 },
  plus: { cols: 4, rows: 2, k: 150, s: 120, d: 120, wide: 960, tight: 1, dials: 4 },
  plusxl: { cols: 9, rows: 4, k: 98, s: 84, d: 84, wide: 1000, tight: 0.5, dials: 6 },
};
export const DIALS = ['Volume', 'Brightness', 'Zoom', 'Scroll', 'Microphone', 'Undo'];

/** Which keys fit: of a smaller deck the first ones, and those that open another app. */
function keysOf(app: App, { layout, custom: [cols, rows] }: Look): Key[] {
  const all = DECKS[app];
  if (layout === 'custom') return all.filter((_, i) => i % 8 < cols && Math.floor(i / 8) < rows);
  if (layout === 'mk2') return [...all.slice(0, 12), all[24], all[25], all[27]];
  if (layout === 'plusxl') return [...all, ...DECKS[app === 'document' ? 'browser' : 'document'].slice(0, 4)];
  if (layout === 'xl') return all;
  return [...all.slice(0, 5), all[24], all[25], all[27]];
}

export function Board({ app, look, empty = false, press, turn, push, dials, page, flip, go }: { app: App; look: Look; empty?: boolean; press: (key: Key) => void; turn: (i: number, by: number) => void; push: (i: number) => void; dials: Dial[]; page: number; flip: (by: number) => void; go: (tab: Tab) => void }) {
  const { layout, gap, radius, background } = look;
  const { time, short } = useTime();
  const held = useRef<{ i: number; at: number; far: number } | null>(null);
  const plan = layout === 'neo' || layout === 'plus' || layout === 'plusxl' ? MIXED[layout] : null;
  const [cols, rows] = plan ? [plan.cols, plan.rows] : layout === 'custom' ? look.custom : layout === 'mk2' ? [5, 3] : [8, 4];
  const space = plan ? gap * plan.tight : gap;
  const unit = plan ? Math.min((HIGH - (rows + (plan.d ? 2 : 1) + 1) * space) / (rows * plan.k + plan.s + plan.d), (WIDE - 2 * space) / plan.wide) : 1;
  const size = plan ? plan.k * unit : Math.min((WIDE - (cols + 1) * gap) / cols, (HIGH - (rows + 1) * gap) / rows);
  const keys = keysOf(app, look);
  // Each page of the deck with the info bar has other keys.
  const shown = layout === 'neo' && page ? [...DECKS[app].slice(5 + page * 5, 10 + page * 5), ...keys.slice(5)] : keys;
  const angle = (event: React.PointerEvent) => { const { left, top, width, height } = event.currentTarget.getBoundingClientRect(); return (Math.atan2(event.clientY - top - height / 2, event.clientX - left - width / 2) * 180) / Math.PI; };
  const down = (event: React.SyntheticEvent<HTMLElement>, yes: boolean) => event.currentTarget.classList.toggle('down', yes);
  const point = (by: number) => <button type="button" className="board-point" aria-label={by < 0 ? 'Page before' : 'Next page'} onClick={() => flip(by)} style={{ borderRadius: 16 * unit }}><Icon name={by < 0 ? 'ChevronLeft' : 'ChevronRight'} size={52 * unit} stroke={2.6} /></button>;

  return (
    <div className="hub board" style={{ background, gap: space }}>
      <div className="board-keys" style={{ gridTemplateColumns: plan ? 'repeat(' + cols + ', 1fr)' : `repeat(${cols}, ${size}px)`, gridAutoRows: size, gap: plan ? `${space}px 0` : gap, width: plan ? plan.wide * unit : undefined }}>
        {Array.from({ length: cols * rows }, (_, i) => {
          const key = shown[i];
          const place = { width: size, height: size, borderRadius: `${radius}%` };
          if (empty || !key) return <div key={i} className="hub-key" style={{ ...place, background: '#141414' }} />;
          const [from, to] = COLOURS[key.colour];
          return <button key={i} type="button" className="hub-key" style={{ ...place, background: `linear-gradient(135deg, ${from}, ${to})` }} onPointerDown={(e) => down(e, true)} onPointerUp={(e) => down(e, false)} onPointerLeave={(e) => down(e, false)} onPointerCancel={(e) => down(e, false)} onClick={() => press(key)}><Face of={key} part={size / KEY} /></button>;
        })}
      </div>
      {plan && layout === 'neo' && (
        <div className="board-bar" style={{ width: plan.wide * unit, height: plan.s * unit, gap }}>
          {point(-1)}
          <div className="board-strip" style={{ width: (plan.s * unit * 248) / 58, borderRadius: 10 * unit, fontSize: 42 * unit, padding: `0 ${26 * unit}px` }}><b>{page ? `Page ${page + 1} of 3` : time}</b><span style={{ fontSize: 26 * unit }}>{page ? '' : short}</span></div>
          {point(1)}
        </div>
      )}
      {plan && plan.dials > 0 && (
        <>
          <div className="board-strip" style={{ width: plan.wide * unit, height: plan.s * unit, borderRadius: 10 * unit, padding: 0, display: 'grid', gridTemplateColumns: `repeat(${plan.dials}, 1fr)` }}>
            {DIALS.slice(0, plan.dials).map((name, i) => <div key={name} style={{ display: 'flex', flexDirection: plan.dials > 4 ? 'column' : 'row', justifyContent: plan.dials > 4 ? 'center' : 'space-between', alignItems: plan.dials > 4 ? 'flex-start' : 'center', padding: '0 18px', fontSize: plan.dials > 4 ? 15 : 19, lineHeight: 1.35 }}><b>{name}</b><span>{dials[i].value || '\u00a0'}</span></div>)}
          </div>
          <div className="board-dials" style={{ width: plan.wide * unit }}>
            {DIALS.slice(0, plan.dials).map((name, i) => (
              <button
                key={name} type="button" role="slider" aria-label={name} aria-valuetext={dials[i].value} aria-valuenow={Math.round(dials[i].angle)} className="hub-turn" style={{ position: 'relative', width: (plan.d - 4) * unit, height: (plan.d - 4) * unit }}
                onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); held.current = { i, at: angle(event), far: 0 }; }}
                onPointerMove={(event) => { const h = held.current; if (h?.i !== i) return; const now = angle(event); const by = ((now - h.at + 540) % 360) - 180; h.far += Math.abs(by); if (h.far > 6) turn(i, by); h.at = now; }}
                onPointerUp={() => { if (held.current && held.current.far <= 6) push(i); held.current = null; }}
                onPointerCancel={() => { held.current = null; }}
                onKeyDown={(event) => { const by = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15 }[event.key]; if (by) { event.preventDefault(); turn(i, by); } else if (event.key === 'Enter') push(i); }}
              ><i className="hub-dial" style={{ inset: 0, transform: `rotate(${dials[i].angle}deg)` }} /></button>
            ))}
          </div>
        </>
      )}
      {empty && <p className="board-waits">Waiting for the Stream Deck app</p>}
      <Ways now="deck" go={go} />
    </div>
  );
}
