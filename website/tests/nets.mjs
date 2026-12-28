// The safety nets for weak devices: node tests/nets.mjs. Without a graphics card the still pictures come at once; a
// lost 3D view comes back, several times; after a slow moment the sharpness comes back; a hopeless device gets the
// pictures, one that is busy for a moment does not.
import { chromium } from 'playwright-core';
import { open, place, serve, settled } from './site.mjs';
const site = await serve(); let faults = 0;
const check = (what, ok, more = '') => { if (!ok) faults++; console.log(`${ok ? 'ok   ' : 'FAULT'} ${what} ${more}`); };
const pictures = (tab) => tab.evaluate(() => !document.querySelector('#film canvas') && /Shown as pictures/.test(document.querySelector('#film p[role=status]')?.textContent ?? ''));
const canvas = (tab) => tab.evaluate(() => document.querySelector('#film canvas')?.width ?? 0);
/** Scrolls for some seconds. Each picture takes the page `busy` ms longer. */
const travel = (tab, seconds, busy = 0) => tab.evaluate(async ([seconds, busy]) => { const from = performance.now(); let way = 1; await new Promise((done) => { const step = (now) => { const until = performance.now() + busy; while (performance.now() < until); if (scrollY < 200) way = 1; if (scrollY > 2600) way = -1; scrollBy(0, 14 * way); now - from < seconds * 1000 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); }); }, [seconds, busy]);
const none = async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const tab = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage(); await tab.goto(site.address); await tab.waitForTimeout(2500);
  check('no graphics card: still pictures', await pictures(tab));
  const rate = await tab.evaluate(async () => { let n = 0; const end = performance.now() + 3000; await new Promise((done) => { const s = () => { n++; scrollBy(0, 40); performance.now() < end ? requestAnimationFrame(s) : done(); }; s(); }); return n / 3; });
  check('no graphics card: scrolls much better than the 2 pictures a second of the 3D', rate > 12, `${rate.toFixed(0)} pictures a second`); await tab.screenshot({ path: 'tests/shots/nets-pictures.png' }); await browser.close();
};
const lost = async () => {
  const { browser, tab } = await open(site.address, { width: 390, height: 844, scale: 3, touch: true }); await settled(tab);
  for (let k = 1; k <= 3; k++) {
    await tab.evaluate(() => document.querySelector('#film canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()); await tab.waitForTimeout(500);
    const between = await pictures(tab); await tab.waitForSelector('#film canvas', { state: 'attached', timeout: 15000 }).catch(() => {}); await tab.waitForTimeout(4000);
    check(`3D view lost, time ${k}: pictures meanwhile, then the 3D again`, between && (await canvas(tab)) > 0);
  }
  await browser.close();
};
const back = async () => {
  const step = (tab) => tab.evaluate(() => parseInt(document.documentElement.dataset.step, 10));
  const { browser, tab } = await open(site.address, { width: 390, height: 844, scale: 3, touch: true }); await settled(tab); const [first, full] = [await step(tab), await canvas(tab)];
  await travel(tab, 6, 48); check('a slow processor: fewer points do not help, so it stays sharp', (await step(tab)) <= first + 1, `step ${first} to ${await step(tab)}`);
  check('and still every point of the screen at rest', (await canvas(tab)) === full && full === 1170, `${full}`);
  for (let k = 0; k < 7 && (await step(tab)) > 0; k++) { await travel(tab, k ? 6 : 14); await tab.waitForTimeout(1200); }
  check('smooth again: as sharp as it can be', (await step(tab)) === 0, `step ${await step(tab)}`); await browser.close();
};
const hopeless = async () => {
  const { browser, tab } = await open(site.address, { width: 1366, height: 768 }); await settled(tab);
  await travel(tab, 3, 150); check('crawls for three seconds: keeps the 3D', !(await pictures(tab)));
  await tab.waitForTimeout(500); await travel(tab, 2); await travel(tab, 16, 150); check('crawls on and on: still pictures', await pictures(tab)); await browser.close();
};
await none(); await lost(); await back(); await hopeless(); // one after the other: they measure time
console.log(`${faults} faults`); site.close();
