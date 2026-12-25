// Plays the film by itself, from where the visitor is to the hub that can be touched, at one even pace.
// It only scrolls, so everything looks the same as by hand. Any wheel, finger or key stops it at once.
import gsap from 'gsap';
import { chapters, pace } from '@/experience/chapters';
import { restOf, smooth, total } from '@/experience/journey';
import { calm, jump } from './scroll';
import { live, useStore } from './store';

const LAST = chapters.findIndex(({ id }) => id === 'try');
const INPUT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

let end = () => {};
export const stopTour = () => end();

export function playTour() {
  if (calm()) return;
  end();
  const to = restOf(LAST);
  let at = live.progress;
  let moves = 0;
  const tick = (_: number, passed: number) => {
    const seconds = Math.min(passed / 1000, 0.1);
    moves += seconds;
    // Begins softly, and arrives softly.
    const soft = Math.min(smooth(moves / 1.6) + 0.02, Math.sqrt(Math.max(0, to - at) * total / pace) + 0.03, 1);
    at += (pace * soft * seconds) / total;
    if (at >= to) { at = to; jump(at); end(); return; }
    jump(at);
  };
  const stop = (event: Event) => { if (!(event as KeyboardEvent).repeat) end(); };
  end = () => {
    end = () => {};
    gsap.ticker.remove(tick);
    for (const name of INPUT) removeEventListener(name, stop, true);
    useStore.setState({ touring: false });
  };
  for (const name of INPUT) addEventListener(name, stop, { capture: true, passive: true });
  gsap.ticker.add(tick);
  useStore.setState({ touring: true });
}
