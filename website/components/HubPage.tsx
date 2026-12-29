'use client';
// The hub as a real page: laid exactly on the glass of the 3D hub while that can be touched.
import { useEffect, useRef, useState } from 'react';
import { Draw, Frame, PROGRAMS, Sum, type Program } from '@/interface/Apps';
import { SONGS, TASKS, WINDOW, type App, type Key, type Rect } from '@/interface/data';
import { DashHub, type DashPage } from '@/interface/DashHub';
import { paintWindow } from '@/interface/paint';
import { Deck, Display, Mixed, Panel, Tasks, type PanelUse, type Tab } from '@/interface/Hub';
import { BUSY, CALM, drawReadings, readingsAt, type Readings } from '@/interface/readings';
import { chapters, type HubPicture } from '@/experience/chapters';
import { newPc, pressOnPc, usePc } from '@/lib/pc';
import { choose, LAMP, openApp, play, pressKey, switchLamp, tell } from '@/lib/play';
import { goTo } from '@/lib/scroll';
import { chooseSong, playSong, seek, showSong, skip, songVolume, useMusic } from '@/lib/music';
import { hear, hearVolume } from '@/lib/sound';
import { live, useStore } from '@/lib/store';

const [TABS, TRY] = ['tabs', 'try'].map((id) => chapters.findIndex((each) => each.id === id));

/** Readings that change a little all the time, like those of a real PC. */
function useReadings(canvas: React.RefObject<HTMLCanvasElement | null>, on: boolean) {
  const [shown, setShown] = useState(() => readingsAt(0));
  const last = useRef(shown);
  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!on || !pen) return;
    if (play.busy > 0.02) last.current = readingsAt(play.busy);
    const next = (move: boolean) => {
      const { now, past } = last.current;
      if (move) {
        const to = { ...now };
        const older = { ...past };
        // The more the PC has to do, the higher the numbers, as beside the hub.
        const { busy } = play;
        const go = (name: keyof Readings, by: number, low: number, high: number) => { const aim = CALM[name] * 1.6 + (BUSY[name] - CALM[name] * 1.6) * busy; to[name] = Math.min(high, Math.max(low, now[name] + (Math.random() - 0.5) * by * (1 - 0.8 * busy) + (aim - now[name]) * (0.12 + 0.3 * busy))); older[name] = [...past[name].slice(1), to[name] * (name === 'net' ? 8 : 1)]; };
        go('cpu', 26, 3, 96); go('gpu', 14, 1, 97); go('ram', 1.6, 34, 76); go('net', 3, 0.1, 12); go('video', 1, 18, 82);
        last.current = { now: to, past: older };
        setShown(last.current);
      }
      drawReadings(pen, last.current);
    };
    next(false);
    const timer = setInterval(() => next(true), 1000);
    return () => clearInterval(timer);
  }, [canvas, on]);
  return shown;
}

/** The left edge of the hub on the monitor's desktop. */
const LEFT = 1720 - 512;
const START: Record<Program, Rect> = { tasks: WINDOW, draw: { x: 330, y: 134, w: 640, h: 400 }, sum: { x: 44, y: 134, w: 320, h: 410 } };
/** The list as it stands on the window in the film: before it is touched there, and after. */
const LIST = TASKS.map(([, yes]) => yes as boolean);
const TURNS = [42, 80, 100, 0, 1, 0];
const angles = [-60, 40, 0, 110, -20, 75];

export function HubPage() {
  const chapter = useStore((state) => state.chapter);
  const on = useStore((state) => state.page);
  const warm = useStore((state) => state.warm);
  const layout = useStore((state) => state.layout);
  const picked = useStore((state) => state.picked);
  const using = useStore((state) => state.using);
  const tab = useStore((state) => state.tab);
  const trying = chapter === TRY || using; // everything can be used, not only the keys
  const [app, setApp] = useState<App>('browser');
  const [done, setDone] = useState<boolean[]>(LIST);
  const [places, setPlaces] = useState(START);
  const [opened, setOpened] = useState<Program[]>(['tasks']); // the last one is in front
  const [small, setSmall] = useState<Program[]>([]);
  const [big, setBig] = useState<Program | null>(null);
  const [panel, setPanel] = useState<Pick<PanelUse, 'half' | 'warm' | 'detail' | 'list'>>({ half: false, warm: false, detail: null, list: false });
  const song = useMusic();
  const [dash, setDash] = useState<{ page: DashPage; light: number; quiet: string[] }>({ page: 'home', light: 80, quiet: ['Mika'] });
  const [dials, setDials] = useState(TURNS.map((value, i) => ({ value, angle: angles[i] })));
  const readings = useRef<HTMLCanvasElement>(null);
  const shown: Tab = trying ? tab : 'deck';
  const says = (said: string) => { tell(said); useStore.setState({ used: true }); };
  const measured = useReadings(readings, on && shown === 'panel');
  // The song is heard while the panel is on the hub. With the 3D, the stage knows that best.
  const failed = useStore((state) => state.failed);
  useEffect(() => { if (failed) showSong(['panel', 'dashhub'].includes(chapters[chapter].id) || (on && ['panel', 'dashhub'].includes(shown))); }, [failed, chapter, on, shown]);

  const anew = (list: boolean[], windows: Program[]) => {
    // In its own chapter the story shows the keys of the browser. After a jump, `live.shown` still has those of before.
    const shows = chapter === TRY ? (play.hub.to ?? '') : live.shown.hub;
    setApp((['browser', 'code', 'document'] as const).find((each) => shows === `deck-${each}`) ?? 'browser');
    where.current = START; setPlaces(START); setOpened(windows); setSmall([]); setBig(null); setDone(list);
    setPanel({ half: false, warm: false, detail: null, list: false });
    setDash((now) => ({ ...now, page: 'home', quiet: ['Mika'] }));
    setDials(TURNS.map((value, i) => ({ value, angle: angles[i] })));
  };
  const front = (id: Program) => { setOpened((all) => [...all.filter((each) => each !== id), id]); setSmall((all) => all.filter((each) => each !== id)); };
  const nameOf = (id: Program) => PROGRAMS.find((each) => each.id === id)!.name;
  const tick = (i: number) => { setDone(done.map((yes, k) => (k === i ? !yes : yes))); says(`“${TASKS[i][0]}” is ${done[i] ? 'open again' : 'done'}.`); };
  const shut = (id: Program) => { setOpened(opened.filter((each) => each !== id)); setBig(big === id ? null : big); home(id); says(`${nameOf(id)} is closed. Open it again at the bottom of the display.`); };
  const shrink = (id: Program) => { setSmall([...small, id]); home(id); says(`${nameOf(id)} is small now. Press it again at the bottom of the display.`); };
  // ---- both screens are one desktop: the monitor lies above the hub, as Windows arranges them.
  const where = useRef(places); // the last places, also between two drawings of React
  const put = (id: Program, x: number, y: number) => { where.current = { ...where.current, [id]: { ...START[id], x, y } }; setPlaces(where.current); };
  /** What the picture on the monitor shows is what the window shows. */
  const paint = (id: Program) => { if (play.up?.id !== id) return; paintWindow(play.up.canvas, id, PROGRAMS.find((each) => each.id === id)!.name, START[id], done); play.up.fresh = true; };
  /** Moves a window. x, y in points of the hub, so the monitor begins above 0. */
  const move = (id: Program, x: number, y: number) => {
    put(id, x, y);
    if (y >= 0) { play.up = null; return live.draw(); }
    const [toX, toY] = [x + LEFT, y + 1440];
    if (play.up?.id !== id) {
      play.up = { id, x: toX, y: toY, toX, toY, w: START[id].w, h: START[id].h, size: 1, canvas: play.up?.canvas ?? document.createElement('canvas'), fresh: true };
      paint(id);
      play.at = live.progress;
    } else Object.assign(play.up, { toX, toY });
    live.draw();
  };
  /** The camera steps back, so that the monitor is seen too. */
  const stepBack = () => { if (!play.back.to) { play.back.to = 1; play.at = live.progress; live.draw(); } };
  /** Back to its usual place on the hub. */
  const home = (id: Program) => { put(id, START[id].x, START[id].y); if (play.up?.id === id) { play.up = null; play.back.to = 0; } live.draw(); };
  const drop = (id: Program) => {
    const { x, y } = where.current[id];
    const { w, h } = START[id];
    const name = PROGRAMS.find((each) => each.id === id)!.name;
    if (y + h / 2 < 0 && play.up) {
      // It takes its place on the monitor, above the task bar.
      const { size } = play.up;
      Object.assign(play.up, { toX: Math.min(3430 - w * size, Math.max(10, x + LEFT)), toY: Math.min(1440 - 74 - h * size, Math.max(20, y + 1440)) });
      put(id, play.up.toX - LEFT, play.up.toY - 1440);
      says(`${name} is on your monitor now. Drag it down again.`);
    } else {
      const came = play.back.to > 0;
      // From the other screen it arrives as a whole, with all its buttons. Here it can also be pushed to the side.
      if (came) put(id, Math.min(1014 - w, Math.max(10, x)), Math.min(Math.max(36, 550 - h), Math.max(36, y)));
      else put(id, Math.min(1024 - 120, Math.max(160 - w, x)), Math.min(500, Math.max(34, y)));
      play.up = null;
      play.back.to = 0;
      if (trying && useStore.getState().tab !== 'display') useStore.setState({ tab: 'display' });
      if (came) says(`${name} is on your display now. Use it with your finger.`);
    }
    live.draw();
  };
  useEffect(() => {
    live.carry = {
      lift: (x, y) => { useStore.setState({ tab: 'display' }); front('tasks'); if (play.up && play.up.id !== 'tasks') home(play.up.id); stepBack(); move('tasks', x - LEFT, y - 1440); },
      move: (x, y) => { if (play.up || y >= 1440) move(play.up?.id ?? opened[opened.length - 1] ?? 'tasks', x - LEFT, y - 1440); },
      drop: () => { const id = play.up?.id ?? opened[opened.length - 1]; if (id) drop(id); },
      press: (x, y) => {
        const { up } = play;
        if (!up) return;
        const [left, top] = [x / up.size, y / up.size];
        if (top < 46 && left > up.w - 49) return shut(up.id);
        if (top < 46 && left > up.w - 91) { up.size = up.size > 1 ? 1 : 2; up.toX = Math.min(3430 - up.w * up.size, Math.max(10, up.toX)); up.toY = Math.min(1440 - 74 - up.h * up.size, Math.max(20, up.toY)); put(up.id, up.toX - LEFT, up.toY - 1440); return says(up.size > 1 ? 'The window is larger now.' : 'The window has its old size.'); }
        if (top < 46 && left > up.w - 133) return shrink(up.id);
        const row = Math.floor((top - 60) / 56);
        if (up.id === 'tasks' && row >= 0 && row < TASKS.length) return tick(row);
        says('Drag it down to the display, and use it with your finger.');
      },
      home: () => { for (const { id } of PROGRAMS) if (where.current[id].y < 0) put(id, START[id].x, START[id].y); },
    };
    return () => { live.carry = null; };
  });
  useEffect(() => { if (play.up) { paint(play.up.id); live.draw(); } }, [done]);
  /** Where a finger is, in points of the hub, on both screens. Without 3D, only on the hub. */
  const under = (x: number, y: number): [number, number] | null => {
    const page = live.page!;
    const { left, top } = page.parentElement!.getBoundingClientRect();
    if (live.hands) { const at = live.hands.desktop(x - left, y - top); return at && [at[0] - LEFT, at[1] - 1440]; }
    const box = page.getBoundingClientRect();
    return [((x - box.left) / box.width) * 1024, ((y - box.top) / box.height) * 600];
  };

  // Used where it stands, it begins with what the hub shows there.
  useEffect(() => {
    if (!using) return;
    const { offer } = play;
    play.offer = null;
    anew(LIST.map((yes, i) => yes || (!offer && live.shown.hub === 'display' && i === 2)), !offer && live.shown.hub === 'display-empty' ? [] : ['tasks']);
    if (offer) stepBack();
    if (offer) move('tasks', offer[0] - LEFT, offer[1] - 1440);
  }, [using]);
  // Everything starts anew when the visitor comes back.
  useEffect(() => {
    if (chapter === TABS) return;
    anew(LIST, ['tasks']);
    newPc();
    useStore.setState({ layout: 'keys', tab: 'deck' });
  }, [chapter]);

  const go = (to: Tab) => {
    if (!trying) return goTo(chapters.findIndex(({ id }) => id === to));
    useStore.setState({ tab: to });
    choose({ hub: (to === 'deck' ? `deck-${app}` : to === 'panel' ? 'panel-ways' : to) as HubPicture });
    says({ deck: 'These are the keys for the app you use.', display: 'This is your second monitor. Open a program at the bottom.', panel: 'Your music, and how busy your PC is.', dashhub: 'Press a card. The lamps are those on the desk.' }[to]);
  };
  const press = (key: Key) => {
    pressOnPc(key, app);
    if (/^Vol/.test(key.label)) hearVolume(usePc.getState().volume / 100);
    if (key.opens) { setApp(key.opens); openApp(key.opens); }
    says(key.opens ? `${key.label} comes to the front, and the keys follow.` : key.sends ? `Your PC gets ${key.sends}.` : `Your PC would ${key.does}.`);
  };
  const notch = useRef(0);
  const turn = (i: number, by: number) => {
    // A real dial clicks from step to step.
    notch.current += Math.abs(by);
    if (notch.current > 14) { notch.current = 0; hear('notch'); }
    setDials((all) => all.map((each, k) => (k === i ? { angle: each.angle + by, value: [0, 1].includes(i) ? Math.min(100, Math.max(0, each.value + by / 5)) : i === 2 ? Math.min(300, Math.max(25, each.value + by / 3)) : each.value + by / 24 } : each)));
    says(`You turn ${['the volume', 'the brightness', 'the zoom', 'the page', 'the microphone', 'back what you did'][i]}.`);
  };
  // The buttons of the song are the same on the panel and on DashHub.
  const playOrPause = () => { playSong(!song.plays); says(song.plays ? 'Your PC pauses the music.' : 'Your PC plays the music.'); };
  const player = {
    song: song.which, volume: song.volume,
    skip: (by: number) => { const which = (song.which + by + SONGS.length) % SONGS.length; skip(by); says(`Next on your PC: ${SONGS[which].name}.`); },
    seek: (share: number) => { seek(share); says('The song jumps to another place.'); },
    loud: (share: number) => { songVolume(share); says(`Volume ${Math.round(share * 100)} %.`); },
  };
  /** The lamps of the room, as they are now: switched here or on the desk. */
  const isLit = (name: string) => play.lamps.get(name)?.on ?? live.dark > 0.5;
  const dashUse = {
    ...dash,
    open: (page: DashPage) => { setDash({ ...dash, page }); says({ home: 'The first page.', music: 'Choose a song.', lights: 'These are the lamps on the desk.', talk: 'Press a name to hear it or not.' }[page]); },
    app: (name: 'browser' | 'code' | 'document' | 'desktop') => { if (name === 'desktop') { choose({ monitor: 'desktop' }); says('Your monitor shows the desktop.'); } else { openApp(name, false); says(`Your PC opens the ${{ browser: 'browser', code: 'code editor', document: 'document' }[name]}.`); } },
    dim: (share: number) => {
      const light = Math.round(share * 100);
      const [was, on] = [isLit('lamp_light'), light > 0];
      setDash({ ...dash, light });
      if (was !== on) switchLamp('lamp_light', on);
      const lamp = play.lamps.get('lamp_light') ?? { on, t: 1 };
      play.lamps.set('lamp_light', { ...lamp, level: 0.25 + share * 1.1 });
      play.at = live.progress;
      live.draw();
      says(light ? `The desk lamp has ${light} %.` : 'The desk lamp is off.');
    },
    lamps: Object.entries(LAMP).map(([name, what]) => ({ name, says: { bulb_glow_1: 'Bulb', bulb_glow_2: 'Second bulb' }[name] ?? what[0].toUpperCase() + what.slice(1), on: isLit(name) })),
    lamp: (name: string) => { switchLamp(name, !isLit(name)); setDash({ ...dash }); useStore.setState({ used: true }); },
    hush: (name: string) => { const off = dash.quiet.includes(name); setDash({ ...dash, quiet: off ? dash.quiet.filter((each) => each !== name) : [...dash.quiet, name] }); says(off ? `You hear ${name} again.` : `${name} is quiet now.`); },
    song: (which: number) => { chooseSong(which); says(`Your PC plays ${SONGS[which].name}.`); },
  };
  const names = Object.fromEntries(PROGRAMS.map(({ id, name }) => [id, name]));
  /** Its button at the bottom: opens it, brings it to the front, or makes it small. */
  const program = (id: Program) => {
    const seen = opened.filter((each) => !small.includes(each));
    if (play.up?.id === id) { home(id); front(id); return says(`${names[id]} is back on your display.`); }
    if (seen[seen.length - 1] === id) { setSmall([...small, id]); return says(`${names[id]} is small now. Press it again at the bottom.`); }
    front(id);
    says(opened.includes(id) ? `${names[id]} is in front.` : `${names[id]} is open.`);
  };
  const values = dials.map(({ value, angle }, i) => ({ angle, value: i < 3 ? `${Math.round(value)} %` : i === 4 ? (Math.round(value) % 2 ? 'On' : 'Off') : `${Math.round(value) > 0 ? '+' : ''}${Math.round(value)}` }));

  return (
    <div
      ref={(element) => { live.page = element; }}
      inert={!on}
      onPointerDownCapture={(event) => { const button = (event.target as Element).closest('button'); if (button && !button.classList.contains('hub-turn')) hear(button.classList.contains('hub-key') ? 'key' : 'tap'); }}
      onKeyDownCapture={(event) => { if (!event.repeat && (event.key === 'Enter' || event.key === ' ') && (event.target as Element).closest('button')) hear((event.target as Element).closest('.hub-key') ? 'key' : 'tap'); }}
      id="hub-page"
      role="group"
      aria-label="The display, to try"
      className={`absolute top-0 left-0 z-[15] origin-top-left overflow-hidden rounded-[8px] transition-opacity ${on ? 'opacity-100 duration-150' : `pointer-events-none duration-100 ${warm ? 'opacity-1' : 'opacity-0'}`}`}
      style={{ width: 1024, height: 600, contentVisibility: on || warm ? 'visible' : 'hidden' /* so that it costs nothing while nobody sees it */, ...(warm ? { transform: 'translate(12vw, 20vh) scale(0.66)' } : {}) }}
    >
      {shown === 'deck' && (!trying || layout === 'keys' || layout === 'large') && <Deck app={trying ? app : (picked ?? 'code')} press={trying ? press : pressKey} large={trying && layout === 'large'} go={go} />}
      {shown === 'deck' && trying && (layout === 'dials' || layout === 'xl') && <Mixed kind={layout} press={press} turn={turn} dials={values} go={go} />}
      {shown === 'display' && (
        <Display go={go} opened={opened} open={program}>
          {PROGRAMS.map(({ id, name }) => opened.includes(id) && !small.includes(id) && (
            <Frame
              key={id} title={name} place={places[id]} big={big === id} away={places[id].y + places[id].h < 0} z={opened.indexOf(id) + 1}
              under={under} leave={stepBack} move={(x, y, over) => { if (over) stepBack(); move(id, x, over ? y : Math.max(-60, y)); }} drop={() => drop(id)}
              front={() => { if (opened[opened.length - 1] !== id) front(id); }}
              small={() => shrink(id)}
              large={() => { setBig(big === id ? null : id); says(big === id ? `${name} has its old size.` : `${name} fills your display.`); }}
              close={() => shut(id)}
            >
              {id === 'tasks' ? <Tasks done={done} tick={tick} /> : id === 'draw' ? <Draw said={says} /> : <Sum said={says} />}
            </Frame>
          ))}
        </Display>
      )}
      {shown === 'panel' && (
        <Panel
          use={{
            ...panel, now: measured.now, past: measured.past,
            set: (what) => {
              setPanel({ ...panel, ...what });
              if (what.half !== undefined) says(what.half ? 'The clock counts to 12.' : 'The clock counts to 24.');
              if (what.warm !== undefined) says(what.warm ? 'The weather in Fahrenheit.' : 'The weather in Celsius.');
              if (what.detail) says({ cpu: 'How busy the processor is.', gpu: 'How busy the graphics card is.', ram: 'How much memory is in use.', net: 'What goes through your network.' }[what.detail]);
              if (what.list) says('Choose a song.');
            },
            song: (which) => { chooseSong(which); setPanel({ ...panel, list: false }); says(`Your PC plays ${SONGS[which].name}.`); },
          }}
          readings={readings} plays={song.plays} second={song.second} go={go}
          play={playOrPause} player={player}
        />
      )}
      {shown === 'dashhub' && <DashHub go={go} plays={song.plays} second={song.second} play={playOrPause} player={player} use={dashUse} />}
    </div>
  );
}
