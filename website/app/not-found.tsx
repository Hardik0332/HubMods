import type { Metadata } from 'next';
import { lost, site } from '@/content/site';

export const metadata: Metadata = { title: `${lost.title} ${site.name}` };

export default function NotFound() {
  return (
    <main className="grid min-h-svh place-content-center justify-items-center gap-4 bg-paper px-(--side) text-center text-ink">
      <p className="text-label font-semibold">{site.name}</p>
      <h1 className="title">{lost.title}</h1>
      <p className="text-body text-quiet">{lost.text}</p>
      {/* A plain link: the page it leads to is a whole film. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="button-quiet mt-4">{lost.back}</a>
    </main>
  );
}
