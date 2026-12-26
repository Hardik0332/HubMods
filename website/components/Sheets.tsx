'use client';
// Learn more: everything a tab can do, on a sheet beside the hub, or below it on tall screens.
import { useEffect, useRef } from 'react';
import { more, texts } from '@/content/site';
import { hold } from '@/lib/scroll';

type Tab = keyof typeof more;
const TABS = Object.keys(more) as Tab[];
export const hasMore = (id: string): id is Tab => id in more;

/** Opens the sheet of a tab. */
export function MoreButton({ id, className = '' }: { id: Tab; className?: string }) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={`Learn more about ${texts[id].label}`}
      onClick={() => { (document.getElementById(`more-${id}`) as HTMLDialogElement).showModal(); hold(true); }}
      className={`button-quiet ${className}`}
    >
      Learn more
    </button>
  );
}

function Sheet({ id }: { id: Tab }) {
  const { title, text, groups, needs, link } = more[id];
  const sheet = useRef<HTMLDialogElement>(null);
  const inside = useRef<HTMLDivElement>(null);
  // The page behind stays where it is, also when the sheet has nothing left to scroll.
  useEffect(() => {
    const box = sheet.current;
    if (!box) return;
    const keep = (event: Event) => { const list = inside.current; if (!list?.contains(event.target as Node) || list.scrollHeight <= list.clientHeight) event.preventDefault(); };
    box.addEventListener('wheel', keep, { passive: false });
    box.addEventListener('touchmove', keep, { passive: false });
    return () => { box.removeEventListener('wheel', keep); box.removeEventListener('touchmove', keep); };
  }, []);
  const close = () => sheet.current?.close();
  return (
    <dialog
      ref={sheet}
      id={`more-${id}`}
      aria-labelledby={`more-${id}-title`}
      onClose={() => { hold(false); inside.current?.scrollTo(0, 0); }}
      onClick={(event) => { if (event.target === sheet.current) close(); }}
      className={`sheet ${id === 'panel' ? 'sheet-right' : ''}`}
    >
      <div className="flex h-full flex-col">
        <div className="flex flex-none items-center justify-between py-2 pr-2 pl-6 md:pl-8">
          <p className="text-body font-semibold">{texts[id].label}</p>
          <button type="button" onClick={close} aria-label="Close" className="grid size-11 place-content-center rounded-round transition-colors duration-100 hover:bg-ink/8 active:bg-ink/15">
            <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><path d="m2 2 12 12M14 2 2 14" /></svg>
          </button>
        </div>
        <div ref={inside} data-lenis-prevent tabIndex={0} role="region" aria-labelledby={`more-${id}-title`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-10 focus-visible:-outline-offset-2 md:px-8">
          <h2 id={`more-${id}-title`} className="title">{title}</h2>
          <p className="mt-3 text-body text-quiet">{text}</p>
          {groups.map((group) => (
            <section key={group.title} className="mt-8">
              <h3 className="text-body font-semibold md:text-intro">{group.title}</h3>
              <ul className="mt-2">
                {group.rows.map(({ name, text: what }) => (
                  <li key={what} className="border-t border-ink/15 py-2.5 text-small md:text-body">
                    {name ? <span className="grid grid-cols-[104px_1fr] gap-4 md:grid-cols-[128px_1fr]"><span>{name}</span><span className="text-quiet">{what}</span></span> : <span className="text-quiet">{what}</span>}
                  </li>
                ))}
              </ul>
              {group.names && <ul className="grid grid-cols-2 gap-x-6 gap-y-1 text-small sm:grid-cols-3">{group.names.map((name) => <li key={name}>{name}</li>)}</ul>}
            </section>
          ))}
          <section className="mt-8">
            <h3 className="text-body font-semibold md:text-intro">What you need</h3>
            {needs.map(({ text: what }) => <p key={what} className="mt-2 border-t border-ink/15 pt-2.5 text-small text-quiet md:text-body">{what}</p>)}
            {link && <p className="mt-4 text-small md:text-body"><a href={link.url} target="_blank" rel="noopener" className="link">{link.text}<span className="sr-only"> (opens in a new tab)</span></a></p>}
          </section>
        </div>
      </div>
    </dialog>
  );
}

export function Sheets() { return TABS.map((id) => <Sheet key={id} id={id} />); }
