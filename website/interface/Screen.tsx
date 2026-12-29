'use client';
// What the display shows in the window of the app on the page: everything the app can put there, following every
// choice in the window. It is a page of its own (/try/screen), because the window has a frame for it, as the real
// one has. What was chosen comes from the made-up PC (try/pc.js).
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { chooseSong, playSong, seek, showSong, skip, songVolume, useMusic } from '@/lib/music';
import { hear, hearVolume, switchSound } from '@/lib/sound';
import { useStore } from '@/lib/store';
import { Draw, Frame, PROGRAMS, Sum, type Program } from './Apps';
import { Board, DIALS, type Look } from './Board';
import { DashHub, type DashPage } from './DashHub';
import { SONGS, TASKS, WINDOW, type App, type Key, type Rect } from './data';
import { Display, Icon, Now, Offered, Panel, TABS, Tasks, Ways, type PanelUse, type Tab } from './Hub';
import { CALM, drawReadings, readingsAt, type Readings } from './readings';

type Settings = Look & { mode: Tab; clock: { when: 'never' | 'night' | 'always'; after: number; from: string; to: string }; display: { monitor: string; touch: boolean; button: boolean }; panel: { zoom: number; button: boolean }; dashhub: { button: boolean } };
type Shown = { settings: Settings; app: App; connected: boolean; twelve: boolean; phonebox: string; dashhub: string };
export type Pc = {
  get: () => Shown; listen: (each: () => void) => () => void; open: (app: App) => void; go: (mode: Tab) => void; twelve: (yes: boolean) => void; say: (text: string) => void; tablet: () => void; news: () => void;
  page: { say: (text: string) => void; close: (ends: boolean) => void; small: () => void; seen: () => boolean; sound: { on: () => boolean; turn: (on: boolean) => void; listen: (each: () => void) => () => void } } | null;
  /** The window came into view, or is gone. */
  look?: () => void;
};

const START: Record<Program, Rect> = { tasks: WINDOW, draw: { x: 330, y: 134, w: 640, h: 400 }, sum: { x: 44, y: 134, w: 320, h: 410 } };
const nameOf = (id: Program) => PROGRAMS.find((each) => each.id === id)!.name;

/** The time of the visitor. */
function useNow() {
  const [now, set] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => set((old) => { const next = new Date(); return next.getMinutes() === old.getMinutes() ? old : next; }), 1000); return () => clearInterval(timer); }, []);
  return now;
}

/** When nobody touches the deck for a while, a dim clock covers it. Who has just chosen it sees it at once. */
function useNight(rule: Settings['clock'], on: boolean, now: Date) {
  const [dark, setDark] = useState(false);
  const touched = useRef(0);
  const known = useRef(rule);
  useEffect(() => { touched.current = Date.now(); }, []);
  useEffect(() => {
    if (known.current === rule) return;
    const old = known.current;
    known.current = rule;
    if (JSON.stringify(old) === JSON.stringify(rule)) return;
    if (rule.when === 'never') return setDark(false);
    const timer = setTimeout(() => setDark(true), 500);
    return () => clearTimeout(timer);
  }, [rule]);
  useEffect(() => {
    if (!on) return setDark(false);
    const timer = setInterval(() => {
      const at = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const night = rule.from <= rule.to ? at >= rule.from && at < rule.to : at >= rule.from || at < rule.to;
      if ((rule.when === 'always' || (rule.when === 'night' && night)) && Date.now() - touched.current > rule.after * 60000) setDark(true);
    }, 2000);
    return () => clearInterval(timer);
  }, [on, rule, now]);
  return { dark, touch: () => { touched.current = Date.now(); }, wake: () => { touched.current = Date.now(); setDark(false); } };
}

/** The second monitor: three small programs, whose windows can be moved. */
function Second({ go, say }: { go: (tab: Tab) => void; say: (text: string) => void }) {
  const [done, setDone] = useState<boolean[]>(TASKS.map(([, yes]) => yes));
  const [places, setPlaces] = useState(START);
  const [opened, setOpened] = useState<Program[]>(['tasks']); // the last one is in front
  const [small, setSmall] = useState<Program[]>([]);
  const [big, setBig] = useState<Program | null>(null);
  const glass = useRef<HTMLDivElement>(null);
  const front = (id: Program) => { setOpened((all) => [...all.filter((each) => each !== id), id]); setSmall((all) => all.filter((each) => each !== id)); };
  const under = (x: number, y: number): [number, number] => { const box = glass.current!.getBoundingClientRect(); return [((x - box.left) / box.width) * 1024, ((y - box.top) / box.height) * 600]; };
  const open = (id: Program) => {
    const seen = opened.filter((each) => !small.includes(each));
    if (seen[seen.length - 1] === id) return setSmall([...small, id]);
    front(id);
  };
  return (
    <div ref={glass}>
      <Display go={go} opened={opened} open={open}>
        {PROGRAMS.map(({ id, name }) => opened.includes(id) && !small.includes(id) && (
          <Frame
            key={id} title={name} place={places[id]} big={big === id} away={false} z={opened.indexOf(id) + 1} under={under} leave={() => {}} drop={() => {}}
            move={(x, y) => setPlaces({ ...places, [id]: { ...START[id], x: Math.min(904, Math.max(160 - START[id].w, x)), y: Math.min(500, Math.max(34, y)) } })}
            front={() => { if (opened[opened.length - 1] !== id) front(id); }}
            small={() => { setSmall([...small, id]); say(`${name} is small now. Press it again at the bottom of the display.`); }}
            large={() => setBig(big === id ? null : id)}
            close={() => { setOpened(opened.filter((each) => each !== id)); if (big === id) setBig(null); say(`${name} is closed. Open it again at the bottom of the display.`); }}
          >
            {id === 'tasks' ? <Tasks done={done} tick={(i) => setDone(done.map((yes, k) => (k === i ? !yes : yes)))} /> : id === 'draw' ? <Draw said={say} /> : <Sum said={say} />}
          </Frame>
        ))}
      </Display>
    </div>
  );
}

/** Readings that change a little all the time, like those of a real PC. */
function useReadings(canvas: React.RefObject<HTMLCanvasElement | null>, on: boolean) {
  const [shown, setShown] = useState(() => readingsAt(0));
  const last = useRef(shown);
  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!on || !pen) return;
    const next = () => {
      const { now, past } = last.current;
      const [to, older] = [{ ...now }, { ...past }];
      const go = (name: keyof Readings, by: number, low: number, high: number) => { to[name] = Math.min(high, Math.max(low, now[name] + (Math.random() - 0.5) * by + (CALM[name] * 1.6 - now[name]) * 0.12)); older[name] = [...past[name].slice(1), to[name] * (name === 'net' ? 8 : 1)]; };
      go('cpu', 26, 3, 96); go('gpu', 14, 1, 97); go('ram', 1.6, 34, 76); go('net', 3, 0.1, 12); go('video', 1, 18, 82);
      last.current = { now: to, past: older };
      setShown(last.current);
      drawReadings(pen, last.current);
    };
    drawReadings(pen, last.current);
    // The letters of the page may come a moment later.
    document.fonts.ready.then(() => drawReadings(pen, last.current));
    const timer = setInterval(next, 1000);
    return () => clearInterval(timer);
  }, [canvas, on]);
  return shown;
}

const BUTTONS = [['Lock', 'EyeOff', 'Your PC locks itself.'], ['Screenshot', 'Monitor', 'Your PC takes a picture of its screen.'], ['Files', 'Folder', 'Your PC opens your files.'], ['Browser', 'Globe', 'Your PC opens the browser.'], ['Music', 'Music', 'Your PC opens the music app.']] as const;
const DAYS = [['Sat', 21], ['Sun', 23], ['Mon', 18], ['Tue', 17], ['Wed', 20]] as const;

function Things({ pc }: { pc: Pc }) {
  const { settings, app, connected, twelve, phonebox, dashhub } = useSyncExternalStore(pc.listen, pc.get, pc.get);
  const { mode, display, panel: { zoom } } = settings;
  const now = useNow();
  const night = useNight(settings.clock, mode === 'deck', now);
  const song = useMusic();
  const [values, setValues] = useState([42, 80, 100, 0, 1, 0]);
  const [angles, setAngles] = useState([-60, 40, 0, 110, -20, 75]);
  const [page, setPage] = useState(0);
  const [chosen, setChosen] = useState<Pick<PanelUse, 'warm' | 'detail' | 'list'>>({ warm: false, detail: null, list: false });
  const [dash, setDash] = useState<{ page: DashPage; light: number; quiet: string[]; lit: string[] }>({ page: 'home', light: 80, quiet: ['Mika'], lit: ['Desk lamp', 'Shelf'] });
  const readings = useRef<HTMLCanvasElement>(null);
  const runs = mode === 'panel' ? phonebox === 'running' : mode === 'dashhub' ? dashhub === 'running' : true;
  const measured = useReadings(readings, mode === 'panel' && runs);
  const say = pc.say;

  // The sound is that of the page: its switch counts, and who presses Play turns it on for both.
  useEffect(() => {
    const sound = pc.page?.sound;
    if (!sound) return;
    const follow = () => { if (sound.on() !== useStore.getState().sound) switchSound(sound.on()); };
    follow();
    const off = [sound.listen(follow), useStore.subscribe((state, before) => { if (state.sound !== before.sound && state.sound !== sound.on()) sound.turn(state.sound); })];
    return () => off.forEach((each) => each());
  }, [pc]);
  // A song is only heard while it can be seen.
  useEffect(() => {
    const look = () => showSong(runs && (mode === 'panel' || mode === 'dashhub') && (pc.page?.seen() ?? true));
    look();
    pc.look = look;
    return () => { pc.look = undefined; };
  }, [pc, mode, runs]);

  const offered = (['deck', 'display', 'panel', 'dashhub'] as const).filter((each) => each === 'deck' || settings[each].button);
  // Without any button, the panel and DashHub do not even have one back to the deck.
  const ways: readonly Tab[] = offered.length < 2 && (mode === 'panel' || mode === 'dashhub') ? [] : offered;
  const go = (to: Tab) => pc.go(to);

  const press = (key: Key) => {
    if (key.opens) { pc.open(key.opens); return say(`${key.label} comes to the front on your PC, and the keys follow.`); }
    if (/^Vol/.test(key.label)) { const next = Math.min(100, Math.max(0, song.volume + (key.label === 'Vol +' ? 6 : -6))); songVolume(next / 100); setValues((all) => [next, ...all.slice(1)]); hearVolume(next / 100); }
    say(key.sends ? `Your PC gets ${key.sends}.` : `Your PC would ${key.does}.`);
  };
  const notch = useRef(0);
  const turn = (i: number, by: number) => {
    notch.current += Math.abs(by);
    if (notch.current > 14) { notch.current = 0; hear('notch'); } // a real dial clicks from step to step
    setAngles((all) => all.map((each, k) => (k === i ? each + by : each)));
    setValues((all) => all.map((each, k) => (k !== i ? each : i < 2 ? Math.min(100, Math.max(0, each + by / 5)) : i === 2 ? Math.min(300, Math.max(25, each + by / 3)) : i === 4 ? each : each + by / 24)));
    if (i !== 4) say(`You turn ${['the volume', 'the brightness', 'the zoom', 'the page', '', 'back what you did'][i]}.`);
  };
  const push = (i: number) => {
    hear('key');
    if (i === 4) setValues((all) => all.map((each, k) => (k === 4 ? 1 - each : each)));
    if (i === 2) setValues((all) => all.map((each, k) => (k === 2 ? 100 : each)));
    say([`${DIALS[0]}: you press the dial, and the sound is off or on.`, 'You press the dial: full brightness.', 'You press the dial: 100 % again.', 'You press the dial: back to the top.', values[4] ? 'The microphone is off.' : 'The microphone is on.', 'You press the dial: undone.'][i]);
  };
  const dials = values.map((value, i) => ({ angle: angles[i], value: i < 3 ? `${Math.round(value)} %` : i === 4 ? (value ? 'On' : 'Off') : '' }));

  const player = { song: song.which, volume: song.volume, skip, seek, loud: songVolume };
  const play = () => playSong(!song.plays);

  let shown: React.ReactNode;
  if (mode === 'deck') shown = <Board app={app} look={settings} empty={!connected} press={press} turn={turn} push={push} dials={dials} page={page} flip={(by) => setPage((page + by + 3) % 3)} go={go} />;
  else if (mode === 'display') {
    shown = display.monitor === 'virtual' ? <Second go={go} say={say} /> : (
      <div className="hub" onClick={() => say('Your finger is the mouse on your main screen.')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/textures/monitor-browser.webp" alt="A copy of the main screen: a browser with a website" style={{ position: 'absolute', left: 0, top: 85, width: 1024, height: 429 }} />
        <Ways now="display" go={go} />
      </div>
    );
    if (!display.touch) shown = <div style={{ position: 'relative' }}><div inert>{shown}</div><button type="button" aria-label="The display. Touch is off" onClick={() => say('Touch is off, so the display only shows. Turn it on in the window.')} className="absolute inset-0 z-20 cursor-default" /><div className="absolute inset-x-0 top-0 z-30"><Ways now="display" go={go} /></div></div>;
  } else if (!runs) shown = <div className="hub hub-waits">Waiting for {mode === 'panel' ? 'PhoneBox' : 'DashHub'}<Ways now={mode} go={go} /></div>;
  else if (mode === 'panel') {
    const part = zoom / 125;
    shown = (
      <div style={{ position: 'relative' }}>
        <div className="hub-room" tabIndex={part > 1 ? 0 : -1} role="group" aria-label="The panel">
          <div style={{ width: 1024 * part, height: 600 * part, overflow: 'hidden' }}>
            <div style={{ transform: `scale(${part})`, transformOrigin: '0 0', width: 1024 }}>
              <Panel
                ways={false} readings={readings} plays={song.plays} second={song.second} play={play} player={player}
                use={{
                  ...chosen, half: twelve, now: measured.now, past: measured.past,
                  set: ({ half, ...what }) => { if (half !== undefined) pc.twelve(half); setChosen({ ...chosen, ...what }); },
                  song: (which) => { chooseSong(which); setChosen({ ...chosen, list: false }); },
                }}
              />
            </div>
          </div>
          {part < 1 && (
            <>
              <div className="hub-more-cards hub" style={{ position: 'absolute', left: 16, top: 474, width: 992, height: 110, gridTemplateColumns: 'repeat(5, 1fr)', background: 'none' }}>
                {BUTTONS.map(([name, icon, says]) => <button key={name} type="button" onClick={() => say(says)}><Icon name={icon} size={30} stroke={1.8} />{name}</button>)}
              </div>
              <div className="hub-more-cards hub" style={{ position: 'absolute', left: 816, top: 13, width: 192, height: 449, gridTemplateRows: 'repeat(5, 1fr)', background: 'none' }}>
                {DAYS.map(([day, high]) => <div key={day} style={{ flexDirection: 'row', gap: 16, fontSize: 18 }}><span style={{ width: 38 }}>{day}</span><Icon name="CloudSun" size={27} stroke={1.7} />{chosen.warm ? Math.round(high * 1.8 + 32) : high}°</div>)}
              </div>
            </>
          )}
        </div>
        <Ways now="panel" go={go} />
      </div>
    );
  } else {
    const lamp = (name: string) => setDash({ ...dash, lit: dash.lit.includes(name) ? dash.lit.filter((each) => each !== name) : [...dash.lit, name] });
    shown = (
      <DashHub
        go={go} plays={song.plays} second={song.second} play={play} player={player}
        use={{
          page: dash.page, quiet: dash.quiet, light: dash.lit.includes('Desk lamp') ? dash.light : 0,
          open: (to) => setDash({ ...dash, page: to }),
          app: (name) => { if (name !== 'desktop') pc.open(name); say(name === 'desktop' ? 'Your PC shows the desktop.' : `Your PC opens the ${{ browser: 'browser', code: 'code editor', document: 'document' }[name]}.`); },
          dim: (share) => setDash({ ...dash, light: Math.round(share * 100), lit: share ? [...new Set([...dash.lit, 'Desk lamp'])] : dash.lit.filter((each) => each !== 'Desk lamp') }),
          lamps: ['Desk lamp', 'Shelf', 'Light strip', 'Floor lamp'].map((name) => ({ name, says: name, on: dash.lit.includes(name) })), lamp,
          hush: (name) => setDash({ ...dash, quiet: dash.quiet.includes(name) ? dash.quiet.filter((each) => each !== name) : [...dash.quiet, name] }),
          song: chooseSong,
        }}
      />
    );
  }
  return (
    <Now value={now}>
      <Offered value={ways}>
        <div
          className="relative h-[600px] w-[1024px] overflow-hidden bg-black" role="group" aria-label={`The display shows ${TABS.find(([id]) => id === mode)![1]}`} data-mode={mode}
          onPointerDownCapture={(event) => { night.touch(); const button = (event.target as Element).closest('button'); if (button && !button.classList.contains('hub-turn')) hear(button.classList.contains('hub-key') ? 'key' : 'tap'); }}
          onKeyDownCapture={night.touch}
        >
          {shown}
          {mode === 'deck' && night.dark && <button type="button" className="hub-night" aria-label="Dim clock. Press to see the keys again" onClick={night.wake}>{String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}</button>}
        </div>
      </Offered>
    </Now>
  );
}

/** Waits for the made-up PC: without the window around it, there is nothing to show. */
export function Screen() {
  const [pc, setPc] = useState<Pc | null>(null);
  useEffect(() => { const found = window.parent === window ? null : (window.parent as Window & { pc?: Pc }).pc; if (found) setPc(found); }, []);
  return pc ? <Things pc={pc} /> : <div className="h-[600px] w-[1024px] bg-black" />;
}
