'use client';
import { useEffect } from 'react';
import { theme as texts } from '@/content/site';
import { useStore } from '@/lib/store';
import { choose, startTheme } from '@/lib/theme';

/** Switches between day and evening. The picture says what a press leads to. */
export function ThemeButton() {
  const theme = useStore((state) => state.theme);
  useEffect(startTheme, []);
  const dark = theme === 'dark';
  return (
    <button type="button" role="switch" aria-checked={dark} aria-label={texts.name} title={dark ? texts.toLight : texts.toDark} onClick={() => choose(dark ? 'light' : 'dark')} className="-mx-3 grid size-11 flex-none place-content-center rounded-round transition-colors duration-100 hover:bg-ink/8 active:bg-ink/15">
      <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        {/* a sun, and a bulb for the evening */}
        <g className="only-dark"><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.500v2M4.200 4.200l1.400 1.400M18.400 18.400l1.400 1.400M2.500 12h2M19.500 12h2M4.200 19.800l1.400-1.400M18.400 5.600l1.400-1.400" /></g>
        <path className="only-light" d="M9.500 18h5M10.200 21h3.600M8.600 14.800a6 6 0 1 1 6.800 0c-.6.4-.9 1-.9 1.700V18h-5v-1.500c0-.7-.3-1.300-.9-1.700Z" />
      </svg>
    </button>
  );
}
