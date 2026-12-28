// Light mode is day, dark mode is evening with all lamps on. The first visit follows the visitor's
// system, and after that what they chose. Kept only in their own browser.
import { play } from './play';
import { hear } from './sound';
import gsap from 'gsap';
import { calm } from './scroll';
import { live, useStore } from './store';

export type Theme = 'light' | 'dark';
const SYSTEM = '(prefers-color-scheme: dark)';

/** Runs in the head, before anything is drawn, so that the page never flashes in the other colours. */
export const BEFORE = `(function(){var t;try{t=localStorage.getItem('theme')}catch(e){}if(t!=='light'&&t!=='dark')t=matchMedia('${SYSTEM}').matches?'dark':'light';document.documentElement.dataset.theme=t})()`;

function show(theme: Theme, slowly: boolean) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'dark' ? '#0b0a0a' : '#dcd9d4');
  useStore.setState({ theme });
  const dark = theme === 'dark' ? 1 : 0;
  gsap.killTweensOf(live, 'dark');
  if (!slowly || calm()) { live.dark = dark; live.draw(); return; }
  // Into the evening the sun goes first, then the lamps go on one after the other.
  gsap.to(live, { dark, duration: dark ? 2 : 1.3, ease: dark ? 'none' : 'power2.inOut', onUpdate: () => live.draw() });
}

export function startTheme() {
  show(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light', false);
  const system = matchMedia(SYSTEM);
  const follow = () => { let chosen: string | null = null; try { chosen = localStorage.getItem('theme'); } catch { /* not allowed to keep anything */ } if (!chosen) show(system.matches ? 'dark' : 'light', true); };
  system.addEventListener('change', follow);
  return () => system.removeEventListener('change', follow);
}
export function choose(theme: Theme) {
  play.lamps.clear(); // the lamps follow the light again
  hear(theme === 'dark' ? 'on' : 'off');
  try { localStorage.setItem('theme', theme); } catch { /* then only for this visit */ }
  show(theme, true);
}
