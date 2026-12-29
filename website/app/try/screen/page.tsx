// The display in the window of the app that can be tried on the page. It is not meant to be opened alone.
import type { Metadata } from 'next';
import { Screen } from '@/interface/Screen';

export const metadata: Metadata = { title: 'The display', robots: { index: false }, alternates: {} };

export default function Page() {
  return <main className="h-[600px] w-[1024px] overflow-hidden bg-black"><Screen /></main>;
}
