'use client';
// The hub as a real page: laid exactly on the glass of the 3D hub while that can be touched.
import { useEffect, useRef, useState } from 'react';
import { Draw, Frame, PROGRAMS, Sum, type Program } from '@/interface/Apps';
import { SONGS, TASKS, WINDOW, type App, type Key, type Rect } from '@/interface/data';
import { Deck, Display, Mixed, Panel, Tasks, type Tab } from '@/interface/Hub';
import { CALM, drawReadings, readingsAt, type Past, type Readings } from '@/interface/readings';
import { chapters, type HubPicture } from '@/experience/chapters';
import { newPc, pressOnPc, usePc } from '@/lib/pc';
import { choose, openApp, pressKey } from '@/lib/play';
import { goTo } from '@/lib/scroll';
import { hear, hearVolume } from '@/lib/sound';
import { live, useStore } from '@/lib/store';

const [TABS, TRY] = ['tabs', 'try'].map((id) => chapters.findIndex((each) => each.id === id));

/** Readings that change a little all the time, like those of a real PC. */
function useReadings(canvas: React.RefObject<HTMLCanvasElement | null>, on: boolean) {
  useEffect(() => {
    const pen = canvas.current?.getContext('2d');
    if (!on || !pen) return;
    const start = readingsAt(0);
    const [now, past]: [Readings, Past] = [{ ...start.now }, structuredClone(start.past)];
    drawReadings(pen, { now, past });
    const timer = setInterval(() => {
      const move = (name: keyof Readings, by: number, low: number, high: number) => { now[name] = Math.min(high, Math.max(low, now[name] + (Math.random() - 0.5) * by + (CALM[name] * 1.6 - now[name]) * 0.12)); past[name] = [...past[name].slice(1), now[name] * (name === 'net' ? 8 : 1)]; };
      move('cpu', 26, 3, 90); move('gpu', 14, 1, 80); move('ram', 1.6, 34, 48); move('net', 3, 0.1, 9); move('video', 1, 18, 30);
      drawReadings(pen, { now, past });
    }, 1000);
    return () => clearInterval(timer);
  }, [canvas, on]);
}

const START: Record<Program, Rect> = { tasks: { ...WINDOW, x: 40, y: 60, w: 520, h: 330 }, draw: { x: 300, y: 78, w: 660, h: 440 }, sum: { x: 640, y: 56, w: 330, h: 470 } };
const TURNS = [42, 80, 100, 0, 1, 0];
const angles = [-60, 40, 0, 110, -20, 75];

export function HubPage() {
  const chapter = useStore((state) => state.chapter);
  const on = useStore((state) => state.page);
  const warm = useStore((state) => state.warm);
  const layout = useStore((state) => state.layout);
  const picked = useStore((state) => state.picked);
  const trying = chapter === TRY;
  const [tab, setTab] = useState<Tab>('deck');
  const [app, setApp] = useState<App>('browser');
  const [done, setDone] = useState<boolean[]>(TASKS.map(([, yes], i) => yes || i === 2));
  const [places, setPlaces] = useState(START);
  const [opened, setOpened] = useState<Program[]>(['tasks', 'draw']); // the last one is in front
  const [song, setSong] = useState({ which: 0, plays: true, second: 78, volume: 42 });
  const [dials, setDials] = useState(TURNS.map((value, i) => ({ value, angle: angles[i] })));
  const readings = useRef<HTMLCanvasElement>(null);
  const shown: Tab = trying ? tab : 'deck';
  const says = (said: string) => useStore.setState({ said, used: true });
  useReadings(readings, on && shown === 'panel');
  useEffect(() => {
    if (!on || shown !== 'panel' || !song.plays) return;
    const timer = setInterval(() => setSong((now) => (now.second + 1 < SONGS[now.which].long ? { ...now, second: now.second + 1 } : { ...now, which: (now.which + 1) % SONGS.length, second: 0 })), 1000);
    return () => clearInterval(timer);
  }, [on, shown, song.plays]);

  // Everything starts anew when the visitor comes back.
  useEffect(() => {
    if (chapter === TRY || chapter === TABS) return;
    setTab('deck'); setApp('browser'); setPlaces(START); setOpened(['tasks', 'draw']); setSong({ which: 0, plays: true, second: 78, volume: 42 }); setDone(TASKS.map(([, yes], i) => yes || i === 2));
    setDials(TURNS.map((value, i) => ({ value, angle: angles[i] })));
    newPc();
    useStore.setState({ layout: 'keys', tab: 'deck' });
  }, [chapter]);

  const go = (to: Tab) => {
    if (!trying) return goTo(chapters.findIndex(({ id }) => id === to));
    setTab(to);
    useStore.setState({ tab: to });
    choose({ hub: (to === 'deck' ? `deck-${app}` : to === 'panel' ? 'panel-ways' : to) as HubPicture });
    says({ deck: 'These are the keys for the app you use.', display: 'This is your second monitor. Draw, count or tick off a task.', panel: 'Your music, and how busy your PC is.' }[to]);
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
  const front = (id: Program) => setOpened((all) => [...all.filter((each) => each !== id), id]);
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
        <Display go={go} opened={opened} open={(id) => { if (opened[opened.length - 1] === id) setOpened(opened.filter((each) => each !== id)); else front(id); }}>
          {PROGRAMS.map(({ id, name }) => opened.includes(id) && (
            <Frame key={id} title={name} place={places[id]} move={(place) => setPlaces({ ...places, [id]: place })} close={() => setOpened(opened.filter((each) => each !== id))} front={() => { if (opened[opened.length - 1] !== id) front(id); }} z={opened.indexOf(id) + 1}>
              {id === 'tasks' ? <Tasks done={done} tick={(i) => { setDone(done.map((yes, k) => (k === i ? !yes : yes))); says(`“${TASKS[i][0]}” is ${done[i] ? 'open again' : 'done'}.`); }} /> : id === 'draw' ? <Draw said={says} /> : <Sum said={says} />}
            </Frame>
          ))}
        </Display>
      )}
      {shown === 'panel' && (
        <Panel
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
