// DashHub on the hub: a dashboard of cards, drawn for this website in the manner of the real one, which is a program
// by Alexis Thierry-Bellefond. Without functions it is only a picture, without what changes on the card of the song.
import { clock, DASH, SONGS, type Rect } from './data';
import { Icon, useTime, Ways, type Player, type Tab } from './Hub';

export type DashPage = 'home' | 'music' | 'lights' | 'talk';
export type Lamp = { name: string; says: string; on: boolean };
/** What was chosen, and what changes it. */
export type DashUse = {
  page: DashPage; open: (page: DashPage) => void;
  /** The apps on the monitor. */
  app: (name: (typeof APPS)[number][0]) => void;
  /** How bright the lamp on the desk is, and all lamps of the room. */
  light: number; dim: (share: number) => void; lamps: Lamp[]; lamp: (name: string) => void;
  /** Who in the voice chat cannot be heard now. */
  quiet: string[]; hush: (name: string) => void;
  song: (which: number) => void;
};
const PAGES: [DashPage, string, string][] = [['home', 'House', 'First page'], ['music', 'Music', 'Music'], ['lights', 'Lightbulb', 'Lights'], ['talk', 'MessageSquare', 'Voice chat']];
export const APPS = [['browser', 'Browser', 'Globe', '#3f7fe0'], ['code', 'Code', 'CodeXml', '#2f9e8f'], ['document', 'Document', 'FileText', '#c9793f'], ['desktop', 'Desktop', 'Monitor', '#6b5bd0']] as const;
const VOICES = [['Nova', '#d98f4e'], ['Mika', '#4e8fd9'], ['Sol', '#59a86a'], ['Juno', '#a86ac0']] as const;
const at = ({ x, y, w, h }: Rect) => ({ left: x, top: y, width: w, height: h });
const all: Rect = { x: DASH.clock.x, y: DASH.clock.y, w: 940, h: 542 };

export function DashHub({ go, player, play, plays = false, second = 0, use }: { go?: (tab: Tab) => void; player?: Player; play?: () => void; plays?: boolean; second?: number; use?: DashUse }) {
  const page = use?.page ?? 'home';
  const { time, day } = useTime();
  const { name, by, long, cover } = SONGS[player?.song ?? 0];
  const reach = (label: string, value: number, to: (share: number) => void) => <input type="range" min={0} max={100} value={Math.round(value)} aria-label={label} onChange={(event) => to(Number(event.target.value) / 100)} className="hub-reach" />;
  const picture = (size: number, from: string, round = 16) => (from ? <i style={{ display: 'block', width: size, height: size, borderRadius: round, background: from }} /> : /* eslint-disable-next-line @next/next/no-img-element */ <img src="/textures/cover.webp" alt="" width={size} height={size} style={{ display: 'block', borderRadius: round }} />);
  /** A card that is a slider: its colour reaches as far as its value. */
  const slider = (place: Rect, icon: string, label: string, value: number, to?: (share: number) => void) => (
    <div className="dash-card dash-slide" style={at(place)}>
      <i style={{ width: `${value}%` }} />
      <Icon name={icon} size={30} stroke={1.8} /><span><b>{label}</b><br />{value ? `${Math.round(value)} %` : 'Off'}</span>
      {to && <input type="range" min={0} max={100} value={Math.round(value)} aria-label={label} onChange={(event) => to(Number(event.target.value) / 100)} />}
    </div>
  );
  const voice = ([who, colour]: (typeof VOICES)[number], i: number) => {
    const off = use?.quiet.includes(who) ?? i === 1;
    const inside = <><i style={{ background: colour }}>{who[0]}</i><span>{who}</span><Icon name={off ? 'MicOff' : 'Mic'} size={20} stroke={1.9} /></>;
    const look = { className: 'dash-voice', 'data-talks': i === 0 && !off };
    return use ? <button key={who} type="button" {...look} aria-pressed={off} aria-label={`${off ? 'Hear' : 'Mute'} ${who}`} onClick={() => use.hush(who)}>{inside}</button> : <div key={who} {...look}>{inside}</div>;
  };
  return (
    <div className="hub hub-dash">
      <div className="dash-rail" style={at(DASH.rail)}>
        {PAGES.map(([id, icon, label]) => (use ? <button key={id} type="button" aria-label={label} aria-pressed={page === id} onClick={() => use.open(id)}><Icon name={icon} size={24} stroke={1.9} /></button> : <span key={id} data-on={id === 'home'}><Icon name={icon} size={24} stroke={1.9} /></span>))}
      </div>
      {page === 'home' && (
        <>
          <div className="dash-card" style={at(DASH.clock)}><b style={{ position: 'absolute', left: 24, top: 18, fontSize: 92, lineHeight: '94px', fontWeight: 450, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{time}</b><span style={{ position: 'absolute', left: 28, top: 119, fontSize: 19 }}>{day}</span></div>
          <div className="dash-card" style={{ ...at(DASH.weather), display: 'flex', alignItems: 'center', gap: 16, padding: '0 26px' }}><Icon name="CloudSun" size={38} stroke={1.6} /><b style={{ fontSize: 40, fontWeight: 400 }}>19°</b><span style={{ fontSize: 17, lineHeight: 1.35 }}><b>Partly cloudy</b><br />13° to 24°</span></div>
          <div className="dash-card" style={at(DASH.music)}>
            <div style={{ position: 'absolute', left: 16, top: 16 }}>{picture(148, cover)}</div>
            {player && <div style={{ position: 'absolute', left: 180, top: 36, whiteSpace: 'nowrap' }}><b style={{ display: 'block', fontSize: 25, lineHeight: '32px', letterSpacing: '-0.01em' }}>{name}</b><span style={{ display: 'block', fontSize: 17, lineHeight: '24px' }}>{by}</span></div>}
            {player ? <button type="button" aria-label="Song before" onClick={() => player.skip(-1)} style={{ position: 'absolute', left: 172, top: 104, padding: 16 }}><Icon name="SkipBack" size={26} stroke={2} /></button> : <div style={{ position: 'absolute', left: 188, top: 120 }}><Icon name="SkipBack" size={26} stroke={2} /></div>}
            {play && <button type="button" aria-label={plays ? 'Pause' : 'Play'} onClick={play} className="dash-play" style={{ position: 'absolute', left: 236, top: 105 }}><Icon name={plays ? 'Pause' : 'Play'} size={26} stroke={2.2} /></button>}
            {player ? <button type="button" aria-label="Next song" onClick={() => player.skip(1)} style={{ position: 'absolute', left: 312, top: 104, padding: 16 }}><Icon name="SkipForward" size={26} stroke={2} /></button> : <div style={{ position: 'absolute', left: 328, top: 120 }}><Icon name="SkipForward" size={26} stroke={2} /></div>}
            <div className="hub-bar" style={{ position: 'absolute', left: 18, right: 18, top: 200 }}><i style={{ width: `${(second / long) * 100}%`, background: '#d4808b' }} /></div>
            {player && <div style={{ position: 'absolute', left: 18, right: 18, top: 184 }}>{reach('Place in the song', (second / long) * 100, player.seek)}</div>}
            {player && <div style={{ position: 'absolute', left: 18, right: 18, top: 214, display: 'flex', justifyContent: 'space-between', fontSize: 15, lineHeight: '18px', fontVariantNumeric: 'tabular-nums', pointerEvents: 'none' }}><span>{clock(second)}</span><span>{clock(long)}</span></div>}
          </div>
          {APPS.map(([id, label, icon, colour], i) => {
            const place = at({ ...DASH.apps, x: DASH.apps.x + i * 119, w: 107 });
            const inside = <><i style={{ background: colour }}><Icon name={icon} size={30} stroke={1.8} /></i>{label}</>;
            return use ? <button key={id} type="button" className="dash-card dash-app" style={place} onClick={() => use.app(id)}>{inside}</button> : <div key={id} className="dash-card dash-app" style={place}>{inside}</div>;
          })}
          <div className="dash-card" style={{ ...at(DASH.talk), padding: '10px 10px 0' }}><div className="dash-head"><Icon name="Volume2" size={18} stroke={2} />Friends<span>4</span></div>{VOICES.slice(0, 2).map(voice)}</div>
          {slider(DASH.light, 'Lightbulb', 'Desk lamp', use?.light ?? 80, use?.dim)}
          {slider(DASH.sound, 'Volume2', 'PC sound', player?.volume ?? 42, player?.loud)}
        </>
      )}
      {use && page !== 'home' && (
        <div className="dash-card dash-page" style={at(all)}>
          <h3>{{ music: 'Music', lights: 'Lights on the desk', talk: 'Friends' }[page]}</h3>
          {page === 'music' && SONGS.map((each, i) => <button key={each.name} type="button" className="dash-row" aria-pressed={i === (player?.song ?? 0)} onClick={() => use.song(i)}>{picture(76, each.cover, 12)}<span><b>{each.name}</b><br />{each.by}</span><em>{clock(each.long)}</em></button>)}
          {page === 'lights' && <div className="dash-lamps">{use.lamps.map(({ name: lamp, says, on }) => <button key={lamp} type="button" aria-label={says} aria-pressed={on} onClick={() => use.lamp(lamp)}><Icon name="Lightbulb" size={34} stroke={1.7} /><b>{says}</b>{on ? 'On' : 'Off'}</button>)}</div>}
          {page === 'talk' && VOICES.map(voice)}
        </div>
      )}
      <Ways now="dashhub" go={go} />
    </div>
  );
}
