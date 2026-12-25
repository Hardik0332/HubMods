// What the visitor's device is, as far as its browser tells. Nothing of it is stored or sent.
import { useEffect, useState } from 'react';
import type { devices } from '@/content/site';

export type Device = 'windows11' | 'windows10' | 'windows' | 'old' | 'other' | 'phone';
type Hints = { platform: string; mobile: boolean; getHighEntropyValues: (names: string[]) => Promise<{ platformVersion?: string }> };

async function thisDevice(): Promise<Device & keyof typeof devices> {
  const { userAgent, maxTouchPoints } = navigator;
  const hints = (navigator as { userAgentData?: Hints }).userAgentData;
  // An iPad says it is a Mac, but no Mac can be touched.
  if (hints?.mobile || /Android|iPhone|iPad|Mobile/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'phone';
  if (hints ? hints.platform !== 'Windows' : !/Windows NT/.test(userAgent)) return 'other';
  if (!hints) return /Windows NT (10|11)/.test(userAgent) ? 'windows' : 'old';
  // Browsers count Windows in their own way: 13 and more is Windows 11, 10 is Windows 10 version 2004.
  const version = parseInt((await hints.getHighEntropyValues(['platformVersion']).catch(() => ({}) as { platformVersion?: string })).platformVersion ?? '', 10);
  return Number.isNaN(version) ? 'windows' : version >= 13 ? 'windows11' : version >= 10 ? 'windows10' : 'old';
}

let asked: ReturnType<typeof thisDevice> | null = null;
/** null until it is known. */
export function useDevice() {
  const [device, setDevice] = useState<Device | null>(null);
  useEffect(() => { (asked ??= thisDevice()).then(setDevice); }, []);
  return device;
}
