'use client';
// The hub as a real page: laid exactly on the glass of the 3D hub while that can be touched.
import { useEffect, useRef, useState } from 'react';
import { Draw, Frame, PROGRAMS, Sum, type Program } from '@/interface/Apps';
import { SONGS, TASKS, WINDOW, type App, type Key, type Rect } from '@/interface/data';
import { Deck, Display, Mixed, Panel, Tasks, type PanelUse, type Tab } from '@/interface/Hub';
import { BUSY, CALM, drawReadings, readingsAt, type Readings } from '@/interface/readings';
import { chapters, type HubPicture } from '@/experience/chapters';
import { newPc, pressOnPc, usePc } from '@/lib/pc';
import { choose, openApp, play, pressKey, tell } from '@/lib/play';
import { goTo } from '@/lib/scroll';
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
  const [song, setSong] = useState({ which: 0, plays: true, second: 78, volume: 42 });
  const [dials, setDials] = useState(TURNS.map((value, i) => ({ value, angle: angles[i] })));
  const readings = useRef<HTMLCanvasElement>(null);
  const shown: Tab = trying ? tab : 'deck';
  const says = (said: string) => { tell(said); useStore.setState({ used: true }); };
  const measured = useReadings(readings, on && shown === 'panel');
  useEffect(() => {
    if (!on || shown !== 'panel' || !song.plays) return;
    const timer = setInterval(() => setSong((now) => (now.second + 1 < SONGS[now.which].long ? { ...now, second: now.second + 1 } : { ...now, which: (now.which + 1) % SONGS.length, second: 0 })), 1000);
    return () => clearInterval(timer);
  }, [on, shown, song.plays]);

  const anew = (list: boolean[], windows: Program[]) => {
    setApp((['browser', 'code', 'document'] as const).find((each) => live.shown.hub === `deck-${each}`) ?? 'browser');
    setPlaces(START); setOpened(windows); setSmall([]); setBig(null); setSong({ which: 0, plays: true, second: 78, volume: 42 }); setDone(list);
    setPanel({ half: false, warm: false, detail: null, list: false });
    setDials(TURNS.map((value, i) => ({ value, angle: angles[i] })));
  };
  // Used where it stands, it begins with what the hub shows there.
  useEffect(() => { if (using) anew(LIST.map((yes, i) => yes || (live.shown.hub === 'display' && i === 2)), live.shown.hub === 'display-empty' && !play.landed ? [] : ['tasks']); }, [using]);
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
    says({ deck: 'These are the keys for the app you use.', display: 'This is your second monitor. Open a program at the bottom.', panel: 'Your music, and how busy your PC is.' }[to]);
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
  const front = (id: Program) => { setOpened((all) => [...all.filter((each) => each !== id), id]); setSmall((all) => all.filter((each) => each !== id)); };
  const names = Object.fromEntries(PROGRAMS.map(({ id, name }) => [id, name]));
  /** Its button at the bottom: opens it, brings it to the front, or makes it small. */
  const program = (id: Program) => {
    const seen = opened.filter((each) => !small.includes(each));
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
      style={{ width: 1024, height: 600, ...(warm ? { transform: 'translate(12vw, 20vh) scale(0.66)' } : {}) }}
    >
      {shown === 'deck' && (!trying || layout === 'keys' || layout === 'large') && <Deck app={trying ? app : (picked ?? 'code')} press={trying ? press : pressKey} large={trying && layout === 'large'} go={go} />}
      {shown === 'deck' && trying && (layout === 'dials' || layout === 'xl') && <Mixed kind={layout} press={press} turn={turn} dials={values} go={go} />}
      {shown === 'display' && (
        <Display go={go} opened={opened} open={program}>
          {PROGRAMS.map(({ id, name }) => opened.includes(id) && !small.includes(id) && (
            <Frame
              key={id} title={name} place={places[id]} big={big === id} z={opened.indexOf(id) + 1}
              move={(place) => setPlaces({ ...places, [id]: place })} front={() => { if (opened[opened.length - 1] !== id) front(id); }}
              small={() => { setSmall([...small, id]); says(`${name} is small now. Press it again at the bottom.`); }}
              large={() => { setBig(big === id ? null : id); says(big === id ? `${name} has its old size.` : `${name} fills your display.`); }}
              close={() => { setOpened(opened.filter((each) => each !== id)); setBig(big === id ? null : big); setPlaces({ ...places, [id]: START[id] }); says(`${name} is closed. Open it again at the bottom.`); }}
            >
              {id === 'tasks' ? <Tasks done={done} tick={(i) => { setDone(done.map((yes, k) => (k === i ? !yes : yes))); says(`“${TASKS[i][0]}” is ${done[i] ? 'open again' : 'done'}.`); }} /> : id === 'draw' ? <Draw said={says} /> : <Sum said={says} />}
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
            song: (which) => { setSong({ ...song, which, second: 0, plays: true }); setPanel({ ...panel, list: false }); says(`Your PC plays ${SONGS[which].name}.`); },
          }}
          readings={readings} plays={song.plays} second={song.second} go={go}
          play={() => { setSong({ ...song, plays: !song.plays }); says(song.plays ? 'Your PC pauses the music.' : 'Your PC plays the music.'); }}
          player={{
            song: song.which, volume: song.volume,
            skip: (by) => { const which = (song.which + by + SONGS.length) % SONGS.length; setSong({ ...song, which, second: 0, plays: true }); says(`Next on your PC: ${SONGS[which].name}.`); },
            seek: (share) => { setSong({ ...song, second: Math.round(share * (SONGS[song.which].long - 1)) }); says('The song jumps to another place.'); },
            loud: (share) => { setSong({ ...song, volume: share * 100 }); says(`Volume ${Math.round(share * 100)} %.`); },
          }}
        />
      )}
    </div>
  );
}
