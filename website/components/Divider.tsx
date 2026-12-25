'use client';
// The line between Before and After. It follows the scroll, and can be moved by mouse, finger or keys.
import { useRef } from 'react';
import { chapters } from '@/experience/chapters';
import { middleOf, shapeOf } from '@/experience/journey';
import { live, useStore } from '@/lib/store';

const INDEX = chapters.findIndex(({ id }) => id === 'compare');

export function Divider({ line }: { line: React.RefObject<HTMLDivElement | null> }) {
  const here = useStore((state) => state.chapter === INDEX && state.reading);
  const warm = useStore((state) => state.warm);
  const held = useRef<{ x: number; moved: number } | null>(null);
  const move = (to: number) => {
    const middle = middleOf(shapeOf(innerWidth, innerHeight));
    live.moved = Math.min(0.94 - middle, Math.max(0.06 - middle, to));
    live.draw();
  };
  return (
    <div ref={line} aria-hidden={!here} className={`absolute inset-y-0 left-0 z-10 w-0 will-change-transform ${warm ? 'opacity-1' : ''}`} style={{ transform: warm ? 'translateX(50vw)' : 'translateX(-200px)' }}>
      <div className="absolute inset-y-0 -left-px w-0.5 bg-linear-to-b from-transparent from-12% via-white via-36% to-white" />
      <p className="absolute top-(--y) right-9 -mt-2.5 text-small font-semibold text-coal"><span className="rounded-round bg-white/85 px-3 py-1.5">Before</span></p>
      <p className="absolute top-(--y) left-9 -mt-2.5 text-small font-semibold text-coal"><span className="rounded-round bg-white/85 px-3 py-1.5">After</span></p>
      <div
        role="slider"
        tabIndex={here ? 0 : -1}
        aria-label="Line between before and after"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={50}
        aria-valuetext="Left of the line is before, right of it is after"
        onKeyDown={(event) => {
          const by = { ArrowLeft: -0.04, ArrowRight: 0.04 }[event.key];
          if (by) { event.preventDefault(); move(live.moved + by); }
        }}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); held.current = { x: event.clientX, moved: live.moved }; }}
        onPointerMove={(event) => { if (held.current) move(held.current.moved + (event.clientX - held.current.x) / innerWidth); }}
        onPointerUp={() => { held.current = null; }}
        onPointerCancel={() => { held.current = null; }}
        className="pointer-events-auto absolute top-(--y) -left-6 -mt-6 grid size-12 cursor-ew-resize touch-pan-y place-content-center rounded-round bg-white text-coal shadow-[0_4px_20px_rgb(0_0_0/0.3)] select-none"
      >
        <svg aria-hidden width="22" height="12" viewBox="0 0 22 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 1 1 6l5 5M16 1l5 5-5 5" /></svg>
      </div>
    </div>
  );
}
