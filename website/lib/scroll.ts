// Real scrolling, made a little softer by Lenis. One timeline turns it into one number.
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { chapters } from '@/experience/chapters';
import { chapterAt, restOf, stillAt } from '@/experience/journey';
import { live, useStore } from './store';

gsap.registerPlugin(ScrollTrigger);
let lenis: Lenis | null = null;
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function follow() {
  const { index, at } = chapterAt(live.progress);
  const { text = [1 / 3 - 0.1, 2 / 3 + 0.1], beats = [0], monitor = [] } = chapters[index];
  const beat = Math.max(0, beats.findLastIndex((from) => at >= from));
  const reading = at >= text[0] && at <= text[1];
  const now = useStore.getState();
  // Where the picture stands still, it already shows how a beat ends.
  const seen = calm() || now.failed ? chapterAt(stillAt(live.progress).progress).at : at;
  const front = monitor.filter(([from]) => seen >= from).length;
  if (now.chapter !== index || now.beat !== beat || now.front !== front || now.reading !== reading) useStore.setState({ chapter: index, beat, front, reading });
  if (index === live.goal) live.goal = -1;
  // It is 80 points long, so a hundred steps are enough. Each change costs a slow phone a part of a millisecond.
  const long = `scaleX(${live.progress.toFixed(2)})`;
  if (live.bar && live.bar.dataset.long !== long) live.bar.style.transform = live.bar.dataset.long = long;
  live.draw();
}

export function startScroll(film: HTMLElement) {
  const tick = (time: number) => lenis?.raf(time * 1000);
  if (!calm()) {
    lenis = new Lenis({ autoRaf: false, lerp: 0.12 });
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
  }
  ScrollTrigger.config({ ignoreMobileResize: true });
  const timeline = gsap.timeline({ scrollTrigger: { trigger: film, start: 'top top', end: 'bottom bottom', scrub: true } });
  timeline.fromTo(live, { progress: 0 }, { progress: 1, ease: 'none', duration: 1, onUpdate: follow });
  follow();
  // An address such as /#deck leads to where that chapter can be read, not to its first line.
  const arrive = () => { const index = chapters.findIndex(({ id }) => `#${id}` === location.hash); if (index >= 0) requestAnimationFrame(() => jump(restOf(index))); };
  arrive();
  addEventListener('hashchange', arrive);
  return () => {
    removeEventListener('hashchange', arrive);
    timeline.scrollTrigger?.kill();
    timeline.kill();
    gsap.ticker.remove(tick);
    lenis?.destroy();
    lenis = null;
  };
}

/** Where in the page the film is this far. */
function placeOf(progress: number) {
  const film = document.getElementById('film')!;
  return film.offsetTop + progress * (film.offsetHeight - innerHeight);
}
/** Is there at once. */
export function jump(progress: number) {
  if (lenis) lenis.scrollTo(placeOf(progress), { immediate: true, force: true });
  else scrollTo({ top: placeOf(progress), behavior: 'instant' });
}
/** Holds the page where it is while something lies over it. */
export function hold(on: boolean) { if (on) lenis?.stop(); else lenis?.start(); }

const soft = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
/** Goes to where a chapter can be read. */
export function goTo(index: number, then?: () => void) {
  const to = placeOf(restOf(index));
  live.goal = index;
  live.draw();
  const screens = Math.abs(to - scrollY) / innerHeight;
  if (lenis) lenis.scrollTo(to, { duration: Math.min(3.2, 1 + screens * 0.16), easing: soft, onComplete: then });
  else { scrollTo({ top: to }); then?.(); }
}

/** Past the whole film, straight to the page below it. Only the last screen is seen moving, so that it is
 *  clear where one has come to. */
export function skipFilm() {
  const film = document.getElementById('film')!;
  const page = document.getElementById('app')!;
  const end = film.offsetTop + film.offsetHeight - innerHeight;
  const to = page.getBoundingClientRect().top + scrollY - 96;
  if (lenis) {
    if (scrollY < end) lenis.scrollTo(end, { immediate: true, force: true });
    lenis.scrollTo(to, { duration: 1.1, easing: soft });
  } else scrollTo({ top: to, behavior: 'instant' });
  page.focus({ preventScroll: true }); // the next Tab goes on from there
}
