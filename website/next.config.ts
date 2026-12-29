import type { NextConfig } from 'next';
import { makeTry } from './try/make.mjs';

makeTry(); // the window of the app, to try on the page

const config: NextConfig = {
  output: 'export', // plain files, so that any host will do
  images: { unoptimized: true },
  reactStrictMode: true,
  // The page for the photographer exists only while PICTURES is set.
  pageExtensions: process.env.PICTURES ? ['dev.tsx', 'tsx'] : ['tsx'],
  distDir: process.env.PICTURES ? '.next-pictures' : undefined,
  turbopack: { root: import.meta.dirname },
};
export default config;
