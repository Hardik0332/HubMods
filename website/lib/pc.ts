// A small made-up PC, which shows what each key of the deck does: a browser, a document and a code editor.
import { create } from 'zustand';
import type { App, Key } from '@/interface/data';

type Browser = { tabs: string[]; on: number; closed: string[]; zoom: number; star: boolean; hidden: boolean; full: boolean; low: boolean; panel: string; turns: number };
type Document = { bold: boolean; italic: boolean; under: boolean; look: 'text' | 'h1' | 'h2'; size: number; side: 'left' | 'center' | 'right'; list: boolean; inset: number; panel: string; track: boolean; link: boolean };
type Code = { line: number; state: 'off' | 'runs' | 'waits'; panel: string; off: boolean; split: boolean; dot: boolean; tidy: boolean; name: string };
type Pc = { app: App; browser: Browser; document: Document; code: Code; before: Document[]; saved: boolean; volume: number; muted: boolean; plays: boolean; song: number; sound: number; copied: Document | null };

const fresh = (): Pc => ({
  app: 'browser',
  browser: { tabs: ['HubMods', 'Weather'], on: 0, closed: [], zoom: 100, star: false, hidden: false, full: false, low: false, panel: '', turns: 0 },
  document: { bold: false, italic: false, under: false, look: 'text', size: 18, side: 'left', list: false, inset: 0, panel: '', track: false, link: false },
  code: { line: 1, state: 'off', panel: '', off: false, split: false, dot: false, tidy: false, name: 'keys' },
  before: [], saved: true, volume: 42, muted: false, plays: true, song: 0, sound: 0, copied: null,
});
export const usePc = create<Pc>(fresh);
export const newPc = () => usePc.setState(fresh());
const NAMES = ['New tab', 'Maps', 'News', 'Recipes', 'Music'];
const round = (value: number, all: number) => (value + all) % all;

function inBrowser(label: string, b: Browser): Partial<Browser> {
  const open = (name: string) => ({ tabs: [...b.tabs, name].slice(-4), on: Math.min(3, b.tabs.length), panel: '' });
  const panel = (name: string) => ({ panel: b.panel === name ? '' : name });
  switch (label) {
    case 'Back': return { on: round(b.on - 1, b.tabs.length), panel: '' };
    case 'Forward': return { on: round(b.on + 1, b.tabs.length), panel: '' };
    case 'Prev tab': return { on: round(b.on - 1, b.tabs.length) };
    case 'Next tab': return { on: round(b.on + 1, b.tabs.length) };
    case 'Reload': return { turns: b.turns + 1 };
    case 'New tab': return open(NAMES[(b.tabs.length + b.closed.length) % NAMES.length]);
    case 'Window': return { ...open('New tab'), tabs: ['New tab'], on: 0, closed: [...b.closed, ...b.tabs] };
    case 'Close tab': return b.tabs.length < 2 ? { tabs: ['New tab'], on: 0 } : { tabs: b.tabs.filter((_, i) => i !== b.on), closed: [...b.closed, b.tabs[b.on]], on: Math.max(0, b.on - 1) };
    case 'Reopen': return b.closed.length ? { ...open(b.closed[b.closed.length - 1]), closed: b.closed.slice(0, -1) } : {};
    case 'Private': return { hidden: !b.hidden };
    case 'Address': return panel('address');
    case 'Find': case 'Find tab': return panel('find');
    case 'Bookmark': return { star: !b.star };
    case 'History': case 'Downloads': case 'Print': case 'DevTools': return panel(label);
    case 'Zoom -': return { zoom: Math.max(60, b.zoom - 20) };
    case 'Zoom +': return { zoom: Math.min(180, b.zoom + 20) };
    case '100%': return { zoom: 100 };
    case 'Full': return { full: !b.full };
    case 'Top': return { low: false };
    case 'Bottom': return { low: true };
    default: return {};
  }
}
function inDocument(label: string, d: Document, pc: Pc): Partial<Document> {
  switch (label) {
    case 'Bold': return { bold: !d.bold };
    case 'Italic': return { italic: !d.italic };
    case 'Underline': return { under: !d.under };
    case 'Heading 1': return { look: 'h1' };
    case 'Heading 2': return { look: 'h2' };
    case 'Normal': return { look: 'text', bold: false, italic: false, under: false };
    case 'Bullets': return { list: !d.list };
    case 'Left': case 'Center': case 'Right': return { side: label.toLowerCase() as Document['side'] };
    case 'Indent': return { inset: (d.inset + 1) % 4 };
    case 'Smaller': return { size: Math.max(12, d.size - 2) };
    case 'Bigger': return { size: Math.min(30, d.size + 2) };
    case 'Paste look': return pc.copied ?? {};
    case 'Track': return { track: !d.track };
    case 'Link': return { link: !d.link };
    case 'Comment': case 'Find': case 'Replace': case 'Spelling': case 'Page break': return { panel: d.panel === label ? '' : label };
    default: return {};
  }
}
function inCode(label: string, c: Code): Partial<Code> {
  const panel = { panel: c.panel === label ? '' : label };
  switch (label) {
    case 'Debug': case 'Breakpt': return label === 'Debug' ? { state: 'waits', dot: true } : { dot: !c.dot };
    case 'Run': return { state: 'runs', panel: 'Terminal' };
    case 'Stop': return { state: 'off' };
    case 'Step over': case 'Step into': case 'Forward': return { line: (c.line + 1) % 5 };
    case 'Back': case 'Declared': return { line: label === 'Declared' ? 0 : round(c.line - 1, 5) };
    case 'Comment': return { off: !c.off };
    case 'Split': return { split: !c.split };
    case 'Format': return { tidy: !c.tidy };
    case 'Rename': return { name: c.name === 'keys' ? 'buttons' : 'keys' };
    case 'Save': return {};
    default: return panel;
  }
}

/** Does on the small PC what the key does on a real one. */
export function pressOnPc(key: Key, app: App) {
  usePc.setState((pc) => {
    const { label } = key;
    const sounds = { sound: pc.sound + 1 };
    if (key.opens) return { app: key.opens };
    if (label === 'Vol +' || label === 'Vol -') return { volume: Math.min(100, Math.max(0, pc.volume + (label === 'Vol +' ? 6 : -6))), muted: false, ...sounds };
    if (label === 'Mute') return { muted: !pc.muted, ...sounds };
    if (label === 'Play') return { plays: !pc.plays, ...sounds };
    if (label === 'Next' || label === 'Prev') return { song: round(pc.song + (label === 'Next' ? 1 : -1), 3), plays: true, ...sounds };
    if (label === 'Save') return { app, saved: true };
    if (app === 'browser') return { app, browser: { ...pc.browser, ...inBrowser(label, pc.browser) } };
    if (app === 'code') return { app, saved: false, code: { ...pc.code, ...inCode(label, pc.code) } };
    if (label === 'Undo') return pc.before.length ? { app, document: pc.before[pc.before.length - 1], before: pc.before.slice(0, -1) } : { app };
    if (label === 'Copy look') return { app, copied: pc.document };
    return { app, saved: false, before: [...pc.before, pc.document].slice(-12), document: { ...pc.document, ...inDocument(label, pc.document, pc) } };
  });
}
