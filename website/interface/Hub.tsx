// The tabs of the hub. DashHub has a file of its own. Without functions they are only pictures.
import { createContext, useContext, useRef } from 'react';
import type { Past, Readings } from './readings';
import * as icons from './icons';
import { PROGRAMS as OWN, type Program } from './Apps';
import { clock, COLOURS, DECKS, HIGH, KEY, keyAt, NUMBERS_AREA, PANEL, SONGS, TASKS, WIDE, WINDOW, type App, type Key, type Rect } from './data';
import './hub.css';

export type Tab = 'deck' | 'display' | 'panel' | 'dashhub';
export const TABS: [Tab, string][] = [['deck', 'Deck'], ['display', 'Display'], ['panel', 'Panel'], ['dashhub', 'DashHub']];
/** The time and the day. In the film they are always the same, and in the window of the app those of the visitor. */
const FILM = new Date(2026, 11, 25, 10, 24);
export const Now = createContext(FILM);
export function useTime(half = false) {
  const now = useContext(Now);
  const [hour, minute] = [now.getHours(), String(now.getMinutes()).padStart(2, '0')];
  const day = (how: Intl.DateTimeFormatOptions) => now.toLocaleDateString('en-GB', how);
  return { time: `${half ? hour % 12 || 12 : String(hour).padStart(2, '0')}:${minute}`, part: hour < 12 ? 'AM' : 'PM', day: `${day({ weekday: 'long' })}, ${now.getDate()} ${day({ month: 'long' })}`, short: `${day({ weekday: 'short' })} ${now.getDate()} ${day({ month: 'short' }).slice(0, 3)}` };
}
/** Which of the small buttons the display has. The app lets everybody choose. */
export const Offered = createContext<readonly Tab[]>(['deck', 'display', 'panel', 'dashhub']);
const at = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });
export const Icon = ({ name, size, stroke = 1.75 }: { name: string; size?: number; stroke?: number }) => {
  const Made = icons[name as keyof typeof icons];
  return <Made size={size} strokeWidth={stroke} aria-hidden />;
};

export function Ways({ now, go }: { now: Tab; go?: (tab: Tab) => void }) {
  const offered = useContext(Offered);
  const others = TABS.filter(([each]) => each !== now && offered.includes(each));
  if (!others.length) return null;
  return (
    <div className="hub-ways" data-now={now}>
      {others.map(([each, name]) => (go ? <button key={each} type="button" onClick={() => go(each)}>{name}</button> : <span key={each}>{name}</span>))}
    </div>
  );
}

/** What stands on a key. part: how large, compared with the usual one. */
export const Face = ({ of: { icon, label }, part }: { of: Key; part: number }) => (
  <>
    {icon[0] === '=' ? <b style={{ fontSize: 29 * part }}>{icon.slice(1)}</b> : <Icon name={icon} stroke={1.6} />}
    <span style={{ fontSize: 15 * part }}>{label}</span>
  </>
);

/** `large`: 5 x 3 keys, HubMods' own layout for smaller screens. */
export function Deck({ app, press, large = false, go }: { app: App; press?: (key: Key) => void; large?: boolean; go?: (tab: Tab) => void }) {
  // The large layout has no room for all: the first ones, and the keys that change the app.
  const keys = large ? [...DECKS[app].slice(0, 12), DECKS[app][24], DECKS[app][25], DECKS[app][27]] : DECKS[app];
  const size = large ? 170 : KEY;
  const place = (i: number): Rect => (large ? { x: 63 + (i % 5) * 182, y: 46 + Math.floor(i / 5) * 182, w: size, h: size } : keyAt(i));
  const part = size / KEY;
  return (
    <div className="hub">
      {keys.map((key, i) => {
        const [from, to] = COLOURS[key.colour];
        const inside = <Face of={key} part={part} />;
        const look = { className: 'hub-key', style: { ...at(place(i)), background: `linear-gradient(135deg, ${from}, ${to})` } };
        const down = (event: React.SyntheticEvent<HTMLElement>, yes: boolean) => event.currentTarget.classList.toggle('down', yes);
        return press ? (
          <button key={i} type="button" {...look} onPointerDown={(e) => down(e, true)} onPointerUp={(e) => down(e, false)} onPointerLeave={(e) => down(e, false)} onPointerCancel={(e) => down(e, false)} onClick={() => press(key)}>{inside}</button>
        ) : <div key={i} {...look}>{inside}</div>;
      })}
      <Ways now="deck" go={go} />
    </div>
  );
}

/** The app's other layouts, only as pictures: 8 keys with an info bar, with 4 dials, or 36 keys with 6 dials. */
export function Mixed({ kind, press, turn, dials, go }: { kind: 'info' | 'dials' | 'xl'; press?: (key: Key) => void; turn?: (i: number, by: number) => void; dials?: { value: string; angle: number }[]; go?: (tab: Tab) => void }) {
  const held = useRef<{ i: number; at: number } | null>(null);
  const { time, short } = useTime();
  /** Which way a finger lies from the middle of a dial, in degrees. */
  const angle = (event: React.PointerEvent) => { const { left, top, width, height } = event.currentTarget.getBoundingClientRect(); return (Math.atan2(event.clientY - top - height / 2, event.clientX - left - width / 2) * 180) / Math.PI; };
  const [across, down, size, left, top, step] = { info: [4, 2, 206, 78, 40, 220], dials: [4, 2, 150, 107, 34, 220], xl: [9, 4, 92, 27, 30, 109] }[kind];
  const all = [...DECKS.browser.slice(0, 24), ...DECKS.document.slice(0, 6), ...DECKS.browser.slice(26)];
  const turns = [['Volume', '42 %'], ['Brightness', '80 %'], ['Zoom', '100 %'], ['Scroll', ''], ['Microphone', 'On'], ['Undo', '']];
  const bar = { info: { x: 336, y: 504, w: 352, h: 72 }, dials: { x: 72, y: 368, w: 880, h: 68 }, xl: { x: 27, y: 452, w: 964, h: 50 } }[kind];
  const count = { info: 0, dials: 4, xl: 6 }[kind];
  const round = kind === 'xl' ? 74 : 124;
  const Tag = press ? 'button' : 'div';
  return (
    <div className="hub">
      {Array.from({ length: across * down }, (_, i) => {
        const key = kind === 'xl' ? all[i] : kind === 'info' ? DECKS.code[[0, 1, 3, 7, 8, 9, 10, 23][i]] : DECKS.browser[[0, 1, 2, 3, 4, 11, 13, 27][i]];
        const [from, to] = COLOURS[key.colour];
        const part = size / KEY;
        const high = kind === 'info' ? 224 : kind === 'dials' ? 164 : 105;
        return (
          <Tag key={i} {...(press ? { type: 'button' as const, onClick: () => press(key) } : {})} className="hub-key" style={{ ...at({ x: left + (i % across) * step, y: top + Math.floor(i / across) * high, w: size, h: size }), background: `linear-gradient(135deg, ${from}, ${to})` }}>
            <Face of={key} part={part} />
          </Tag>
        );
      })}
      <div className={`hub-strip ${kind === 'xl' ? 'six' : ''}`} style={at(bar)}>
        {kind === 'info' ? <div style={{ gridAutoFlow: 'column', justifyContent: 'space-between', alignItems: 'center', fontSize: 30 }}>{time}<em style={{ fontSize: 20 }}>{short}</em></div> : turns.slice(0, count).map(([name, value], i) => <div key={name} style={{ gridAutoFlow: 'column', justifyContent: 'space-between' }}>{name}<em>{dials?.[i]?.value ?? value}</em></div>)}
      </div>
      {Array.from({ length: count }, (_, i) => {
        const place = { left: bar.x + (bar.w / count) * (i + 0.5) - round / 2, top: kind === 'xl' ? 514 : 454, width: round, height: round };
        const look = (by: number) => ({ transform: `rotate(${by}deg)` });
        if (!turn) return <i key={i} className="hub-dial" style={{ ...place, ...look([-60, 40, 0, 110, -20, 75][i]) }} />;
        return (
          <button
            key={i} type="button" role="slider" aria-label={turns[i][0]} aria-valuetext={dials?.[i]?.value} aria-valuenow={dials?.[i]?.angle ?? 0} className="hub-turn" style={place}
            onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); held.current = { i, at: angle(event) }; }}
            onPointerMove={(event) => { const h = held.current; if (h?.i !== i) return; const now = angle(event); turn(i, ((now - h.at + 540) % 360) - 180); h.at = now; }}
            onPointerUp={() => { held.current = null; }} onPointerCancel={() => { held.current = null; }}
            onKeyDown={(event) => { const by = { ArrowRight: 15, ArrowUp: 15, ArrowLeft: -15, ArrowDown: -15 }[event.key]; if (by) { event.preventDefault(); turn(i, by); } }}
          ><i className="hub-dial" style={{ inset: 0, ...look(dials?.[i]?.angle ?? 0) }} /></button>
        );
      })}
      {go && <Ways now="deck" go={go} />}
      {kind === 'info' && [78, 712].map((x, i) => <div key={x} className="hub-point" style={{ left: x, top: 504, width: 234, height: 72 }}><Icon name={i ? 'ChevronRight' : 'ChevronLeft'} size={44} stroke={2.4} /></div>)}
    </div>
  );
}

/** The wallpaper, the same photograph as on the monitor. */
function Paper() {
  return (
    <picture>
      <source media="(max-width: 600px)" srcSet="/textures/wallpaper-phone.webp" />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/textures/wallpaper.webp" alt="" className="hub-paper" />
    </picture>
  );
}

export function Tasks({ done, tick }: { done: readonly boolean[]; tick?: (i: number) => void }) {
  return (
    <ul>
      {TASKS.map(([name], i) => {
        const inside = <><Icon name={done[i] ? 'CircleCheck' : 'Circle'} size={27} stroke={2} />{name}</>;
        return <li key={name}>{tick ? <button type="button" aria-pressed={done[i]} className={done[i] ? 'done' : ''} onClick={() => tick(i)}>{inside}</button> : <div className={done[i] ? 'done' : ''}>{inside}</div>}</li>;
      })}
    </ul>
  );
}

export function Window({ done, tick, place = WINDOW, hold }: { done: readonly boolean[]; tick?: (i: number) => void; place?: Rect; hold?: React.HTMLAttributes<HTMLElement> }) {
  return (
    <div className="hub-window" style={at(place)}>
      <header {...hold}><span>To do</span><Icon name="ChevronDown" size={20} /><Icon name="Square" size={16} /><Icon name="X" size={20} /></header>
      <Tasks done={done} tick={tick} />
    </div>
  );
}
export function Display({ children, go, open, opened = [] }: { children?: React.ReactNode; go?: (tab: Tab) => void; open?: (id: Program) => void; opened?: Program[] }) {
  const { time } = useTime();
  return (
    <div className="hub">
      <Paper />
      {children}
      <div className="hub-task">{OWN.map(({ id, name, icon, colour }) => { const inside = <><i style={{ background: colour }}><Icon name={icon} size={18} /></i>{name}</>; return open ? <button key={id} type="button" onClick={() => open(id)} aria-pressed={opened.includes(id)} className="hub-open">{inside}</button> : <span key={id} aria-pressed={opened.includes(id)} className="hub-open">{inside}</span>; })}<time>{time}</time></div>
      <Ways now="display" go={go} />
    </div>
  );
}

/** Without `player` the places of the numbers and of the song stay empty: the 3D screen draws them itself. */
/** What was chosen on the panel, and what changes it. */
export type PanelUse = { half: boolean; warm: boolean; detail: Measure | null; list: boolean; now: Readings; past: Past; set: (what: Partial<Pick<PanelUse, 'half' | 'warm' | 'detail' | 'list'>>) => void; song: (which: number) => void };
export type Measure = 'cpu' | 'gpu' | 'ram' | 'net';
const MEASURES = { cpu: ['Processor', '#3fc9b5', '%'], gpu: ['Graphics card', '#9ccc4e', '%'], ram: ['Memory', '#c7a6f2', '%'], net: ['Network', '#f0a948', 'MB/s'] } as const;
export type Player = { song: number; volume: number; skip: (by: number) => void; seek: (share: number) => void; loud: (share: number) => void };
export function Panel({ readings, plays = false, second = 0, play, go, ways = true, player, use }: { use?: PanelUse; ways?: boolean; readings?: React.Ref<HTMLCanvasElement>; plays?: boolean; second?: number; play?: () => void; go?: (tab: Tab) => void; player?: Player }) {
  const { name, by, long, cover } = SONGS[player?.song ?? 0];
  const { time, part, day } = useTime(use?.half);
  /** A bar that can be moved with a finger, a little higher than it looks. */
  const reach = (label: string, value: number, to: (share: number) => void) => <input type="range" min={0} max={100} value={Math.round(value)} aria-label={label} onChange={(event) => to(Number(event.target.value) / 100)} className="hub-reach" />;
  const { music, memory } = PANEL;
  const round = { position: 'absolute', left: 116, top: 280, width: 66, height: 66, borderRadius: 66, background: '#f4f3f0', color: '#111', display: 'grid', placeContent: 'center' } as const;
  const inside = <Icon name={plays ? 'Pause' : 'Play'} size={28} stroke={2.4} />;
  return (
    <div className="hub hub-panel">
      <div style={{ position: 'absolute', left: 22, top: 100 }}>
        <div style={{ fontSize: 16, color: '#a5a5aa', display: 'flex', alignItems: 'center', gap: 8 }}><i style={{ width: 9, height: 9, borderRadius: 9, background: '#4ec07f' }} />Demo data</div>
        <div style={{ fontSize: 104, fontWeight: 250, letterSpacing: '-0.045em', lineHeight: 1.08, marginLeft: -5, fontVariantNumeric: 'tabular-nums' }}>{time}{use?.half && <span style={{ fontSize: 24, fontWeight: 500, letterSpacing: 0, marginLeft: 10 }}>{part}</span>}</div>
        <div style={{ fontSize: 22, color: '#e2e1de' }}>{day}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 22 }}>
          <Icon name="CloudSun" size={42} stroke={1.5} /><span style={{ fontSize: 42, fontWeight: 300 }}>{use?.warm ? '66°' : '19°'}</span>
          <span style={{ fontSize: 16, lineHeight: 1.4, color: '#a5a5aa' }}><b style={{ color: '#f4f3f0', fontWeight: 550 }}>Partly cloudy</b><br />{use?.warm ? 'High 75° Low 55°' : 'High 24° Low 13°'}</span>
        </div>
      </div>
      <div className="hub-card" style={at(music)}>
        <div style={{ position: 'absolute', left: 24, top: 24, width: 190, height: 190, borderRadius: 18, overflow: 'hidden' }}>{cover ? <i style={{ display: 'block', height: 190, background: cover }} /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src="/textures/cover.webp" alt="" width={190} height={190} />}</div>
        <div style={{ position: 'absolute', left: 238, top: 76 }}>
          <div className="hub-label" style={{ color: '#e39b62' }}>NOW PLAYING</div>
          <div style={{ fontSize: 31, fontWeight: 650, letterSpacing: '-0.02em', margin: '7px 0 4px' }}>{player && name}</div>
          <div style={{ fontSize: 19, color: '#a5a5aa' }}>{player && by}</div>
        </div>
        <div className="hub-bar" style={{ position: 'absolute', left: 24, right: 24, top: 238 }}><i style={{ width: `${(second / long) * 100}%` }} /></div>
        {player && <div style={{ position: 'absolute', left: 24, right: 24, top: 222 }}>{reach('Place in the song', (second / long) * 100, player.seek)}</div>}
        <div style={{ position: 'absolute', left: 24, right: 24, top: 252, display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#a5a5aa', fontVariantNumeric: 'tabular-nums' }}>{player && <><span>{clock(second)}</span><span>{clock(long)}</span></>}</div>
        {use && <button type="button" className="hub-part" aria-label="Choose a song" onClick={() => use.set({ list: true })} style={{ left: 24, top: 24, width: 600, height: 190 }} />}
        {use?.list && (
          <div className="hub-list">
            <div className="hub-label" style={{ color: '#e39b62', margin: '2px 14px 12px' }}>CHOOSE A SONG</div>
            {SONGS.map((each, i) => <button key={each.name} type="button" aria-pressed={i === (player?.song ?? 0)} onClick={() => use.song(i)}><i style={{ width: 58, height: 58, borderRadius: 10, background: each.cover || '#d9d8d4 url(/textures/cover.webp) center / cover' }} /><span style={{ flex: 1, fontSize: 22, fontWeight: 600 }}>{each.name}<br /><span style={{ fontSize: 16, fontWeight: 400, color: '#a5a5aa' }}>{each.by}</span></span><span style={{ fontSize: 16, color: '#a5a5aa' }}>{clock(each.long)}</span></button>)}
          </div>
        )}
        {player ? <button type="button" aria-label="Song before" onClick={() => player.skip(-1)} style={{ position: 'absolute', left: 34, top: 285, padding: 14 }}><Icon name="SkipBack" size={28} stroke={2} /></button> : <div style={{ position: 'absolute', left: 48, top: 299 }}><Icon name="SkipBack" size={28} stroke={2} /></div>}
        {play ? <button type="button" aria-label={plays ? 'Pause' : 'Play'} onClick={play} style={round}>{inside}</button> : null}
        {player ? <button type="button" aria-label="Next song" onClick={() => player.skip(1)} style={{ position: 'absolute', left: 208, top: 285, padding: 14 }}><Icon name="SkipForward" size={28} stroke={2} /></button> : <div style={{ position: 'absolute', left: 222, top: 299 }}><Icon name="SkipForward" size={28} stroke={2} /></div>}
        <div style={{ position: 'absolute', left: 340, right: 28, top: 301, display: 'flex', alignItems: 'center', gap: 16 }}><Icon name="Volume2" size={24} stroke={2} /><div style={{ flex: 1, position: 'relative' }}><div className="hub-bar"><i style={{ width: `${player?.volume ?? 42}%` }} /></div>{player && <div style={{ position: 'absolute', inset: '-19px 0 auto' }}>{reach('Volume', player.volume, player.loud)}</div>}</div></div>
      </div>
      {([['cpu', 'CPU', '#3fc9b5'], ['gpu', 'GPU', '#9ccc4e'], ['ram', 'RAM', '#c7a6f2'], ['net', 'NETWORK', '#f0a948']] as const).map(([name, label, colour]) => (
        <div key={name} className="hub-card" style={at(PANEL[name])}><div className="hub-label" style={{ position: 'absolute', left: 16, top: 14, color: colour }}>{label}</div></div>
      ))}
      <div className="hub-card" style={at(memory)}>
        <div className="hub-label" style={{ position: 'absolute', left: 20, top: 16, color: '#c7a6f2' }}>MEMORY</div>
        {['RAM', 'Graphics memory', 'Disk C:'].map((name, i) => (
          <div key={name} style={{ position: 'absolute', left: 20, right: 20, top: 45 + i * 44 }}>
            <div style={{ fontSize: 15, lineHeight: '18px', color: '#c9c8c5' }}>{name}</div>
            <div className="hub-bar" style={{ height: 7, marginTop: 7 }} />
          </div>
        ))}
      </div>
      {use && (
        <>
          <button type="button" className="hub-part" aria-label={use.half ? 'Clock with 24 hours' : 'Clock with 12 hours'} onClick={() => use.set({ half: !use.half })} style={{ left: 10, top: 92, width: 322, height: 170 }} />
          <button type="button" className="hub-part" aria-label={use.warm ? 'Weather in Celsius' : 'Weather in Fahrenheit'} onClick={() => use.set({ warm: !use.warm })} style={{ left: 10, top: 268, width: 322, height: 74 }} />
          {(['cpu', 'gpu', 'ram', 'net'] as const).map((name) => <button key={name} type="button" className="hub-part" aria-label={`More about ${MEASURES[name][0]}`} aria-pressed={use.detail === name} onClick={() => use.set({ detail: use.detail === name ? null : name })} style={at(PANEL[name])} />)}
          {use.detail && (() => {
            const [title, colour, unit] = MEASURES[use.detail];
            const all = use.past[use.detail];
            return (
              <div className="hub-more" style={{ ...at(memory), zIndex: 3 }}>
                <div className="hub-label" style={{ color: colour }}>{title.toUpperCase()}</div>
                <div style={{ fontSize: 50, fontWeight: 300, lineHeight: 1.1, marginTop: 14, fontVariantNumeric: 'tabular-nums' }}>{use.now[use.detail].toFixed(use.detail === 'net' ? 1 : 0)}<span style={{ fontSize: 20, marginLeft: 8, color: '#a5a5aa' }}>{unit}</span></div>
                <div style={{ fontSize: 15, color: '#a5a5aa', marginTop: 6 }}>The last {all.length} seconds</div>
                <svg width="390" height="124" viewBox="0 0 390 124" preserveAspectRatio="none" style={{ position: 'absolute', right: 22, top: 40 }} aria-hidden>
                  <polyline points={`0,124 ${all.map((each, i) => `${((i * 390) / (all.length - 1)).toFixed(1)},${(118 - Math.min(110, each * 1.1)).toFixed(1)}`).join(' ')} 390,124`} fill={`${colour}2b`} stroke="none" />
                  <polyline points={all.map((each, i) => `${((i * 390) / (all.length - 1)).toFixed(1)},${(118 - Math.min(110, each * 1.1)).toFixed(1)}`).join(' ')} fill="none" stroke={colour} strokeWidth="3" />
                </svg>
                <button type="button" aria-label="Close" onClick={() => use.set({ detail: null })} style={{ position: 'absolute', right: 8, top: 4, padding: 10 }}><Icon name="X" size={20} /></button>
              </div>
            );
          })()}
        </>
      )}
      {readings && <canvas ref={readings} width={NUMBERS_AREA.w * 2} height={NUMBERS_AREA.h * 2} role="img" aria-label="Made-up readings of the PC" style={{ position: 'absolute', ...at(NUMBERS_AREA) }} />}
      {ways && <Ways now="panel" go={go} />}
    </div>
  );
}
export const Idle = () => <div className="hub" style={{ background: '#0b0b0c' }}><div style={{ position: 'absolute', left: 0, right: 0, top: 206, textAlign: 'center', fontSize: 150, fontWeight: 250, letterSpacing: '-0.04em', color: '#8d8b87' }}>10:24</div></div>;
export const SIZE = { width: WIDE, height: HIGH };
