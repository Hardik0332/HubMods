'use client';
import { useEffect, useRef, useState } from 'react';
import { links, nav, site, skip, sound as sounds, texts, tour } from '@/content/site';
import { chapters } from '@/experience/chapters';
import { goTo, skipFilm } from '@/lib/scroll';
import { live, useStore } from '@/lib/store';
import { switchSound } from '@/lib/sound';
import { stopTour } from '@/lib/tour';
import { DownloadButton } from './DownloadButton';
import { GitHubMark } from './GitHubMark';
import { Logo } from './Logo';
import { ThemeButton } from './ThemeButton';

const indexOf = (id: string) => chapters.findIndex((each) => each.id === id);

export function Nav() {
  const chapter = useStore((state) => state.chapter);
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState(false); // below the film
  const menu = useRef<HTMLButtonElement>(null);
  const { id } = chapters[chapter];

  useEffect(() => {
    const film = document.getElementById('film');
    if (!film) return;
    const look = new IntersectionObserver(([each]) => setPast(!each.isIntersecting), { rootMargin: '-52px 0px 0px 0px' });
    look.observe(film);
    return () => look.disconnect();
  }, []);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); menu.current?.focus(); } };
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, [open]);

  const items = nav.map(({ name, to, from }) => {
    const here = !past && from.includes(id);
    return (
      <li key={name}>
        <a
          href={`#${to}`}
          aria-current={here ? 'true' : undefined}
          onClick={(event) => { event.preventDefault(); setOpen(false); goTo(indexOf(to)); }}
          className={`flex h-11 items-center text-small transition-colors duration-200 md:h-[52px] md:text-fine ${here ? '' : 'text-ink/80 hover:text-ink'}`}
        >
          <span className={`border-b-[1.5px] py-0.5 ${here ? 'border-current' : 'border-transparent'}`}>{name}</span>
        </a>
      </li>
    );
  });

  return (
    <header className={`fixed inset-x-0 top-0 z-30 text-ink ${open ? 'max-md:bg-paper' : ''}`}>
      <div aria-hidden className="edge"><i /><i /><i /><i /><i /></div>
      <nav aria-label="Main" className="relative flex h-[52px] items-center gap-6 px-(--side) md:gap-5 lg:gap-6">
        <a href="#arrival" onClick={(event) => { event.preventDefault(); setOpen(false); goTo(0); }} className="flex items-center gap-2.5 text-intro font-semibold"><Logo />{site.name}</a>
        <ul className="ml-auto hidden gap-6 whitespace-nowrap md:flex md:gap-4 lg:gap-6">{items}</ul>
        <button ref={menu} type="button" aria-expanded={open} aria-controls="menu" onClick={() => setOpen(!open)} className="ml-auto h-11 px-2 text-small md:hidden">{open ? 'Close' : 'Menu'}</button>
        <a href={links.gitHub} target="_blank" rel="noopener" aria-label="HubMods on GitHub (opens in a new tab)" title="HubMods on GitHub" className="-mx-3 hidden size-11 flex-none place-content-center rounded-round transition-colors duration-100 hover:bg-ink/8 active:bg-ink/15 lg:grid"><GitHubMark /></a>
        <ThemeButton />
        {site.download.url && <DownloadButton size="small" className="max-md:hidden" />}
      </nav>
      <ul id="menu" hidden={!open} className="relative bg-paper px-(--side) pb-4 md:hidden">
        {items}
        <li><a href={links.gitHub} target="_blank" rel="noopener" onClick={() => setOpen(false)} className="flex h-11 items-center gap-2.5 text-small text-ink/80"><GitHubMark size={16} />GitHub<span className="sr-only"> (opens in a new tab)</span></a></li>
      </ul>
    </header>
  );
}

/** Where we are, with a way back and on, and a way past all of it. While the tour plays, a way to stop it. */
export function Steps() {
  const chapter = useStore((state) => state.chapter);
  const touring = useStore((state) => state.touring);
  const sound = useStore((state) => state.sound);
  const silent = useStore((state) => state.failed);
  const next = useRef<HTMLButtonElement>(null);
  const stop = useRef<HTMLButtonElement>(null);
  // Whoever started the tour with a key can stop it with a key, and is not lost afterwards.
  useEffect(() => {
    if (!touring) return;
    if (!document.activeElement?.matches(':focus-visible')) return;
    stop.current?.focus({ preventScroll: true });
    return () => { next.current?.focus({ preventScroll: true }); };
  }, [touring]);
  const name = (index: number) => { const text = texts[chapters[index].id]; return 'label' in text ? (index === 0 ? 'Start' : index === chapters.length - 1 ? 'Download' : text.label) : 'A closer look'; };
  const arrow = (to: number, sign: string, what: string) => (
    <button
      ref={what === 'Next' ? next : undefined}
      type="button"
      disabled={to < 0 || to >= chapters.length}
      aria-label={to >= 0 && to < chapters.length ? `${what} chapter: ${name(to)}` : what}
      onClick={() => goTo(to)}
      className="grid size-11 place-content-center rounded-round text-intro transition-opacity duration-200 hover:bg-ink/10 disabled:opacity-30"
    >
      <span aria-hidden>{sign}</span>
    </button>
  );
  return (
    <div className="absolute right-3 bottom-3 flex gap-2 text-ink md:right-6 md:bottom-5 low:bottom-2">
      {!touring && !silent && (
        <button type="button" role="switch" aria-checked={sound} aria-label={sounds.name} title={sound ? sounds.toOff : sounds.toOn} onClick={() => switchSound(!sound)} className="pointer-events-auto grid size-11 flex-none place-content-center rounded-round bg-bar backdrop-blur-xl transition-colors duration-200 hover:bg-paper max-[359px]:hidden">
          <svg aria-hidden width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"><path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500Z" />{sound ? <path d="M15.500 9.200a4 4 0 0 1 0 5.600M18.200 6.500a7.800 7.800 0 0 1 0 11" /> : <path d="m16 9.500 5 5M21 9.500l-5 5" />}</svg>
        </button>
      )}
      {!touring && (
        <button type="button" onClick={skipFilm} aria-label={skip.long} className="pointer-events-auto flex h-11 items-center gap-2 rounded-round bg-bar px-4 text-fine backdrop-blur-xl transition-colors duration-200 hover:bg-paper">
          <span className="md:hidden low:inline">{skip.short}</span><span className="hidden md:inline low:hidden">{skip.long}</span>
          <svg aria-hidden width="11" height="13" viewBox="0 0 11 13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5.500 1v7.500M2 5.500l3.500 3.500L9 5.500M1 12h9" /></svg>
        </button>
      )}
      <div className="pointer-events-auto flex items-center rounded-round bg-bar backdrop-blur-xl transition-colors duration-300">
      <p role="status" className="sr-only">{touring && tour.says}</p>
      {touring && (
        <button ref={stop} type="button" onClick={stopTour} className="flex h-11 items-center gap-2 rounded-round pr-1 pl-5 text-small">
          <svg aria-hidden width="10" height="10" viewBox="0 0 10 10" fill="currentColor"><rect width="10" height="10" rx="2" /></svg>{tour.stop}
        </button>
      )}
      {!touring && arrow(chapter - 1, '‹', 'Previous')}
      <div className="grid w-28 justify-items-center gap-1.5 md:w-32 low:w-14">
        <p className="text-fine low:sr-only">{name(chapter)}</p>
        {/* How far the film is. scroll.ts moves it. */}
        <i aria-hidden className="block h-0.5 w-20 overflow-hidden rounded-round bg-ink/20 low:w-full"><i ref={(bar) => { live.bar = bar; }} className="block size-full origin-left bg-ink" style={{ transform: 'scaleX(0)' }} /></i>
      </div>
      {!touring && arrow(chapter + 1, '›', 'Next')}
      </div>
    </div>
  );
}
