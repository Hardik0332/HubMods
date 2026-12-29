/* eslint-disable @next/next/no-img-element */
import { details, links, site, music } from '@/content/site';
import { Recording } from './Recording';

const line = 'border-t border-ink/15';

function Part({ id, title, text, children }: { id: string; title: string; text?: string; children: React.ReactNode }) {
  return (
    <section id={id} tabIndex={-1} aria-labelledby={`${id}-title`} className="min-w-0 scroll-mt-24 outline-none">
      <h2 id={`${id}-title`} className="title">{title}</h2>
      {text && <p className="mt-3 max-w-[680px] text-body text-quiet">{text}</p>}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function Questions({ title, rows }: { title: string; rows: readonly { ask: string; answer: string }[] }) {
  return (
    <div>
      <h3 className="text-intro font-semibold">{title}</h3>
      <div className="mt-3 border-b border-ink/15">
        {rows.map(({ ask, answer }) => (
          <details key={ask} className={`group ${line}`}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-4 text-body font-semibold [&::-webkit-details-marker]:hidden">
              {ask}
              <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="flex-none transition-transform duration-240 group-open:rotate-45"><path d="M7 1v12M1 7h12" /></svg>
            </summary>
            <p className="max-w-[680px] pr-8 pb-5 text-body text-quiet">{answer}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

/** The real window of the app. */
const Shot = ({ name, says }: { name: string; says: string }) => <img src={`/app/${name}.webp`} alt={says} width={2160} height={1464} loading="lazy" className="h-auto w-full rounded-xl ring-1 ring-ink/10 shadow-[0_16px_50px_rgb(0_0_0/0.25)]" />;

/** The normal page below the film: everything that has to be known before the download. */
export function Details() {
  const { app, needs, screens, questions, notes } = details;
  return (
    <div className="relative z-10 bg-paper px-(--side) pt-24 pb-10 md:pt-32">
      <div className="mx-auto grid max-w-[980px] gap-24 md:gap-32">
        <Part id="app" title={app.title} text={app.text}>
          <Shot {...app.window} />
          <div className="mt-14 grid items-center gap-x-12 gap-y-6 md:mt-20 md:grid-cols-[1.5fr_1fr]">
            <Recording name={app.recording.name} says={app.recording.says} />
            <div><h3 className="text-intro font-semibold">{app.recording.title}</h3><p className="mt-2 text-body text-quiet">{app.recording.text}</p></div>
          </div>
          <div className="mt-14 grid gap-x-10 gap-y-10 md:mt-20 md:grid-cols-2">
            {app.others.map(({ text, ...shot }) => <figure key={shot.name}><Shot {...shot} /><figcaption className="mt-4 text-body text-quiet">{text}</figcaption></figure>)}
          </div>
          <p className="mt-8 text-small text-quiet">{app.note}</p>
        </Part>

        <Part id="details" title={needs.title}>
          <dl className="grid gap-x-12 gap-y-6 md:grid-cols-2">
            {needs.rows.map(({ name, text }) => (
              <div key={name} className={`${line} pt-4`}><dt className="text-body font-semibold">{name}</dt><dd className="mt-1 text-body text-quiet">{text}</dd></div>
            ))}
          </dl>
        </Part>

        <Part id="screens" title={screens.title} text={screens.text}>
          {/* On phones it can be moved sideways, so that the screens stay large enough to see. */}
          <div tabIndex={0} role="group" aria-label={screens.picture} className="-mx-(--side) mb-10 overflow-x-auto px-(--side) md:mx-0 md:px-0">
            {(['', '-evening'] as const).map((when) => (
              <img key={when} src={`/posters/row${when}.webp`} alt="" width={1960} height={353} loading="lazy" className={`h-[150px] w-auto max-w-none rounded-2xl md:h-auto md:w-full ${when ? 'only-dark' : 'only-light'}`} />
            ))}
          </div>
          <table className="w-full text-left text-small md:text-body">
            <thead><tr>{screens.head.map((name, i) => <th key={name} scope="col" className={`pb-3 font-semibold ${i === 1 ? 'hidden md:table-cell' : ''} ${i < 2 ? 'pr-6' : ''}`}>{name}</th>)}</tr></thead>
            <tbody>
              {screens.rows.map(({ name, how, state, sure }) => (
                <tr key={name} className={line}>
                  <th scope="row" className="py-3 pr-6 align-top font-normal">{name}<span className="block text-quiet md:hidden">{how}</span></th>
                  <td className="hidden py-3 pr-6 align-top text-quiet md:table-cell">{how}</td>
                  <td className={`w-[34%] py-3 align-top ${sure ? 'font-semibold' : 'text-quiet'}`}>{state}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={`${line} max-w-none pt-4 text-small text-quiet`}>{screens.note}</p>
        </Part>

        <Part id="questions" title={questions.title}>
          <div className="grid gap-12">{questions.groups.map((group) => <Questions key={group.title} {...group} />)}</div>
        </Part>

        <Part id="notes" title={notes.title} text={notes.current}>
          <dl className="border-b border-ink/15">
            {notes.rows.map(({ name, text }) => (
              <div key={name} className={`${line} grid grid-cols-[56px_1fr] gap-4 py-4 md:grid-cols-[128px_1fr]`}><dt className="text-body font-semibold tabular-nums">{name}</dt><dd className="text-body text-quiet">{text}</dd></div>
            ))}
          </dl>
        </Part>

        <footer className={`${line} grid gap-4 pt-6 text-fine text-quiet`}>
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-ink">
            <li><a href={links.gitHub} target="_blank" rel="noopener" className="link">HubMods on GitHub<span className="sr-only"> (opens in a new tab)</span></a></li>
            <li><a href={links.streamDeck} target="_blank" rel="noopener" className="link">Stream Deck app<span className="sr-only"> (opens in a new tab)</span></a></li>
            <li><a href={links.phoneBox} target="_blank" rel="noopener" className="link">PhoneBox<span className="sr-only"> (opens in a new tab)</span></a></li>
            <li><a href={links.dashHub} target="_blank" rel="noopener" className="link">DashHub<span className="sr-only"> (opens in a new tab)</span></a></li>
            {site.contact && <li><a href={`mailto:${site.contact}`} className="link">{site.contact}</a></li>}
            <li><a href="/terms" className="link">Terms of use</a></li>
            <li><a href="#arrival" className="link">Back to the start</a></li>
          </ul>
          <p className="max-w-[680px]">{details.small}</p>
          <p className="max-w-[680px]">
            {music.title}{' '}
            {music.players.map(({ song, by, url, licence, terms }, i) => (
              <span key={song}>{i > 0 && ', '}<a href={url} target="_blank" rel="noopener" className="link text-ink">{song}<span className="sr-only"> (opens in a new tab)</span></a> {by} ({terms ? <a href={terms} target="_blank" rel="noopener" className="link">{licence}<span className="sr-only"> (opens in a new tab)</span></a> : licence})</span>
            ))}.
          </p>
          <p>© 2026 <a href={links.maker} target="_blank" rel="noopener" className="link text-ink">{details.owner}<span className="sr-only"> on GitHub (opens in a new tab)</span></a>. Version {site.download.version}.</p>
        </footer>
      </div>
    </div>
  );
}
