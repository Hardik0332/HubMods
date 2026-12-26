// Photographs an open "Learn more": node tests/sheet.mjs <width> <height> [dark]
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const [width, height] = process.argv.slice(2).map(Number); const dark = process.argv.includes('dark');
const site = await serve();
const { browser, tab } = await open(site.address, { width, height, dark, touch: width < 600 });
await settled(tab);
await place(tab, restOf(chapters.findIndex(({ id }) => id === 'deck'))); await tab.waitForTimeout(700);
await tab.getByRole('button', { name: 'Learn more about Deck' }).click(); await tab.waitForTimeout(700);
await tab.screenshot({ path: `tests/shots/sheet-${width}${dark ? '-dark' : ''}.png` });
await browser.close(); site.close();
