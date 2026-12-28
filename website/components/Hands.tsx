'use client';
// Everything on the desk can be touched: a press uses what lies under the finger, and dragging looks around.
// The marks are buttons too, for people who use keys instead of a finger.
import { useEffect, useRef, useState } from 'react';
import { hands as says, row } from '@/content/site';
import { chapters } from '@/experience/chapters';
import type { Hit } from '@/experience/hands';
import { ROW } from '@/experience/row';
import { DECKS, KEY, keyAt, WINDOW, WINDOW_EDGE, type App } from '@/interface/data';
import { choose, chooseRow, givePcWork, LAMP, note, openApp, play, pressKey, switchLamp, tell, useHub } from '@/lib/play';
import { hear } from '@/lib/sound';
import { live, useStore } from '@/lib/store';

const APPS: App[] = ['browser', 'code', 'document'];
const TABS = [['deck', 'Deck', 'deck-browser'], ['display', 'Display', 'display'], ['panel', 'Panel', 'panel-ways']] as const;
const DEVICE = [['hub-deck-browser', 'Deck'], ['hub-panel-ways', 'Panel'], ['hub-display', 'Display'], ['hub-dials', 'Deck with dials'], ['hub-large', 'Deck with large keys']] as const;
const lit = (name: string) => play.lamps.get(name)?.on ?? live.dark > 0.5;
/** The two small buttons at the top of the hub's picture. */
function tabUnder({ x, y }: Hit) {
  if (y > 40 || Math.abs(x - 512) > 100) return null;
  const now = live.shown.hub.split('-')[0];
  return TABS.filter(([id]) => id !== now)[x < 512 ? 0 : 1] ?? null;
}
/** Here the hub is large enough to be used like the real one. While its keys stand out of the glass, they are pressed there. */
const near = () => { const { id } = chapters[useStore.getState().chapter]; return !play.window && (id === 'arrival' || id === 'display' || id === 'panel' || (id === 'deck' && !live.shown.hub.startsWith('deck'))); };
const keyUnder = (hit: Hit) => (live.shown.hub.startsWith('deck') && hit.key >= 0 ? DECKS[live.shown.hub.slice(5) as App]?.[hit.key] : undefined);

/** Shows the next thing on a device of the sideboard. */
export function changeDevice(id: string) {
  const now = play.row.get(id)?.to ?? ROW.find((each) => each.id === id)?.shows ?? '';
  const [picture, shows] = DEVICE[(DEVICE.findIndex(([each]) => each === now || each === `${now}-ways`) + 1) % DEVICE.length];
  chooseRow(id, picture);
  tell(`${row.devices[id as keyof typeof row.devices].name}: ${shows}`);
  useStore.setState({ used: true });
}

let plays = true;
function use(hit: Hit) {
  const { thing, name } = hit;
  if (thing === 'hub') {
    const [tab, key] = [tabUnder(hit), keyUnder(hit)];
    const at = keyAt(Math.max(0, hit.key));
    hear(key ? 'key' : 'tap');
    play.touch = key ? { x: at.x + KEY / 2, y: at.y + KEY / 2, key: hit.key, t: 0 } : { x: hit.x, y: hit.y, key: -1, t: 0 };
    if (tab) { choose({ hub: tab[2] }); tell(`Your display shows ${tab[1]}`); }
    else if (key) pressKey(key);
    else if (live.shown.hub.startsWith('panel')) { plays = !plays; note(plays ? 'Music plays' : 'Music paused'); tell(plays ? 'Your PC plays the music' : 'Your PC pauses the music'); }
    else tell('Windows gets your touch');
    live.draw();
  }
  if (thing === 'monitor') openApp(APPS[(APPS.indexOf(live.shown.monitor as App) + 1) % APPS.length], live.shown.hub.startsWith('deck'));
  if (thing === 'pc') givePcWork();
  if (thing === 'lamp') switchLamp(name, !lit(name));
  if (thing === 'headphones') { hear('tap'); plays = !plays; note(plays ? 'Music plays' : 'Music paused'); tell(plays ? 'Your PC plays the music' : 'Your PC pauses the music'); }
  if (thing === 'device') changeDevice(name);
  useStore.setState({ used: true });
}
function labelOf(hit: Hit): string {
  if (hit.thing === 'hub') return tabUnder(hit)?.[1] ?? keyUnder(hit)?.label ?? (live.shown.hub.startsWith('panel') ? says.music : '');
  if (hit.thing === 'lamp') return `${lit(hit.name) ? says.off : says.on} the ${LAMP[hit.name]}`;
  return { monitor: says.monitor, pc: says.pc, headphones: says.music, device: says.device, window: says.window, mug: '', keyboard: '' }[hit.thing as 'monitor'];
}

const MARKS: Record<string, { chapters: string[]; says: string; hit: Partial<Hit> & { thing: Hit['thing'] } }> = {
  monitor: { chapters: ['setup', 'how', 'download'], says: says.monitor, hit: { thing: 'monitor' } },
  hub: { chapters: ['setup', 'how', 'download'], says: says.hub, hit: { thing: 'hub', x: 512, y: 300, key: 3 } },
  pc: { chapters: ['setup', 'how', 'download'], says: says.pc, hit: { thing: 'pc' } },
  tiles_glow_left: { chapters: ['setup', 'how'], says: says.lamp, hit: { thing: 'lamp', name: 'tiles_glow_left' } },
  lamp_light: { chapters: ['setup', 'download'], says: says.lamp, hit: { thing: 'lamp', name: 'lamp_light' } },
};
function Marks() {
  const all = useRef<HTMLDivElement>(null);
  const chapter = useStore((state) => state.chapter);
  const reading = useStore((state) => state.reading);
  const page = useStore((state) => state.ready && !state.failed);
  const [used, setUsed] = useState<string[]>([]);
  useEffect(() => {
    let [key, text]: [string, DOMRect | null] = ['', null];
    live.marks = (where) => {
      // A mark that would lie under the text of the chapter is left out.
      const { chapter, reading } = useStore.getState();
      const now = [chapter, reading, innerWidth, innerHeight].join();
      if (now !== key) [key, text] = [now, document.querySelector(`#${chapters[chapter].id} .lines`)?.getBoundingClientRect() ?? null];
      const under = ([x, y]: [number, number]) => text && x > text.left - 24 && x < text.right + 24 && y > text.top - 24 && y < text.bottom + 24;
      for (const each of all.current?.children ?? []) {
        const place = where[(each as HTMLElement).dataset.name!];
        const at = place && !under(place) ? place : null;
        (each as HTMLElement).style.visibility = at ? '' : 'hidden';
        if (at) (each as HTMLElement).style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px)`;
      }
    };
    live.draw();
    return () => { live.marks = null; };
  }, []);
  return (
    <div ref={all} role="group" aria-label={says.all}>
      {Object.entries(MARKS).map(([name, mark]) => {
        const here = page && reading && mark.chapters.includes(chapters[chapter].id);
        return (
          <div key={name} data-name={name} className="pointer-events-none absolute top-0 left-0 z-10">
            <button type="button" inert={!here} aria-label={mark.says} data-used={used.includes(name)} onClick={() => { setUsed((now) => [...now, name]); use({ name: '', x: 0, y: 0, key: -1, ...mark.hit }); }} className={`mark ${here ? 'pointer-events-auto opacity-100' : 'opacity-0'}`} />
          </div>
        );
      })}
    </div>
  );
}

/** What happened, and before anything did: that the desk can be used. */
function Told() {
  const said = useStore((state) => state.said);
  const chapter = useStore((state) => state.chapter);
  const quiet = useStore((state) => state.used || state.touring || state.failed || !state.ready);
  const words = said || (chapter < 2 && !quiet ? says.hint : '');
  const [last, setLast] = useState('');
  useEffect(() => { if (words) setLast(words); }, [words]);
  if (chapters[chapter].id === 'try') return null; // there it stands in the text
  return <p aria-live="polite" className={`pointer-events-none absolute left-1/2 z-20 w-max max-w-[88vw] -translate-x-1/2 ${chapters[chapter].stands === 'top' ? 'bottom-[76px]' : 'top-[104px]'} rounded-round bg-bar px-4 py-2 text-center text-fine text-ink backdrop-blur-xl transition-opacity duration-300 md:top-auto md:bottom-5 md:left-6 md:translate-x-0 md:px-5 md:py-3 md:text-small low:bottom-2 low:py-2 ${words ? 'opacity-100' : 'opacity-0'}`}>{words || last}</p>;
}

export function Hands() {
  const label = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const room = label.current!.parentElement!;
    let down: { x: number; y: number; hit: Hit | null; moved: boolean; grab: [number, number] | null; low: number } | null = null;
    let asked = 0;
    const place = ({ clientX, clientY }: PointerEvent) => { const { left, top } = room.getBoundingClientRect(); return [clientX - left, clientY - top] as const; };
    // The page on the glass, the line of Before / After and the marks look after themselves.
    const free = (event: Event) => !(event.target as Element).closest('#hub-page, button, a, input, [role=slider]');
    const hide = () => { label.current!.style.opacity = '0'; room.style.cursor = ''; };
    const hover = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || asked) return;
      const [x, y] = place(event);
      asked = requestAnimationFrame(() => {
        asked = 0;
        const hit = free(event) && !useStore.getState().touring ? live.hands?.at(x, y) : null;
        if (hit?.thing === 'hub' && near()) useHub();
        const text = hit ? labelOf(hit) : '';
        room.style.cursor = text ? 'pointer' : free(event) ? 'grab' : '';
        const it = label.current!;
        it.style.opacity = text ? '1' : '0';
        if (text) { it.textContent = text; it.style.transform = `translate(calc(${Math.min(innerWidth - 90, Math.max(90, x))}px - 50%), ${y - 46}px)`; }
      });
    };
    const start = (event: PointerEvent) => {
      if (event.button || !free(event) || !live.hands) return;
      const [x, y] = place(event);
      const hit = live.hands.at(x, y);
      down = { x, y, hit, moved: false, grab: null, low: y };
      if (hit?.thing === 'hub' && near() && !useStore.getState().page) {
        // The first press already counts: it is passed on as soon as the page lies on the glass.
        useHub();
        const wait = useStore.subscribe(({ page }) => {
          if (!page) return;
          wait();
          setTimeout(() => { const { left, top } = room.getBoundingClientRect(); (document.elementFromPoint(left + x, top + y)?.closest('#hub-page button') as HTMLElement | null)?.click(); }, 40);
        });
        setTimeout(wait, 1500);
        down.hit = null;
      }
      if (hit?.thing === 'window') {
        hide();
        room.style.cursor = 'grabbing';
        const at = live.hands.desktop(x, y);
        const own = play.window ?? (live.shown.window ? { x: live.shown.window[0], y: live.shown.window[1] } : null);
        if (at && own) {
          down.grab = [at[0] - own.x, at[1] - own.y];
          play.window = { x: own.x, y: own.y, toX: own.x, toY: own.y, held: true, mix: 0 };
          play.at = live.progress;
          play.wants.push('hub-display-empty', 'window', 'window-held');
          room.style.touchAction = 'none';
          hear('pick');
        }
      }
      live.draw();
    };
    const move = (event: PointerEvent) => {
      if (!down) return hover(event);
      const [x, y] = place(event);
      if (down.grab && play.window) {
        event.preventDefault();
        const at = live.hands?.desktop(x, y);
        // Below the monitor, but not on the hub yet: it is on its way there.
        if (!at && y > down.low + 8) Object.assign(play.window, { toX: 1720 - 512 + WINDOW.x - WINDOW_EDGE, toY: 1440 + WINDOW.y - WINDOW_EDGE });
        if (at) {
          down.low = y;
          const [w, h] = [WINDOW.w + 2 * WINDOW_EDGE, WINDOW.h + 2 * WINDOW_EDGE];
          Object.assign(play.window, { toX: Math.min(3440 - w + 60, Math.max(-60, at[0] - down.grab[0])), toY: Math.min(1440 + 600 - h + 90, Math.max(-60, at[1] - down.grab[1])) });
        }
        if (Math.hypot(x - down.x, y - down.y) > 5) down.moved = true;
        return live.draw();
      }
      if (!down.moved && Math.hypot(x - down.x, y - down.y) < 7) return;
      if (!down.moved) { down.moved = true; hide(); room.setPointerCapture(event.pointerId); useStore.setState({ used: true }); }
      room.style.cursor = 'grabbing';
      const most = innerWidth < 600 ? 0.3 : 0.24;
      const soft = (share: number, end: number) => end * Math.tanh(share / end);
      Object.assign(play.turn, { held: true, toX: soft(-(x - down.x) / innerWidth * 1.1, most), toY: soft((y - down.y) / innerHeight * 0.7, 0.12), since: performance.now() });
      live.draw();
    };
    const end = (event: PointerEvent) => {
      if (!down) return;
      const was = down;
      down = null;
      room.style.cursor = '';
      room.style.touchAction = '';
      if (was.grab && play.window) {
        const own = play.window;
        own.held = false;
        // A press without dragging: the buttons of the window.
        const [gx, gy] = [was.grab[0] - WINDOW_EDGE, was.grab[1] - WINDOW_EDGE];
        if (!was.moved) {
          Object.assign(own, { toX: own.x, toY: own.y });
          if (gy < 46 && gx > WINDOW.w - 49) { hear('tap'); play.window = null; play.back.to = 0; tell(says.shut); }
          else if (gy < 46 && gx > WINDOW.w - 133) { hear('tap'); own.toX = 1720 - 512 + WINDOW.x - WINDOW_EDGE; own.toY = 1440 + WINDOW.y - WINDOW_EDGE; }
          else tell(says.further);
          if (!play.window || own.toY < 1440 - WINDOW.h / 2) return live.draw();
        }
        hear('land');
        // More than half of it is on the hub: it takes its place there. Otherwise it stays on the monitor.
        if (own.toY + WINDOW_EDGE + WINDOW.h / 2 > 1440) { Object.assign(own, { toX: 1720 - 512 + WINDOW.x - WINDOW_EDGE, toY: 1440 + WINDOW.y - WINDOW_EDGE }); tell(says.landed); setTimeout(() => { if (play.window === own && !own.held) { play.back.to = 0; live.draw(); setTimeout(() => { if (play.window !== own || own.held) return; choose({ hub: 'display-empty', monitor: 'desktop' }); play.hub.mix = play.monitor.mix = 1; play.landed = true; play.window = null; live.shown = { ...live.shown, hub: 'display-empty' }; useHub(); }, 1500); } }, 900); }
        else { own.toY = Math.min(own.toY, 1440 - 64 - WINDOW.h - WINDOW_EDGE); tell(says.further); }
        useStore.setState({ used: true });
      } else if (was.moved) Object.assign(play.turn, { held: false, since: performance.now() });
      else if (event.type === 'pointerup' && was.hit) { use(was.hit); hide(); }
      live.draw();
    };
    // A finger that holds the window moves it, and not the page. This comes right after pointerdown.
    const keep = (event: TouchEvent) => { if (down?.grab && event.cancelable) event.preventDefault(); };
    room.addEventListener('touchstart', keep, { passive: false });
    room.addEventListener('touchmove', keep, { passive: false });
    room.addEventListener('pointerdown', start);
    room.addEventListener('pointermove', move);
    room.addEventListener('pointerup', end);
    room.addEventListener('pointercancel', end);
    room.addEventListener('pointerleave', hide);
    addEventListener('scroll', hide, { passive: true });
    return () => {
      cancelAnimationFrame(asked);
      room.removeEventListener('touchstart', keep);
      room.removeEventListener('touchmove', keep);
      room.removeEventListener('pointerdown', start);
      room.removeEventListener('pointermove', move);
      room.removeEventListener('pointerup', end);
      room.removeEventListener('pointercancel', end);
      room.removeEventListener('pointerleave', hide);
      removeEventListener('scroll', hide);
    };
  }, []);
  return (
    <>
      <p ref={label} aria-hidden className="pointer-events-none absolute top-0 left-0 z-20 rounded-round bg-coal/85 px-3 py-1.5 text-fine whitespace-nowrap text-white opacity-0 transition-opacity duration-150" />
      <Marks />
      <Told />
    </>
  );
}
