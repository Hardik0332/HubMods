'use client';
import { site, texts } from '@/content/site';
import { chapters } from '@/experience/chapters';
import { useDevice } from '@/lib/device';
import { goTo } from '@/lib/scroll';

const look = 'inline-flex items-center justify-center rounded-round font-normal whitespace-nowrap transition-colors duration-100';
const sizes = { small: 'h-7 px-3 text-fine', large: 'h-11 px-[22px] text-body low:h-9 low:px-4 low:text-small' };
const action = 'bg-action text-white hover:bg-action-over active:bg-action-down';

/** Without an address it says so, and cannot be pressed. On a phone, where a file for Windows is of
 *  no use, it leads to the end of the film, where the address can be sent to the PC. */
export function DownloadButton({ size = 'large' }: { size?: keyof typeof sizes }) {
  const { url, label, waiting } = site.download;
  const phone = useDevice() === 'phone';
  if (!url) return <button type="button" disabled className={`${look} ${sizes[size]} cursor-default bg-ink text-paper`}>{waiting}</button>;
  if (phone) return <a href="#download" onClick={(event) => { event.preventDefault(); goTo(chapters.length - 1); }} className={`${look} ${sizes[size]} ${action}`}>Download</a>;
  return <a href={url} className={`${look} ${sizes[size]} ${action}`}>{size === 'small' ? 'Download' : label}</a>;
}

/** The first button of the page. As long as there is nothing to download, it leads to the display
 *  that can be used on the page: a button that cannot be pressed is no start. */
export function FirstButton() {
  if (site.download.url) return <DownloadButton />;
  return <a href="#try" onClick={(event) => { event.preventDefault(); goTo(chapters.findIndex(({ id }) => id === 'try')); }} className={`${look} ${sizes.large} bg-ink text-paper hover:bg-ink/85 active:bg-ink/75`}>{texts.try.label}</a>;
}
