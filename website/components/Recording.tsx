'use client';
// The recording of the real deck: a moving picture without any buttons, over and over again. It plays while
// it can be seen, stands still for people who like less motion, and is not loaded before it is near.
import { useEffect, useRef } from 'react';
import { calm } from '@/lib/scroll';

export function Recording({ name, says }: { name: string; says: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const it = video.current!;
    if (calm()) return;
    const seen = new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting) it.play().catch(() => {}); else it.pause(); }, { threshold: 0.2 });
    seen.observe(it);
    return () => seen.disconnect();
  }, []);
  // Some browsers lay buttons of their own over a video when the mouse is on it: it does not see the mouse.
  return <video ref={video} src={`/app/${name}.mp4`} poster={`/app/${name}.webp`} aria-label={says} width={1280} height={750} muted loop playsInline disablePictureInPicture disableRemotePlayback preload="none" className="pointer-events-none h-auto w-full rounded-2xl bg-coal ring-1 ring-ink/15" />;
}
