'use client';
// What stands under each device on the sideboard: what it is, how large, and whether it was tried.
import { Check } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { row } from '@/content/site';
import { ROW } from '@/experience/row';
import { live } from '@/lib/store';
import { changeDevice } from './Hands';

export function Words() {
  const all = useRef<HTMLUListElement>(null);
  useEffect(() => {
    let shown = false;
    // In low windows the text of the chapter stands on the left: there is no room for these.
    const low = matchMedia('(min-aspect-ratio: 8/5) and (max-height: 840px), (min-aspect-ratio: 4/5) and (max-height: 520px)');
    live.words = (seen, where) => {
      const any = seen.some((each) => each > 0);
      if (!any && !shown) return;
      shown = any;
      [...all.current!.children].forEach((each, i) => {
        const { style } = each as HTMLElement;
        const [x, y] = seen[i] > 0 ? where(i) : [0, 0];
        const clear = seen[i] * (low.matches ? Math.min(1, Math.max(0, (x / innerWidth - 0.42) / 0.06)) : 1);
        style.opacity = String(clear);
        style.visibility = clear > 0 ? 'visible' : 'hidden';
        if (clear > 0) style.transform = `translate(calc(${x.toFixed(1)}px - 50%), ${y.toFixed(1)}px)`;
      });
    };
    return () => { live.words = null; };
  }, []);
  return (
    <ul ref={all} id="words" aria-label={row.title} className="pointer-events-none absolute inset-0">
      {ROW.map(({ id }) => {
        const { name, size, sure } = row.devices[id as keyof typeof row.devices];
        return (
          <li key={id} className="absolute top-0 left-0 w-[104px] text-center md:w-max low:w-[96px]" style={{ opacity: 0, visibility: 'hidden' }}>
            <button type="button" onClick={() => changeDevice(id)} className="pointer-events-auto inline-block rounded-2xl bg-bar px-2.5 py-1.5 transition-transform duration-150 hover:-translate-y-0.5 active:scale-95 md:px-4 md:py-2 low:px-2 low:py-1">
              <span className="block text-fine leading-tight font-semibold text-ink md:text-small low:text-fine">{name}</span>
              <span className="mt-0.5 flex flex-wrap items-center justify-center gap-x-1.5 text-fine leading-tight text-ink/80">{size}<span className="hidden md:inline low:hidden" aria-hidden>·</span><span className="inline-flex items-center gap-1">{sure && <Check aria-hidden size={13} strokeWidth={2.6} className="text-ink" />}{sure ? row.sure : row.likely}</span></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
