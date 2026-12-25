'use client';
// The film as pictures: where a browser has no 3D, and for visitors who scroll on before it is
// loaded. They are photographs of the 3D (tests/stills.mjs), so the line of Before / After can be
// moved here too, and the page that can be touched lies exactly on the hub.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { chapters } from '@/experience/chapters';
import { aim, hubCorners, middleOf, newPose, sceneAt, shapeOf, slidAt, stillAt, viewAt, wayFor } from '@/experience/journey';
import { ROW, WORDS } from '@/experience/row';
import { layOn } from '@/lib/corners';
import { live, useStore } from '@/lib/store';

/** Width and height of the pictures. Phones on their side use the wide ones. */
const SIZE = { wide: [1600, 1000], tall: [430, 932] } as const;
const nameOf = (key: string) => (key === 'download' ? 'arrival' : key); // the same view

function Picture({ name, className = '' }: { name: string; className?: string }) {
  return (['', '-evening'] as const).map((when) => (
    <picture key={when} className={when ? 'only-dark' : 'only-light'}>
      <source media="(max-aspect-ratio: 4/5)" srcSet={`/stills/${name}-tall${when}.webp`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/stills/${name}-wide${when}.webp`} alt="" loading="lazy" className={`absolute inset-0 size-full object-cover ${className}`} />
    </picture>
  ));
}

export function Stills({ line }: { line: React.RefObject<HTMLDivElement | null> }) {
  const failed = useStore((state) => state.failed);
  const [keys, setKeys] = useState<string[]>([]); // the last two: the new one fades in over the old one
  const all = useRef<HTMLDivElement>(null);
  const tools = useMemo(() => ({ camera: new THREE.PerspectiveCamera(), pose: newPose(), corners: hubCorners(), point: new THREE.Vector3() }), []);

  useEffect(() => {
    const show = () => {
      const { key, index, progress } = stillAt(live.progress);
      setKeys((now) => (now.at(-1) === key ? now : [...now.slice(-1), key]));
      if (!failed) return; // the 3D is still coming, and does the rest
      const [width, height] = [innerWidth, line.current?.parentElement?.clientHeight ?? innerHeight];
      const shape = shapeOf(width, height);
      const { id } = chapters[index];

      // Before / After: the old picture lies over the new one, as far as the line.
      const story = sceneAt(live.progress, live.moved, middleOf(shape === 'tall' ? 'tall' : 'wide'));
      const at = id === 'compare' ? (story.before?.line ?? 0) : 0;
      all.current?.style.setProperty('--old', `${at * 100}%`);
      const shown = at > 0 && at < 1;

      // Where a point of the desk is on this screen: through the camera the picture was taken with,
      // and then as the picture is cut to fill the window.
      const [wide, high] = SIZE[shape === 'tall' ? 'tall' : 'wide'];
      wayFor(wide / high)(viewAt(progress), tools.pose, slidAt(progress));
      tools.camera.aspect = wide / high;
      aim(tools.camera, tools.pose);
      const size = Math.max(width / wide, height / high);
      const place = (point: THREE.Vector3): [number, number] => { const { x, y } = tools.point.copy(point).project(tools.camera); return [width / 2 + (x / 2) * wide * size, height / 2 - (y / 2) * high * size]; };

      if (line.current) {
        line.current.style.transform = `translateX(${shown ? at * width : -200}px)`;
        if (shown) line.current.style.setProperty('--y', `${place(new THREE.Vector3(0, 0.141, -0.035))[1]}px`);
      }
      live.words?.(id === 'anywhere' ? sceneAt(progress).row.map(({ words }) => words) : ROW.map(() => 0), (i) => place(new THREE.Vector3(ROW[i].x, WORDS.y, WORDS.z)));
      const page = sceneAt(progress).page;
      if (page && live.page) live.page.style.transform = layOn(1024, 600, tools.corners.map(place));
      if (useStore.getState().page !== page) useStore.setState({ page });
    };
    show();
    if (failed) live.draw = show; else return useStore.subscribe(show);
    addEventListener('resize', show);
    return () => { removeEventListener('resize', show); live.draw = () => {}; };
  }, [failed, line, tools]);

  return (
    <div ref={all} className="absolute inset-0">
      {keys.map((key, i) => (
        <div key={key} className={i ? 'still' : ''}>
          <Picture name={key.startsWith('compare') ? 'compare-after' : nameOf(key)} />
          {key.startsWith('compare') && failed && <div className="absolute inset-0" style={{ clipPath: 'inset(0 calc(100% - var(--old, 0%)) 0 0)' }}><Picture name="compare-before" /></div>}
        </div>
      ))}
    </div>
  );
}
