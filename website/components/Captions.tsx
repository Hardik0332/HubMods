'use client';
import { useEffect, useRef } from 'react';
import { hands, site, texts, type ChapterId, type Text } from '@/content/site';
import { chapters } from '@/experience/chapters';
import * as icons from '@/interface/icons';
import { readingsAt } from '@/interface/readings';
import { goTo } from '@/lib/scroll';
import { doStep, offerWindow, openApp, setWork } from '@/lib/play';
import { live, useStore } from '@/lib/store';
import { Getting } from './Getting';
import { MiniPc } from './MiniPc';
import { FirstButtons } from './DownloadButton';
import { hasMore, MoreButton } from './Sheets';
import { TourButton } from './TourButton';

function Words({ id, index }: { id: ChapterId; index: number }) {
  const text: Text = texts[id];
  const reads = useStore((state) => state.chapter === index && state.reading);
  const beat = useStore((state) => (state.chapter === index ? state.beat : 0));
  const failed = useStore((state) => state.failed);
  const { stands } = chapters[index];
  const [top, right] = [stands === 'top', stands === 'right'];
  const quiet = top ? 'text-ink/80' : 'text-quiet-film';
  const Title = index === 0 ? 'h1' : 'h2';
  const look = index === 0 ? 'title title-start' : text.line ? 'title-line' : text.list || text.steps ? 'text-intro font-semibold md:text-label low:text-body' : 'title';
  return (
    <div data-read={reads} className="h-full text-ink">
      {text.title && <div className={`veil ${top ? `veil-top ${text.steps ? 'veil-long' : id === 'download' ? 'veil-hero' : ''}` : right ? 'veil-right' : 'veil-left'}`} />}
      <div
        className={`lines absolute ${top
          ? 'lines-top inset-x-5 top-[clamp(72px,11vh,150px)] mx-auto flex max-w-[1040px] flex-col items-center text-center flat:inset-y-0 flat:right-auto flat:left-(--side) flat:mx-0 flat:w-[36vw] flat:items-start flat:justify-center flat:pt-[52px] flat:text-left'
          : `lines-side inset-x-(--side) bottom-[76px] flex flex-col items-start wide:top-1/2 wide:bottom-auto wide:w-[min(32vw,560px)] wide:-translate-y-1/2 low:top-[calc(50%+26px)] low:w-[34vw] ${right ? 'wide:left-auto' : 'wide:right-auto'}`}`}
      >
        {text.title && <Title className={look}>{text.title}</Title>}
        {text.apps && <Apps apps={text.apps} />}
        {id === 'panel' && <Numbers />}
        {text.text && <p className={`mt-3 text-body md:mt-5 md:text-intro low:mt-2 low:text-small ${id === 'try' ? 'max-md:hidden' : ''} ${quiet}`}>{text.text}</p>}
        {text.list && (
          <ul className="mt-3 grid w-full md:mt-5 low:mt-1">
            {text.list.map(({ name, text: what, chapter }) => (
              <li key={name}>
                <a href={`#${chapter}`} onClick={(event) => { event.preventDefault(); goTo(chapters.findIndex((each) => each.id === chapter)); }} className="-mx-3 block rounded-2xl px-3 py-1.5 transition-colors duration-200 hover:bg-ink/10 md:py-3 low:py-1">
                  <span className="title block">{name}</span>
                  <span className={`block text-small md:mt-1 md:text-body low:mt-0 low:text-fine ${quiet}`}>{what}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {text.beats && (
          <p className="mt-3 text-body md:mt-5 md:text-label md:leading-[34px] low:mt-2 low:text-small low:leading-5">
            {text.beats.map((what, i) => <span key={what} aria-current={i === beat ? 'step' : undefined} className={`transition-colors duration-300 ${i === beat ? 'text-ink' : 'text-ink/76'}`}>{what} </span>)}
          </p>
        )}
        {text.steps && (
          <ol className="mt-2 grid gap-1 text-left md:mt-4 md:flex md:gap-14 flat:grid flat:gap-3 low:mt-2 low:gap-1">
            {text.steps.map((what, i) => <li key={what}><button type="button" onClick={() => doStep(i)} className="step -mx-3 flex w-full items-baseline gap-3 rounded-2xl px-3 text-left transition-colors duration-200 hover:bg-ink/10 active:bg-ink/15 whitespace-nowrap md:block flat:flex"><b>{i + 1}</b>{what}</button></li>)}
          </ol>
        )}
        {id === 'try' && <Trying />}
        {text.note && <p className={`max-w-[640px] low:hidden text-small ${id === 'try' ? 'mt-1 max-md:hidden' : id === 'panel' ? 'mt-4 max-md:hidden md:mt-6' : 'mt-4 md:mt-6'} ${quiet}`}>{text.note}</p>}
        {hasMore(id) && (
          <div className="mt-4 flex flex-wrap gap-2.5 md:mt-6 low:mt-3">
            {id === 'display' && !failed && <button type="button" onClick={offerWindow} className="button-quiet low:h-8">{hands.drag}</button>}
            <MoreButton id={id} className="low:h-8" />
          </div>
        )}
        {id === 'tabs' && <TourButton className="mt-3 md:mt-5 low:mt-2 low:h-8" />}
        {index === 0 && (
          <div className="mt-4 flex flex-col items-start gap-2.5 md:mt-6 low:mt-3">
            <div className="flex flex-wrap items-center gap-3 low:gap-2"><FirstButtons /></div>
            <p className={`text-fine text-balance! ${quiet}`}>{site.download.url ? `${site.download.price}. Version ${site.download.version}, ${site.download.size}. ` : `${site.download.waiting} for `}{site.download.systems}.</p>
          </div>
        )}
        {id === 'download' && <Getting />}
      </div>
      <p className="sr-only">{text.picture}</p>
    </div>
  );
}

/** The apps of the film as keys of the deck. The one that is in front on the monitor is lit. */
function Apps({ apps }: { apps: NonNullable<Text['apps']> }) {
  const front = useStore((state) => state.front);
  const picked = useStore((state) => state.picked);
  return (
    <ul className="mt-4 flex gap-2.5 md:mt-7 md:gap-3 low:mt-2">
      {apps.map(({ name, icon }, i) => {
        const Symbol = icons[icon as keyof typeof icons];
        const app = (['code', 'browser', 'document'] as const)[i];
        const lit = picked ? picked === app : i === front;
        return <li key={name}><button type="button" aria-pressed={lit} onClick={() => openApp(app)} className="app"><Symbol aria-hidden strokeWidth={1.6} />{name}</button></li>;
      })}
    </ul>
  );
}

/** The readings of the panel once more, in large. They follow the film like those on the hub. */
function Numbers() {
  const all = useRef<HTMLDListElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let last = -1;
    live.load = (load) => {
      const step = Math.round(load * 90);
      if (step === last) return;
      last = step;
      const { now } = readingsAt(step / 90);
      const { current: own } = slider;
      if (own && document.activeElement !== own) own.value = String(Math.round(load * 100));
      own?.style.setProperty('--at', `${Math.round(load * 100)}%`);
      all.current?.querySelectorAll('dd > b').forEach((each, i) => { each.textContent = [now.cpu.toFixed(0), now.gpu.toFixed(0), now.ram.toFixed(0), now.net.toFixed(1)][i]; });
    };
    live.load(0);
    return () => { live.load = null; };
  }, []);
  return (
    <>
    <dl ref={all} aria-hidden className="numbers">
      {[['Processor', '%'], ['Graphics', '%'], ['Memory', '%'], ['Network', 'MB/s']].map(([name, unit]) => <div key={name}><dd><b />{unit}</dd><dt>{name}</dt></div>)}
    </dl>
      <label className="mt-3 block w-full max-w-[420px] md:mt-6 low:mt-1"><span className="text-small text-ink">{hands.work}<span className="md:hidden"> ({hands.example})</span></span><input ref={slider} type="range" min={0} max={100} defaultValue={0} onChange={(event) => setWork(Number(event.target.value) / 100)} onPointerUp={(event) => event.currentTarget.blur()} className="slider block" /></label>
    </>
  );
}

/** Beside the display to try: other layouts of the keys, the small PC that follows them, and what happened. */
const LAYOUTS = [['keys', '32 keys'], ['large', '15 large keys'], ['dials', '4 dials'], ['xl', '36 keys, 6 dials']] as const;
function Trying() {
  const said = useStore((state) => state.said);
  const layout = useStore((state) => state.layout);
  const tab = useStore((state) => state.tab);
  const failed = useStore((state) => state.failed);
  return (
    <>
      {tab === 'deck' && !failed && <div role="group" aria-label="Layout of the keys" className="chips mt-3 md:mt-5 low:mt-2">{LAYOUTS.map(([id, name]) => <button key={id} type="button" aria-pressed={layout === id} onClick={() => useStore.setState({ layout: id })}>{name}</button>)}</div>}
      {tab === 'deck' && <MiniPc />}
      <p aria-live="polite" className="mt-2.5 min-h-6 text-small text-ink md:mt-4 md:min-h-7 md:text-body low:mt-1.5">{said}</p>
    </>
  );
}

/** Every text stands in the page where its chapter is, and stays in place while that lasts. */
export function Captions() {
  return chapters.map(({ id, length }, index) => (
    <section key={id} id={id} aria-label={texts[id].picture} className="relative" style={{ height: `calc(${length / 100} * var(--part) * var(--screen))` }}>
      <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: `calc(${length / 100} * var(--part) * var(--screen) + var(--screen))` }}>
        <div className="sticky top-0 h-svh"><Words id={id} index={index} /></div>
      </div>
    </section>
  ));
}
