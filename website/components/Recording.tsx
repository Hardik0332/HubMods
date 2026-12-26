'use client';
// The recording of the real deck: a moving picture without any buttons, over and over again. It plays while
// it can be seen, stands still for people who like less motion, and neither it nor its first picture is
// loaded before it is near.
import { useEffect, useRef, useState } from 'react';
import { calm } from '@/lib/scroll';

export function Recording({ name, says }: { name: string; says: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const it = video.current!;
    const comes = new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting) { setNear(true); comes.disconnect(); } }, { rootMargin: '1200px 0px' });
    comes.observe(it);
    if (calm()) return () => comes.disconnect();
    const seen = new IntersectionObserver(([{ isIntersecting }]) => { if (isIntersecting) it.play().catch(() => {}); else it.pause(); }, { threshold: 0.2 });
    seen.observe(it);
    return () => { comes.disconnect(); seen.disconnect(); };
  }, []);
  // Some browsers lay buttons of their own over a video when the mouse is on it: it does not see the mouse.
  return <video ref={video} src={`/app/${name}.mp4`} poster={near ? `/app/${name}.webp` : undefined} aria-label={says} width={1280} height={750} muted loop playsInline disablePictureInPicture disableRemotePlayback preload="none" className="pointer-events-none h-auto w-full rounded-2xl bg-coal ring-1 ring-ink/15" />;
}
