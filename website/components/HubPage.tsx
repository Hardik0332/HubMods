'use client';
// The hub as a real page: laid exactly on the glass of the 3D hub while that can be touched.
import { useEffect, useRef, useState } from 'react';
import { TASKS, WINDOW, type App, type Key } from '@/interface/data';
import { Deck, Display, Panel, Window, type Tab } from '@/interface/Hub';
import { CALM, drawReadings, readingsAt, type Past, type Readings } from '@/interface/readings';
import { chapters } from '@/experience/chapters';
import { goTo } from '@/lib/scroll';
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

export function HubPage() {
  const chapter = useStore((state) => state.chapter);
  const on = useStore((state) => state.page);
  const warm = useStore((state) => state.warm);
  const trying = chapter === TRY;
  const [tab, setTab] = useState<Tab>('panel');
  const [app, setApp] = useState<App>('browser');
  const [done, setDone] = useState<boolean[]>(TASKS.map(([, yes], i) => yes || i === 2));
  const [place, setPlace] = useState(WINDOW);
  const [song, setSong] = useState({ plays: true, second: 78 });
  const [large, setLarge] = useState(false);
  const held = useRef<{ x: number; y: number; left: number; top: number; scale: number } | null>(null);
  const readings = useRef<HTMLCanvasElement>(null);
  const shown: Tab = trying ? tab : 'deck';
  useReadings(readings, on && shown === 'panel');
  useEffect(() => { setLarge(innerWidth < 600); }, []);
  useEffect(() => {
    if (!on || shown !== 'panel' || !song.plays) return;
    const timer = setInterval(() => setSong((now) => ({ ...now, second: (now.second + 1) % 216 })), 1000);
    return () => clearInterval(timer);
  }, [on, shown, song.plays]);

  // Everything starts anew when the visitor comes back.
  useEffect(() => {
    if (chapter === TRY || chapter === TABS) return;
    setTab('panel'); setApp('browser'); setPlace(WINDOW); setSong({ plays: true, second: 78 }); setDone(TASKS.map(([, yes], i) => yes || i === 2));
    live.chosen = null;
    useStore.setState({ said: '' });
  }, [chapter]);

  const choose = (to: Tab, by = app) => {
    live.chosen = { hub: to === 'deck' ? `deck-${by}` : to === 'panel' ? 'panel-ways' : to, monitor: to === 'display' ? 'desktop' : by };
    live.draw();
  };
  const go = (to: Tab) => {
    if (!trying) return goTo(chapters.findIndex(({ id }) => id === to));
    setTab(to);
    choose(to);
    useStore.setState({ said: { deck: 'These are the keys for the app you use.', display: 'This is your second monitor. Drag the window, or tick off a task.', panel: 'This is the panel. Press play or pause.' }[to] });
  };
  const press = (key: Key) => {
    if (key.opens) { setApp(key.opens); choose('deck', key.opens); }
    useStore.setState({ said: `On your PC, “${key.label}” would ${key.sends ? `press ${key.sends}` : key.does}.` });
  };

  return (
    <div
      ref={(element) => { live.page = element; }}
      inert={!on}
      id="hub-page"
      role="group"
      aria-label="The display, to try"
      className={`absolute top-0 left-0 z-[15] origin-top-left overflow-hidden rounded-[8px] transition-opacity ${on ? 'opacity-100 duration-150' : `pointer-events-none duration-100 ${warm ? 'opacity-1' : 'opacity-0'}`}`}
      style={{ width: 1024, height: 600, ...(warm ? { transform: 'translate(12vw, 20vh) scale(0.66)' } : {}) }}
    >
      {shown === 'deck' && <Deck app={trying ? app : 'code'} press={trying ? press : undefined} large={large && trying} go={go} />}
      {shown === 'display' && (
        <Display go={go}>
          <Window
            done={done}
            place={place}
            tick={(i) => { setDone(done.map((yes, k) => (k === i ? !yes : yes))); useStore.setState({ said: `“${TASKS[i][0]}” is ${done[i] ? 'open again' : 'done'}. Your finger works like the mouse.` }); }}
            hold={{
              onPointerDown: (event) => { event.currentTarget.setPointerCapture(event.pointerId); held.current = { x: event.clientX, y: event.clientY, left: place.x, top: place.y, scale: event.currentTarget.getBoundingClientRect().width / WINDOW.w }; },
              onPointerMove: (event) => { const h = held.current; if (h) setPlace({ ...place, x: Math.min(1024 - 120, Math.max(-WINDOW.w + 160, h.left + (event.clientX - h.x) / h.scale)), y: Math.min(500, Math.max(34, h.top + (event.clientY - h.y) / h.scale)) }); },
              onPointerUp: () => { held.current = null; },
              onPointerCancel: () => { held.current = null; },
            }}
          />
        </Display>
      )}
      {shown === 'panel' && <Panel readings={readings} plays={song.plays} second={song.second} go={go} play={() => { setSong({ ...song, plays: !song.plays }); useStore.setState({ said: song.plays ? 'On your PC, the music would stop now.' : 'On your PC, the music would play again.' }); }} />}
    </div>
  );
}
