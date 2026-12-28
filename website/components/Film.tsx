'use client';
import dynamic from 'next/dynamic';
import { Component, useEffect, useRef, useState } from 'react';
import { startScroll } from '@/lib/scroll';
import { useStore } from '@/lib/store';
import { Captions } from './Captions';
import { Divider } from './Divider';
import { Hands } from './Hands';
import { HubPage } from './HubPage';
import { Steps } from './Nav';
import { Words } from './Words';
import { Sheets } from './Sheets';
import { Stills } from './Stills';

const Stage = dynamic(() => import('@/experience/Stage'), { ssr: false });

/** If the 3D fails, the film goes on as pictures. */
class Safe extends Component<{ children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch() { useStore.setState({ failed: true }); }
  render() { return this.state.broken ? null : this.props.children; }
}
function canDraw() {
  try {
    const context = document.createElement('canvas').getContext('webgl2');
    if (!context) return false;
    const card = String(context.getParameter(context.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER));
    context.getExtension('WEBGL_lose_context')?.loseContext();
    // Without a graphics card the processor would draw the 3D, about two pictures a second. The still pictures
    // are smooth there, and just as sharp.
    return !/SwiftShader|Basic Render|llvmpipe|softpipe/i.test(card);
  } catch { return false; }
}

/** Says how much is there, and never stands in the way. */
function Loading() {
  const { loaded, ready, failed } = useStore();
  return (
    <p role="status" className={`absolute bottom-7 left-6 text-fine text-ink/80 tabular-nums transition-opacity duration-300 ${ready ? 'opacity-0' : ''} ${failed ? 'sr-only' : ''}`}>
      {failed ? 'Shown as pictures, because this browser cannot draw the 3D view.' : ready ? '' : `Setting up the desk, ${Math.round(loaded * 100)} %`}
    </p>
  );
}

/** On its own, so that a new chapter does not draw the whole film anew. */
function Pictures({ line }: { line: React.RefObject<HTMLDivElement | null> }) {
  const needed = useStore(({ ready, failed, chapter }) => failed || (!ready && chapter > 0));
  return needed ? <Stills line={line} /> : null;
}

export function Film() {
  const film = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const ready = useStore((state) => state.ready);
  const failed = useStore((state) => state.failed);
  const [able, setAble] = useState(false);
  useEffect(() => startScroll(film.current!), []);
  useEffect(() => { const yes = canDraw(); setAble(yes); if (!yes) useStore.setState({ failed: true }); }, []);
  // A phone that slept, or that needed its memory for something else, can take the 3D away. It gets a few more
  // chances when the page is seen again. A device that is too slow for it (`slow`) keeps the pictures.
  const again = useRef(0);
  const slow = useStore((state) => state.slow);
  useEffect(() => {
    if (!failed || !able || slow || again.current > 2) return;
    let gone = false;
    const retry = () => { if (document.hidden || gone) return; gone = true; again.current++; useStore.setState({ failed: false, ready: false, loaded: 0 }); };
    const timer = setTimeout(retry, 1500);
    document.addEventListener('visibilitychange', retry);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', retry); };
  }, [failed, able, slow]);
  return (
    <div id="film" ref={film} className="relative" style={{ paddingBottom: 'var(--screen)' }}>
      <div className="absolute inset-0">
        <div className="sticky top-0 h-(--screen) touch-pan-y overflow-hidden bg-room select-none">
          {/* The same view as the first of the film, for each shape of window, by day and in the
              evening. The one that is not shown is not loaded. */}
          {(['', '-evening'] as const).map((when) => (
            <picture key={when} className={when ? 'only-dark' : 'only-light'}>
              <source media="(max-aspect-ratio: 4/5)" srcSet={`/posters/start-tall${when}.webp`} />
              <source media="(max-height: 520px)" srcSet={`/posters/start-flat${when}.webp`} />
              <source media="(max-height: 840px) and (min-aspect-ratio: 8/5)" srcSet={`/posters/start-low${when}.webp`} />
              <source media="(max-aspect-ratio: 169/100)" srcSet={`/posters/start-middle${when}.webp`} />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/posters/start${when}.webp`} alt="" loading="lazy" fetchPriority="high" className="absolute inset-0 size-full object-cover" />
            </picture>
          ))}
          <Pictures line={line} />
          <div className={`absolute inset-0 transition-opacity duration-500 ${ready ? '' : 'opacity-0'}`}>{able && !failed && <Safe><Stage line={line} /></Safe>}</div>
          <HubPage />
          <Hands />
          <Words />
          <Loading />
          <Divider line={line} />
        </div>
      </div>
      <div className="pointer-events-none relative"><Captions /></div>
      <div className="pointer-events-none absolute inset-0"><div className="sticky top-0 h-dvh"><Steps /></div></div>
      <Sheets />
    </div>
  );
}
