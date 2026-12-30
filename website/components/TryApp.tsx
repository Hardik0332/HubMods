'use client';
/* eslint-disable @next/next/no-img-element */
// The window of the app, to use before the download. It is the app's own window (public/try, copied from ../ui by
// try/make.mjs) with a made-up PC behind it (try/pc.js), and here is the frame that Windows puts around it.
import { useEffect, useRef, useState } from 'react';
import { details } from '@/content/site';
import type { Pc } from '@/interface/Screen';
import { hold } from '@/lib/scroll';
import { switchSound } from '@/lib/sound';
import { useStore } from '@/lib/store';

const { attempt: words } = details.app;
type Inner = Window & { pc?: Pc };
const round = (d: string) => <svg aria-hidden width="11" height="11" viewBox="0 0 11 11" fill="none" stroke="currentColor"><path d={d} /></svg>;

export function TryApp() {
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const seen = useRef(false);
  const [near, setNear] = useState(false);
  const [there, setThere] = useState(false);
  const [run, setRun] = useState({ turn: 0, first: false });
  const [big, setBig] = useState(false);
  /** away: only the window is closed. ended: HubMods too. */
  const [state, setState] = useState<'open' | 'away' | 'ended'>('open');
  const [said, setSaid] = useState({ text: '', turn: 0 });
  const [high, setHigh] = useState<number>();
  const pc = () => (frame.current?.contentWindow as Inner | null)?.pc;
  const say = (text: string) => setSaid((old) => ({ text, turn: old.turn + 1 }));

  useEffect(() => {
    const comes = new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting) { setNear(true); comes.disconnect(); } }, { rootMargin: '1000px 0px' });
    const sees = new IntersectionObserver(([{ isIntersecting }]) => { seen.current = isIntersecting; pc()?.look?.(); }, { rootMargin: '-25% 0px' });
    comes.observe(box.current!);
    sees.observe(box.current!);
    return () => { comes.disconnect(); sees.disconnect(); };
  }, []);
  useEffect(() => { if (!said.text) return; const timer = setTimeout(() => setSaid((old) => ({ ...old, text: '' })), 5000); return () => clearTimeout(timer); }, [said]);
  useEffect(() => {
    document.documentElement.toggleAttribute('data-big', big);
    hold(big);
    if (!big) return;
    const small = (event: KeyboardEvent) => { if (event.key === 'Escape') setBig(false); };
    addEventListener('keydown', small);
    return () => { removeEventListener('keydown', small); document.documentElement.removeAttribute('data-big'); hold(false); };
  }, [big]);

  const close = (ends: boolean) => { setBig(false); setState(ends ? 'ended' : 'away'); say(ends ? words.ended : words.away); };
  const arrive = () => {
    const inside = frame.current?.contentWindow as Inner | null;
    if (!inside?.pc) return;
    inside.pc.page = {
      say, close, small: () => setBig(false), seen: () => seen.current,
      sound: { on: () => useStore.getState().sound, turn: switchSound, listen: (each) => useStore.subscribe((now, before) => { if (now.sound !== before.sound) each(); }) },
    };
    // Where it is narrower than the real window can be, it is as high as what is in it: only the page scrolls.
    const { body } = inside.document;
    new ResizeObserver(() => setHigh(Math.ceil(body.getBoundingClientRect().height))).observe(body);
    setTimeout(() => setThere(true), 450);
  };
  const anew = (first: boolean) => { setThere(false); setState('open'); setRun({ turn: run.turn + 1, first }); say(first ? '' : words.again); };
  /** Something happens in the window: it has to be seen. */
  const happen = (what: 'tablet' | 'news') => { setState('open'); pc()?.[what](); if (box.current!.getBoundingClientRect().top < 0) box.current!.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const open = () => { setState('open'); say(''); };

  return (
    <div className="min-[1260px]:-mx-[50px]">
      <div
        ref={box} role="group" aria-label={words.name}
        className={`try-window flex scroll-mt-20 flex-col overflow-hidden bg-[#16181c] text-[#eceae5] ${big ? 'fixed inset-0 z-50' : 'relative rounded-xl shadow-[0_16px_50px_rgb(0_0_0/0.25)] ring-1 ring-ink/10 dark-edge'}`}
      >
        <div className={`h-11 flex-none ${state === 'open' ? 'flex' : 'invisible flex'} items-center gap-2.5 bg-[#1f2228] pl-3 text-fine min-[980px]:h-8`} onDoubleClick={(event) => { if (!(event.target as Element).closest('button')) setBig(!big); }}>
          <img src="/try/icon.ico" alt="" width={16} height={16} loading="lazy" />HubMods
          <div className="ml-auto flex h-full text-[#c3c5ca]">
            <button type="button" aria-label="Minimise the window" onClick={() => close(false)} className="grid w-12 place-content-center hover:bg-white/10">{round('M0 5.5h11')}</button>
            <button type="button" aria-label={big ? 'Make the window smaller' : 'Make the window as large as possible'} onClick={() => setBig(!big)} className="grid w-12 place-content-center hover:bg-white/10">{round(big ? 'M2.5 2.5v-2h8v8h-2M.5 2.5h8v8h-8z' : 'M.5.5h10v10h-10z')}</button>
            <button type="button" aria-label="Close the window" onClick={() => close(false)} className="grid w-12 place-content-center hover:bg-[#c42b1c] hover:text-white">{round('M.5.5l10 10m0-10-10 10')}</button>
          </div>
        </div>
        <div className="try-inside relative min-h-0 flex-1" style={{ '--high': high && (there || run.turn) ? `${high}px` : undefined } as React.CSSProperties}>
          {near && (
            <iframe
              key={run.turn} ref={frame} src={`/try/${run.first ? '?first' : ''}`} title={words.name} onLoad={arrive} inert={state !== 'open'}
              className="absolute inset-0 h-full w-full border-0" style={{ colorScheme: 'dark' }}
            />
          )}
          {!run.turn && (
            <picture>
              <source media="(max-width: 979px)" srcSet="/app/window-narrow.webp" />
              <img src="/app/window-deck.webp" alt={there ? '' : details.app.window.says} width={2160} height={1400} loading="lazy" className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-300 ${there ? 'opacity-0' : ''}`} />
            </picture>
          )}
          {state !== 'open' && (
            <div className="absolute inset-x-0 -top-11 bottom-0 bg-[#2b3038] bg-cover bg-center min-[980px]:-top-8" style={{ backgroundImage: 'url(/textures/wallpaper-phone.webp)' }}>
              <button type="button" onClick={open} className="m-3 grid w-24 justify-items-center gap-2 rounded-lg p-3 text-fine text-white [text-shadow:0_1px_3px_#000] hover:bg-white/20"><img src="/try/icon.ico" alt="" width={44} height={44} />HubMods</button>
              <div className="absolute inset-x-0 bottom-0 flex h-12 items-center justify-end gap-3 bg-[#f3f0ea]/90 px-4 text-fine text-[#1f2023]">
                {state === 'away' && <button type="button" onClick={open} aria-label="HubMods, next to the clock. Open its window" className="grid size-10 place-content-center rounded-md hover:bg-black/10"><img src="/try/icon.ico" alt="" width={18} height={18} /></button>}
                <time>{new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</time>
              </div>
            </div>
          )}
        </div>
        <p role="status" className={`pointer-events-none left-1/2 z-[60] w-max max-w-[min(560px,calc(100%-32px))] -translate-x-1/2 rounded-2xl bg-[#f3f0ea] px-5 py-3 text-center text-small text-[#1d1d1f] shadow-[0_10px_34px_rgb(0_0_0/0.45)] transition-opacity duration-200 empty:hidden max-[979px]:fixed max-[979px]:bottom-5 min-[980px]:absolute min-[980px]:bottom-5 ${state === 'open' ? '' : 'mb-12'}`}>{said.text}</p>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-2.5 text-small text-quiet">
        <span className="mr-1.5 max-md:w-full">{words.more}</span>
        <button type="button" className="button-quiet text-ink" onClick={() => anew(true)}>{words.start}</button>
        <button type="button" className="button-quiet text-ink" onClick={() => happen('tablet')}>{words.tablet}</button>
        <button type="button" className="button-quiet text-ink" onClick={() => happen('news')}>{words.news}</button>
        <button type="button" className="button-quiet text-ink" onClick={() => anew(false)}>{words.reset}</button>
      </div>
      <p className="mt-6 max-w-[680px] text-small text-quiet">{details.app.note}</p>
    </div>
  );
}
