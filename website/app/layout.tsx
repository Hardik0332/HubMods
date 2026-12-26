import type { Metadata, Viewport } from 'next';
import { site } from '@/content/site';
import { BEFORE } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  ...(site.address ? { metadataBase: new URL(site.address), alternates: { canonical: '/' } } : {}),
  applicationName: site.name,
  title: site.title,
  description: site.description,
  openGraph: { title: site.title, description: site.description, siteName: site.name, type: 'website', locale: 'en', ...(site.address ? { url: '/' } : {}), images: [{ url: '/posters/share.jpg', width: 1200, height: 630, alt: site.share }] },
  twitter: { card: 'summary_large_image' },
  robots: site.address ? undefined : { index: false }, // not meant to be found before it is finished
};
export const viewport: Viewport = { themeColor: '#dcd9d4', colorScheme: 'light dark' };

/** For search engines: what this is. Only what is true today, so no ratings or reviews. */
const about = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: site.name,
  description: site.description,
  applicationCategory: 'UtilitiesApplication',
  operatingSystem: site.download.systems,
  softwareVersion: site.download.version,
  fileSize: site.download.size,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  ...(site.address ? { url: site.address } : {}),
  ...(site.download.url ? { downloadUrl: site.download.url } : {}),
};

/** Some browser extensions (Bitdefender, for example) write marks of their own into every element, before React
 *  looks at the page. The preview then reports an error that is none. This takes the marks away again. It is
 *  only in the preview: the finished site does not mind them. */
const TIDY = "(function(){var o=new MutationObserver(function(all){all.forEach(function(m){if(/^(bis_|__processed_)/.test(m.attributeName))m.target.removeAttribute(m.attributeName)})});o.observe(document.documentElement,{attributes:true,subtree:true});addEventListener('load',function(){setTimeout(function(){o.disconnect()},5000)})})()";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    // The script writes the theme into this element before React looks at it.
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BEFORE }} />
        {process.env.NODE_ENV === 'development' && <script dangerouslySetInnerHTML={{ __html: TIDY }} />}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(about).replace(/</g, '\\u003c') }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
