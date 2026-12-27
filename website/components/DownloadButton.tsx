'use client';
import { site, texts } from '@/content/site';
import { chapters } from '@/experience/chapters';
import { goTo } from '@/lib/scroll';
import { TourButton } from './TourButton';

const look = 'inline-flex items-center justify-center rounded-round font-normal whitespace-nowrap transition-colors duration-100';
const sizes = { small: 'h-7 px-3 text-fine', large: 'h-11 px-[22px] text-body low:h-9 low:px-4 low:text-small' };
const action = 'bg-ink text-paper hover:bg-ink/85 active:bg-ink/75';

/** Without an address it says so, and cannot be pressed. */
export function DownloadButton({ size = 'large', className = '' }: { size?: keyof typeof sizes; className?: string }) {
  const { url, label, waiting } = site.download;
  if (!url) return <button type="button" disabled className={`${look} ${sizes[size]} cursor-default bg-ink text-paper ${className}`}>{waiting}</button>;
  return <a href={url} download className={`${look} ${sizes[size]} ${action} ${className}`}>{size === 'small' ? 'Download' : label}</a>;
}

/** The first buttons of the page. On a PC: the download, and beside it the way to the display that can be used
 *  right on the page. On phones, where a file for Windows is of no use, and as long as there is nothing to
 *  download, that way is the main button. */
export function FirstButtons() {
  const { url } = site.download;
  const way = (style: string) => <a href="#try" onClick={(event) => { event.preventDefault(); goTo(chapters.findIndex(({ id }) => id === 'try')); }} className={style}>{texts.try.label}</a>;
  return (
    <>
      {url && <DownloadButton className="phone:hidden" />}
      {way(`${look} ${sizes.large} ${action} ${url ? 'pc:hidden' : ''}`)}
      {/* These two stay together where there is no room for all three in one row. */}
      <div className="flex items-center gap-3 low:gap-2">
        {url && way('button-quiet phone:hidden low:h-9 low:px-3.5')}
        <TourButton className="low:h-9 low:px-3.5" />
      </div>
    </>
  );
}
