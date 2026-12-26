'use client';
import { site, texts, type ChapterId, type Text } from '@/content/site';
import { chapters } from '@/experience/chapters';
import { goTo } from '@/lib/scroll';
import { useStore } from '@/lib/store';
import { Getting } from './Getting';
import { DownloadButton } from './DownloadButton';
import { hasMore, MoreButton } from './Sheets';
import { TourButton } from './TourButton';

function Words({ id, index }: { id: ChapterId; index: number }) {
  const text: Text = texts[id];
  const reads = useStore((state) => state.chapter === index && state.reading);
  const beat = useStore((state) => (state.chapter === index ? state.beat : 0));
  const { stands } = chapters[index];
  const [top, right] = [stands === 'top', stands === 'right'];
  const hero = index === 0 || id === 'download';
  const quiet = top ? 'text-ink/80' : 'text-quiet-film';
  const Title = index === 0 ? 'h1' : 'h2';
  return (
    <div data-read={reads} className="h-full text-ink">
      {text.title && <div className={`veil ${top ? `veil-top ${text.steps ? 'veil-long' : hero ? 'veil-hero' : ''}` : right ? 'veil-right' : 'veil-left'}`} />}
      <div
        className={`lines absolute ${top
          ? 'lines-top inset-x-5 top-[clamp(64px,9.6vh,150px)] mx-auto flex max-w-[1040px] flex-col items-center text-center flat:inset-y-0 flat:right-auto flat:left-(--side) flat:mx-0 flat:w-[36vw] flat:items-start flat:justify-center flat:pt-[52px] flat:text-left'
          : `lines-side inset-x-(--side) bottom-[72px] flex flex-col items-start wide:top-1/2 wide:bottom-auto wide:w-[min(32vw,560px)] wide:-translate-y-1/2 low:top-[calc(50%+26px)] low:w-[34vw] ${right ? 'wide:left-auto' : 'wide:right-auto'}`}`}      >
        {text.label && (
          // On tall screens the small button stands beside the label, where there is room for it.
          <div className={top ? '' : 'flex w-full items-center justify-between'}>
            <p className="text-body font-semibold md:text-label low:text-small">{text.label}</p>
            {hasMore(id) && <MoreButton id={id} className="-my-2.5 wide:hidden low:-my-1.5 low:inline-flex low:h-8" />}
            {id === 'tabs' && <TourButton className="-my-2.5 wide:hidden low:-my-1.5 low:inline-flex low:h-8" />}
          </div>
        )}
        {text.title && <Title className={`mt-1.5 md:mt-2 low:mt-1 ${index === 0 ? 'title title-start' : hero ? 'title-hero' : 'title'}`}>{text.title}</Title>}
        {text.text && <p className={`mt-3 text-body md:mt-4 md:text-intro low:mt-2 low:text-small ${quiet}`}>{text.text}</p>}
        {text.list && (
          <ul className="mt-4 grid w-full gap-1 md:mt-6 md:gap-2 low:mt-1 low:gap-0">
            {text.list.map(({ name, text: what, chapter }) => (
              <li key={name}>
                <a href={`#${chapter}`} onClick={(event) => { event.preventDefault(); goTo(chapters.findIndex((each) => each.id === chapter)); }} className="-mx-3 block rounded-2xl px-3 py-2 low:py-1 transition-colors duration-200 hover:bg-ink/10">
                  <span className="text-body font-semibold md:text-intro low:text-small">{name}</span>
                  <span className={`block text-small md:text-body low:text-fine ${quiet}`}>{what}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        {text.beats && (
          <ol className="mt-4 grid gap-2.5 md:mt-6 md:gap-4 low:mt-2 low:gap-1.5">
            {text.beats.map((what, i) => (
              <li key={what} aria-current={i === beat ? 'step' : undefined} className={`border-l-2 pl-4 text-body transition-colors duration-300 md:text-intro low:text-small ${i === beat ? 'border-ink text-ink' : 'border-ink/20 text-quiet-film'}`}>{what}</li>
            ))}
          </ol>
        )}
        {text.steps && (
          <ol className="mt-4 grid gap-3 text-left md:mt-6 md:flex md:gap-10 flat:grid flat:gap-4 low:mt-3 low:gap-2">
            {text.steps.map((what, i) => (
              <li key={what} className="flex items-center gap-4 text-body md:text-intro low:gap-3 low:text-small"><span className="grid size-8 low:size-6 low:text-fine flex-none place-content-center rounded-round bg-ink text-small font-semibold text-paper tabular-nums">{i + 1}</span>{what}</li>
            ))}
          </ol>
        )}
        {id === 'try' && <Said />}
        {text.note && <p className={`mt-4 max-w-[640px] low:hidden text-small md:mt-6 ${quiet}`}>{text.note}</p>}
        {hasMore(id) && <MoreButton id={id} className="mt-6 hidden wide:inline-flex low:hidden" />}
        {id === 'tabs' && <TourButton className="mt-6 hidden wide:inline-flex low:hidden" />}
        {index === 0 && (
          <div className="mt-4 flex flex-col items-center gap-2.5 md:mt-5 flat:items-start low:mt-3">
            <div className="flex flex-wrap items-center justify-center gap-3 flat:justify-start low:gap-2"><DownloadButton /><TourButton /></div>
            <p className="text-fine text-ink/80 low:hidden">Version {site.download.version}, {site.download.size}. {site.download.systems}.</p>
          </div>
        )}
        {id === 'download' && <Getting />}
      </div>
      <p className="sr-only">{text.picture}</p>
    </div>
  );
}

/** Says what a touch on the hub would do on a real PC. */
function Said() {
  const said = useStore((state) => state.said);
  return <p aria-live="polite" className="mt-4 min-h-14 text-body text-ink md:mt-6 md:text-intro low:mt-2 low:text-small">{said}</p>;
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
