// Photographs the header over the page below the film: node tests/header.mjs <width> [dark] [menu]
import { open, serve, settled } from './site.mjs';
const width = Number(process.argv[2] ?? 1440); const [dark, menu] = ['dark', 'menu'].map((each) => process.argv.includes(each));
const site = await serve();
const { browser, tab } = await open(site.address, { width, height: 844, dark, touch: width < 600 });
await settled(tab);
if (menu) await tab.getByRole('button', { name: 'Menu' }).click();
else await tab.evaluate(() => { const at = document.getElementById('app').getBoundingClientRect().top + scrollY; scrollTo(0, at + 260); });
await tab.waitForTimeout(700);
await tab.screenshot({ path: `tests/shots/header-${width}${dark ? '-dark' : ''}${menu ? '-menu' : ''}.png` });
await browser.close(); site.close();
