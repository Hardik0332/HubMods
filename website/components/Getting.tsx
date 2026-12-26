'use client';
// The large button at the end, and what it means for the device the visitor uses.
import { useEffect, useState } from 'react';
import { devices, site } from '@/content/site';
import { useDevice } from '@/lib/device';
import { DownloadButton } from './DownloadButton';

/** On a phone, the file is of no use, but the address of this page is. */
function SendButton() {
  const [state, setState] = useState<'send' | 'copy' | 'copied' | 'failed'>('copy');
  useEffect(() => { if ('share' in navigator) setState('send'); }, []);
  const act = async () => {
    const address = `${location.origin}${location.pathname}#download`;
    if (state === 'send') { await navigator.share({ title: site.title, url: address }).catch(() => {}); return; }
    await navigator.clipboard.writeText(address).then(() => { setState('copied'); setTimeout(() => setState('copy'), 2400); }, () => setState('failed'));
  };
  return <button type="button" onClick={act} className="button-quiet"><span aria-live="polite">{devices[state]}</span></button>;
}

export function Getting() {
  const device = useDevice();
  const phone = device === 'phone';
  const { price, version, size, systems, url } = site.download;
  return (
    <div className="mt-4 flex flex-col items-center gap-2.5 md:mt-5 flat:items-start low:mt-3 low:gap-1.5">
      <div className="flex flex-wrap items-center justify-center gap-3 flat:justify-start low:gap-2">
        {!(phone && url) && <DownloadButton />}
        {phone && <SendButton />}
      </div>
      <p className="min-h-5 text-small text-ink">{device && devices[device]}</p>
      <p className="text-fine text-ink low:hidden">{price}, under these <a href="/terms" className="link">terms of use</a>. Version {version}, {size}. {systems}.</p>
      <p className="flex gap-5 text-fine text-ink"><a href="#notes" className="link">What is new</a><a href="#details" className="link">What you need</a>{url && <a href="#questions" className="link phone:hidden">Why Windows warns you</a>}</p>
    </div>
  );
}
