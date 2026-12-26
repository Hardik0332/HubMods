// The terms of use. Their only text is ../docs/TERMS.md, which this page reads when the site is built.
import fs from 'node:fs';
import path from 'node:path';
import type { Metadata } from 'next';
import { Logo } from '@/components/Logo';
import { site } from '@/content/site';

export const metadata: Metadata = {
  title: `Terms of use. ${site.name}`,
  description: 'What you may do with HubMods, what happens with your data, and whom to ask.',
  ...(site.address ? { alternates: { canonical: '/terms' } } : {}),
};

/** **Bold**, `names`, web addresses and e-mail addresses. */
const words = (text: string) => text.split(/(\*\*[^*]+\*\*|`[^`]+`|https:\/\/[\w./-]*\w|[\w.]+@[\w.]*\w)/).map((part, i) => {
  if (i % 2 === 0) return part;
  if (part.startsWith('**')) return <strong key={i} className="font-semibold text-ink">{part.slice(2, -2)}</strong>;
  if (part.startsWith('`')) return <code key={i} className="font-[inherit] text-ink">{part.slice(1, -1)}</code>;
  return <a key={i} href={part.includes('@') ? `mailto:${part}` : part} className="link text-ink wrap-anywhere">{part}</a>;
});

export default function Terms() {
  const blocks = fs.readFileSync(path.join(process.cwd(), '../docs/TERMS.md'), 'utf8').trim().split(/\r?\n\s*\n/);
  return (
    <main className="min-h-svh bg-paper px-(--side) py-10 text-ink md:py-14">
      <div className="mx-auto max-w-[680px]">
        {/* A plain link: the page it leads to is a whole film. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="inline-flex min-h-11 items-center gap-2.5 text-body font-semibold"><Logo />{site.name}</a>
        {blocks.map((block, i) => {
          if (block.startsWith('# ')) return <h1 key={i} className="title mt-10 mb-6 md:mt-16">Terms of use</h1>;
          if (block.startsWith('## ')) return <h2 key={i} className="mt-12 mb-3 text-intro font-semibold">{block.slice(3)}</h2>;
          if (block.startsWith('- ')) return <ul key={i} className="my-3 grid list-disc gap-2 pl-5 text-body text-quiet">{block.split(/\r?\n/).map((row) => <li key={row}>{words(row.slice(2))}</li>)}</ul>;
          return <p key={i} className="my-3 text-body text-quiet">{words(block)}</p>;
        })}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="button-quiet mt-12">Back to {site.name}</a>
      </div>
    </main>
  );
}
