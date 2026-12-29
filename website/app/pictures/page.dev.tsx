'use client';
// Shows one screen of the hub, for the photographer (tests/pictures.mjs). It is not part of the
// finished site: next.config.ts only knows this page while pictures are taken.
import { useEffect, useState } from 'react';
import { DashHub } from '@/interface/DashHub';
import { Deck, Display, Idle, Mixed, Panel, Window } from '@/interface/Hub';
import { TASKS, WINDOW, WINDOW_EDGE } from '@/interface/data';

const before = TASKS.map(([, done]) => done);
const after = before.map((done, i) => done || i === 2);
const alone = (inside: React.ReactNode) => <div className="hub" style={{ background: 'none', width: WINDOW.w + 2 * WINDOW_EDGE, height: WINDOW.h + 2 * WINDOW_EDGE }}>{inside}</div>;
const place = { x: WINDOW_EDGE, y: WINDOW_EDGE, w: WINDOW.w, h: WINDOW.h };
const pictures: Record<string, React.ReactNode> = {
  'hub-deck-browser': <Deck app="browser" />, 'hub-deck-code': <Deck app="code" />, 'hub-deck-document': <Deck app="document" />,
  'hub-display-empty': <Display />, 'hub-display': <Display><Window done={after} /></Display>,
  'hub-large': <Deck app="document" large />, 'hub-info': <Mixed kind="info" />, 'hub-dials': <Mixed kind="dials" />, 'hub-xl': <Mixed kind="xl" />,
  'hub-panel': <Panel ways={false} />, 'hub-panel-ways': <Panel />, 'hub-idle': <Idle />, 'hub-dashhub': <DashHub />,
  'hub-browser': (
    <div style={{ width: 1096, height: 685, background: '#000', display: 'flex', flexDirection: 'column', fontFamily: 'var(--font-sans)', overflow: 'hidden' }}>
      <div style={{ height: 34, background: '#d9dce1', display: 'flex', alignItems: 'end', padding: '0 10px' }}>
        <span style={{ height: 27, minWidth: 190, background: '#f5f6f8', borderRadius: '9px 9px 0 0', padding: '0 14px', font: '500 13px/27px var(--font-sans)', color: '#202124' }}>HubMods</span>
      </div>
      <div style={{ height: 40, background: '#f5f6f8', display: 'flex', alignItems: 'center', gap: 14, padding: '0 16px', color: '#55585e', font: '400 14px/1 var(--font-sans)' }}>
        <svg width="66" height="16" viewBox="0 0 66 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M14 8H3m5-5L3 8l5 5M25 8h11m-5-5 5 5-5 5M61 5.5A6 6 0 1 0 62 9m0-7v4h-4" /></svg>
        <span style={{ flex: 1, height: 28, borderRadius: 14, background: '#e6e8ec', padding: '0 16px', lineHeight: '28px' }}>192.168.1.20</span>
      </div>
      <div style={{ flex: 1, position: 'relative' }}><div style={{ position: 'absolute', left: 26, top: 0 }}><Deck app="code" /></div></div>
    </div>
  ),
  window: alone(<Window done={before} place={place} />),
  'window-held': alone(<><Window done={before} place={place} /><svg width="30" height="42" viewBox="0 0 20 28" style={{ position: 'absolute', left: WINDOW_EDGE + 236, top: WINDOW_EDGE + 20 }}><path d="M2 2v20l5-4.6 3.4 7.8 3.6-1.6-3.4-7.6H18z" fill="#fff" stroke="#1d1d1f" strokeWidth="1.6" /></svg></>),
};
export default function Pictures() {
  const [name, setName] = useState('');
  useEffect(() => { document.documentElement.style.background = document.body.style.background = 'none'; setName(new URLSearchParams(location.search).get('name') ?? ''); }, []);
  return <div id="picture" style={{ width: 'fit-content' }} data-names={Object.keys(pictures).join()}>{pictures[name]}</div>;
}
