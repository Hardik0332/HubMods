'use client';
import { tour } from '@/content/site';
import { playTour } from '@/lib/tour';
import { useStore } from '@/lib/store';

/** Plays the three tabs without scrolling. Not there without 3D, and not for people who want less motion. */
export function TourButton({ className = '' }: { className?: string }) {
  const failed = useStore((state) => state.failed);
  const touring = useStore((state) => state.touring);
  if (failed) return null;
  return (
    <button type="button" disabled={touring} onClick={playTour} className={`button-quiet motion-reduce:hidden! ${className}`}>
      <svg aria-hidden width="10" height="12" viewBox="0 0 10 12" fill="currentColor"><path d="M0 1.2v9.6c0 .8.9 1.3 1.6.8l7.6-4.8a1 1 0 0 0 0-1.6L1.6.4C.9-.1 0 .4 0 1.2Z" /></svg>
      {tour.play}
    </button>
  );
}
