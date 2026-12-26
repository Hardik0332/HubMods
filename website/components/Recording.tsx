'use client';
// The recording of the real deck. It plays by itself while it can be seen, and only for people who like
// things to move; everybody can stop it with its own buttons. It is not loaded before it is near.
import { useEffect, useRef } from 'react';
import { calm } from '@/lib/scroll';

export function Recording({ name, says }: { name: string; says: string }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const it = video.current!;
    if (calm()) return;
    let stopped = false; // by the visitor
    const seen = new IntersectionObserver(([{ isIntersecting }]) => {
      if (isIntersecting && !stopped) it.play().catch(() => {});
      else if (!isIntersecting) { stopped = it.paused && it.currentTime > 0; it.pause(); }
    }, { threshold: 0.4 });
    seen.observe(it);
    return () => seen.disconnect();
  }, []);
  return <video ref={video} src={`/app/${name}.mp4`} poster={`/app/${name}.webp`} aria-label={says} width={1280} height={750} muted loop playsInline controls preload="none" className="h-auto w-full rounded-2xl bg-coal ring-1 ring-ink/15" />;
}
