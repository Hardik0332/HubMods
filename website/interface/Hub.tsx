// The three tabs of the hub. Without functions they are only pictures.
import * as icons from './icons';
import { COLOURS, DECKS, HIGH, KEY, keyAt, PANEL, READINGS_AREA, TASKS, WIDE, WINDOW, type App, type Key, type Rect } from './data';
import './hub.css';

export type Tab = 'deck' | 'display' | 'panel';
const at = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });
const Icon = ({ name, size, stroke = 1.75 }: { name: string; size?: number; stroke?: number }) => {
  const Made = icons[name as keyof typeof icons];
  return <Made size={size} strokeWidth={stroke} aria-hidden />;
};

export function Ways({ now, go }: { now: Tab; go?: (tab: Tab) => void }) {
  return (
    <div className="hub-ways">
      {(['deck', 'display', 'panel'] as const).filter((each) => each !== now).map((each) => {
        const name = each[0].toUpperCase() + each.slice(1);
        return go ? <button key={each} type="button" onClick={() => go(each)}>{name}</button> : <span key={each}>{name}</span>;
      })}
    </div>
  );
}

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
        const inside = (
          <>
            {key.icon[0] === '=' ? <b style={{ fontSize: 29 * part }}>{key.icon.slice(1)}</b> : <Icon name={key.icon} stroke={1.6} />}
            <span style={{ fontSize: 15 * part }}>{key.label}</span>
          </>
        );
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

export function Window({ done, tick, place = WINDOW, hold }: { done: readonly boolean[]; tick?: (i: number) => void; place?: Rect; hold?: React.HTMLAttributes<HTMLElement> }) {
  return (
    <div className="hub-window" style={at(place)}>
      <header {...hold}><span>Today</span><Icon name="ChevronDown" size={20} /><Icon name="Square" size={16} /><Icon name="X" size={20} /></header>
      <ul>
        {TASKS.map(([name], i) => {
          const inside = <><Icon name={done[i] ? 'CircleCheck' : 'Circle'} size={27} stroke={2} />{name}</>;
          return <li key={name}>{tick ? <button type="button" aria-pressed={done[i]} className={done[i] ? 'done' : ''} onClick={() => tick(i)}>{inside}</button> : <div className={done[i] ? 'done' : ''}>{inside}</div>}</li>;
        })}
      </ul>
    </div>
  );
}
const PROGRAMS: [string, string][] = [['Folder', '#d8923c'], ['Globe', '#3a6ea5'], ['SquareTerminal', '#33353a'], ['FileText', '#3d7f6b'], ['Music', '#b4553f'], ['Settings', '#777a80']];
export function Display({ children, go }: { children?: React.ReactNode; go?: (tab: Tab) => void }) {
  return (
    <div className="hub">
      <Paper />
      {children}
      <div className="hub-task">{PROGRAMS.map(([name, colour]) => <i key={name} style={{ background: colour }}><Icon name={name} size={18} /></i>)}<time>10:24</time></div>
      <Ways now="display" go={go} />
    </div>
  );
}

function Art() {
  return (
    <svg viewBox="0 0 100 100" width="100%" height="100%" style={{ stroke: 'none' }}>
      <defs><linearGradient id="hub-art" x2="0" y2="1"><stop stopColor="#f2c48c" /><stop offset=".62" stopColor="#d9824f" /><stop offset="1" stopColor="#7c3b2c" /></linearGradient></defs>
      <rect width="100" height="100" fill="url(#hub-art)" /><circle cx="50" cy="47" r="21" fill="#fbe9cf" />
      <path d="M0 60q25-13 50-3t50-5v48H0z" fill="#a9523a" /><path d="M0 72q30-12 56-2t44-4v34H0z" fill="#6b2f27" /><path d="M0 85q28-9 52-2t48-3v20H0z" fill="#3a1c1c" />
    </svg>
  );
}
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
/** Without `readings` the places of the numbers stay empty: the 3D screen draws them itself. */
export function Panel({ readings, plays = true, second = 78, play, go, ways = true }: { ways?: boolean; readings?: React.Ref<HTMLCanvasElement>; plays?: boolean; second?: number; play?: () => void; go?: (tab: Tab) => void }) {
  const { music, memory } = PANEL;
  const round = { position: 'absolute', left: 116, top: 280, width: 66, height: 66, borderRadius: 66, background: '#f4f3f0', color: '#111', display: 'grid', placeContent: 'center' } as const;
  const inside = <Icon name={plays ? 'Pause' : 'Play'} size={28} stroke={2.4} />;
  return (
    <div className="hub hub-panel">
      <div style={{ position: 'absolute', left: 22, top: 100 }}>
        <div style={{ fontSize: 16, color: '#a5a5aa', display: 'flex', alignItems: 'center', gap: 8 }}><i style={{ width: 9, height: 9, borderRadius: 9, background: '#4ec07f' }} />Demo data</div>
        <div style={{ fontSize: 104, fontWeight: 250, letterSpacing: '-0.045em', lineHeight: 1.08, marginLeft: -5, fontVariantNumeric: 'tabular-nums' }}>10:24</div>
        <div style={{ fontSize: 22, color: '#e2e1de' }}>Friday, 25 December</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 22 }}>
          <Icon name="CloudSun" size={42} stroke={1.5} /><span style={{ fontSize: 42, fontWeight: 300 }}>19°</span>
          <span style={{ fontSize: 16, lineHeight: 1.4, color: '#a5a5aa' }}><b style={{ color: '#f4f3f0', fontWeight: 550 }}>Partly cloudy</b><br />High 24° Low 13°</span>
        </div>
      </div>
      <div className="hub-card" style={at(music)}>
        <div style={{ position: 'absolute', left: 24, top: 24, width: 190, height: 190, borderRadius: 18, overflow: 'hidden' }}><Art /></div>
        <div style={{ position: 'absolute', left: 238, top: 76 }}>
          <div className="hub-label" style={{ color: '#e39b62' }}>NOW PLAYING</div>
          <div style={{ fontSize: 31, fontWeight: 650, letterSpacing: '-0.02em', margin: '7px 0 4px' }}>First Light</div>
          <div style={{ fontSize: 19, color: '#a5a5aa' }}>Demo artist</div>
        </div>
        <div className="hub-bar" style={{ position: 'absolute', left: 24, right: 24, top: 238 }}><i style={{ width: `${(second / 216) * 100}%` }} /></div>
        <div style={{ position: 'absolute', left: 24, right: 24, top: 252, display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#a5a5aa', fontVariantNumeric: 'tabular-nums' }}><span>{clock(second)}</span><span>3:36</span></div>
        <div style={{ position: 'absolute', left: 48, top: 299 }}><Icon name="SkipBack" size={28} stroke={2} /></div>
        {play ? <button type="button" aria-label={plays ? 'Pause' : 'Play'} onClick={play} style={round}>{inside}</button> : <div style={round}>{inside}</div>}
        <div style={{ position: 'absolute', left: 222, top: 299 }}><Icon name="SkipForward" size={28} stroke={2} /></div>
        <div style={{ position: 'absolute', left: 340, right: 28, top: 301, display: 'flex', alignItems: 'center', gap: 16 }}><Icon name="Volume2" size={24} stroke={2} /><div className="hub-bar" style={{ flex: 1 }}><i style={{ width: '42%' }} /></div></div>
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
      {readings && <canvas ref={readings} width={READINGS_AREA.w * 2} height={READINGS_AREA.h * 2} role="img" aria-label="Made-up readings of the PC" style={{ position: 'absolute', ...at(READINGS_AREA) }} />}
      {ways && <Ways now="panel" go={go} />}
    </div>
  );
}
export const Idle = () => <div className="hub" style={{ background: '#0b0b0c' }}><div style={{ position: 'absolute', left: 0, right: 0, top: 206, textAlign: 'center', fontSize: 150, fontWeight: 250, letterSpacing: '-0.04em', color: '#8d8b87' }}>10:24</div></div>;
export const SIZE = { width: WIDE, height: HIGH };
