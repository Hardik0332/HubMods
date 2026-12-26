// Photographs the page below the film: node tests/lower.mjs <width> [dark]
import { open, serve } from './site.mjs';
const [width, dark] = [Number(process.argv[2] ?? 1440), process.argv.includes('dark')];
const site = await serve();
const { browser, tab } = await open(site.address, { width, height: 900, dark, reducedMotion: 'reduce', touch: width < 600 });
await tab.addStyleTag({ content: '#film { display: none !important; } [loading=lazy] { content-visibility: visible; }' });
await tab.evaluate(async () => { for (const e of document.images) e.loading = 'eager'; for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((done) => setTimeout(done, 60)); } scrollTo(0, 0); });
await tab.waitForTimeout(500);
await tab.screenshot({ path: `tests/shots/lower-${width}${dark ? '-dark' : ''}.png`, fullPage: true });
await browser.close(); site.close();
