'use client';
// The small PC beside the display: it shows at once what each key does.
import { Pause, Play, Star, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SONGS } from '@/interface/data';
import { usePc } from '@/lib/pc';

const note = 'absolute right-3 rounded-lg bg-white px-2.5 py-1.5 text-[11px] leading-4 text-[#1d1d1f] shadow-[0_2px_12px_rgb(0_0_0/0.25)]';
const PAGES: Record<string, string> = { HubMods: 'Stream Deck keys on your smart display', Weather: 'Partly cloudy, 19°', Maps: 'The way home: 12 minutes', News: 'A quiet day on the desk', Recipes: 'Coffee, in four steps', Music: 'Gymnopédie No. 1', 'New tab': 'Where do you want to go?' };

function Browser() {
  const { tabs, on, zoom, star, hidden, full, low, panel, turns } = usePc((pc) => pc.browser);
  return (
    <div className={`flex h-full flex-col ${hidden ? 'bg-[#2b2a33] text-[#eceaf4]' : 'bg-white text-[#1d1d1f]'}`}>
      {!full && (
        <>
          <div className={`flex gap-1 px-2 pt-1.5 ${hidden ? 'bg-[#1c1b22]' : 'bg-[#d9dce1]'}`}>
            {tabs.map((name, i) => <span key={`${name}${i}`} className={`truncate rounded-t-lg px-3 py-1 text-[11px] leading-4 font-medium transition-colors ${i === on ? (hidden ? 'bg-[#2b2a33]' : 'bg-[#f5f6f8]') : 'opacity-60'}`}>{name}</span>)}
          </div>
          <div className={`flex items-center gap-2 px-3 py-1.5 ${hidden ? '' : 'bg-[#f5f6f8]'}`}>
            <span className={`flex-1 truncate rounded-full px-3 py-0.5 text-[11px] leading-4 ${hidden ? 'bg-black/30' : 'bg-[#e6e8ec]'} ${panel === 'address' ? 'ring-2 ring-[#2f6fd6]' : ''}`}>{panel === 'address' ? '|' : `${hidden ? 'Private: ' : ''}${tabs[on].toLowerCase().replace(' ', '-')}.example`}</span>
            <Star size={14} fill={star ? '#e0a030' : 'none'} color={star ? '#e0a030' : 'currentColor'} aria-hidden />
          </div>
        </>
      )}
      <div className="relative flex-1 overflow-hidden">
        <div key={turns} className="mini-load absolute inset-x-0 top-0 h-0.5 bg-[#2f6fd6]" />
        <div className="px-4 pt-3 transition-transform duration-300" style={{ transform: `translateY(${low ? -46 : 0}px) scale(${zoom / 100})`, transformOrigin: '0 0' }}>
          <b className="block text-[15px] leading-5">{tabs[on]}</b>
          <span className="block text-[12px] leading-5">{PAGES[tabs[on]] ?? ''}</span>
          <i className="mt-2 block h-1.5 w-4/5 rounded bg-current opacity-15" /><i className="mt-1.5 block h-1.5 w-3/5 rounded bg-current opacity-15" /><i className="mt-1.5 block h-1.5 w-3/4 rounded bg-current opacity-15" />
          <span className="mt-3 block text-[11px]">The end of the page</span>
        </div>
        {panel === 'find' && <span className={`${note} top-2`}>Find: <b>deck</b> &nbsp;1 of 3</span>}
        {['History', 'Downloads', 'Print'].includes(panel) && <span className={`${note} top-2`}><b className="block">{panel}</b>{{ History: 'HubMods, 10:21', Downloads: 'HubMods-Setup.exe', Print: '1 page' }[panel]}</span>}
        {panel === 'DevTools' && <span className="absolute inset-x-0 bottom-0 bg-[#1f2023] px-3 py-1.5 font-mono text-[10.5px] leading-4 text-[#9ccc4e]">&lt;h1&gt;{tabs[on]}&lt;/h1&gt;</span>}
      </div>
    </div>
  );
}
function Document() {
  const { bold, italic, under, look, size, side, list, inset, panel, track, link } = usePc((pc) => pc.document);
  const saved = usePc((pc) => pc.saved);
  const large = { text: size, h1: 28, h2: 22 }[look];
  return (
    <div className="flex h-full flex-col bg-[#eceae6] text-[#1d1d1f]">
      <div className="flex justify-between bg-[#fbfaf8] px-3 py-1.5 text-[11px] leading-4 font-medium"><span>Document{saved ? '' : ' •'}</span><span className="tabular-nums">{{ text: 'Normal', h1: 'Heading 1', h2: 'Heading 2' }[look]} · {large} pt</span></div>
      <div className="relative mx-4 mt-3 flex-1 overflow-hidden rounded-t bg-white px-5 pt-4 shadow" style={{ textAlign: side }}>
        <p className="transition-all duration-150" style={{ fontSize: large * 0.92, lineHeight: 1.25, fontWeight: bold || look !== 'text' ? 700 : 400, fontStyle: italic ? 'italic' : undefined, textDecoration: under || link ? 'underline' : undefined, color: link ? '#1a5fb4' : track ? '#b3261e' : undefined, paddingLeft: inset * 18 }}>
          {list && '• '}{panel === 'Find' ? <><mark>My desk</mark> setup</> : panel === 'Replace' ? 'My new desk setup' : 'My desk setup'}
        </p>
        <i className="mt-3 inline-block h-1.5 w-4/5 rounded bg-black/12" /><i className="mt-1.5 inline-block h-1.5 w-3/5 rounded bg-black/12" />
        {panel === 'Comment' && <span className={`${note} top-2 text-left`}><b className="block">You</b>Looks good.</span>}
        {panel === 'Spelling' && <span className={`${note} top-2`}>No mistakes found</span>}
        {panel === 'Page break' && <span className="absolute inset-x-0 bottom-3 border-t border-dashed border-black/40 text-center text-[10px]">Page 2</span>}
      </div>
    </div>
  );
}
function Code() {
  const { line, state, panel, off, split, dot, tidy, name } = usePc((pc) => pc.code);
  const saved = usePc((pc) => pc.saved);
  const lines = [`const ${name} = deck.keys(32);`, `${tidy ? '' : '    '}for (const key of ${name}) {`, '  key.follow(app);', '}', 'show(display);'];
  const text = (
    <pre className="flex-1 overflow-hidden py-2 font-mono text-[11.5px] leading-[19px]">
      {lines.map((each, i) => <span key={i} className={`block px-2 ${i === line ? (state === 'waits' ? 'bg-[#5b4a12]' : 'bg-white/8') : ''} ${off && i === line ? 'text-[#6a9955]' : ''}`}><i className={`mr-2 inline-block size-2 rounded-full ${dot && i === 1 ? 'bg-[#d6483f]' : ''}`} />{off && i === line ? '// ' : ''}{each}</span>)}
    </pre>
  );
  return (
    <div className="flex h-full flex-col bg-[#1e1f24] text-[#d8dae0]">
      <div className="flex justify-between bg-[#16171b] px-3 py-1.5 text-[11px] leading-4"><span>deck.ts{saved ? '' : ' •'}</span><span>{{ off: '', runs: 'Running', waits: 'Paused in line 2' }[state]}</span></div>
      <div className="relative flex min-h-0 flex-1">
        {panel === 'Files' && <span className="w-20 bg-[#24252b] px-2 py-2 text-[11px] leading-5">app.ts<br /><b>deck.ts</b><br />hub.ts</span>}
        {text}{split && <div className="flex w-1/2 border-l border-white/15">{text}</div>}
        {panel && !['Files', 'Terminal'].includes(panel) && <span className={`${note} top-2`}><b className="block">{panel}</b>{{ Problems: 'None', Source: '1 change', Extensions: '3 installed', Usages: '2 places', 'Quick fix': 'Import “deck”' }[panel] ?? 'deck.ts'}</span>}
      </div>
      {panel === 'Terminal' && <div className="bg-black px-3 py-1.5 font-mono text-[11px] leading-4">&gt; run deck{state === 'runs' && <span className="block text-[#9ccc4e]">32 keys on your display</span>}</div>}
    </div>
  );
}
/** What Windows shows for a moment when a key changes the sound. */
function Sound() {
  const { sound, volume, muted, plays, song } = usePc();
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (!sound) return; setSeen(true); const timer = setTimeout(() => setSeen(false), 1900); return () => clearTimeout(timer); }, [sound]);
  const Sign = muted ? VolumeX : Volume2;
  const Way = plays ? Play : Pause;
  return (
    <div className={`absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-[#202125] px-4 py-2.5 text-[11.5px] leading-4 whitespace-nowrap text-white shadow-lg transition-opacity duration-200 ${seen ? 'opacity-100' : 'opacity-0'}`}>
      <Sign size={15} aria-hidden /><i className="block h-1 w-20 overflow-hidden rounded bg-white/25"><i className="block h-full rounded bg-[#ffb454] transition-[width]" style={{ width: `${muted ? 0 : volume}%` }} /></i>
      <Way size={13} aria-hidden /><span>{SONGS[song].name}</span>
    </div>
  );
}

export function MiniPc() {
  const app = usePc((pc) => pc.app);
  return (
    <div aria-hidden className="mini relative mt-3 h-[132px] w-full max-w-[440px] overflow-hidden rounded-xl text-left ring-1 ring-ink/20 shadow-[0_10px_34px_rgb(0_0_0/0.28)] md:mt-5 md:h-[212px] low:mt-2 low:h-[104px]">
      {app === 'browser' ? <Browser /> : app === 'document' ? <Document /> : <Code />}
      <Sound />
    </div>
  );
}
