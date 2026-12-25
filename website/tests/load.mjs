// How fast the first view is there on slow connections: node tests/load.mjs
import { open, serve } from './site.mjs';
const site = await serve();
const KINDS = [
  ['desktop, 10 Mbit/s', { width: 1440, height: 900 }, { down: 10, wait: 40, slower: 1 }],
  ['desktop, dark', { width: 1440, height: 900, dark: true }, { down: 10, wait: 40, slower: 1 }],
  ['phone, 4G, slow processor', { width: 390, height: 844, scale: 3, touch: true }, { down: 9, wait: 85, slower: 4 }],
  ['phone, slow 4G, slow processor', { width: 390, height: 844, scale: 3, touch: true }, { down: 1.6, wait: 150, slower: 4 }],
];
for (const [name, how, { down, wait, slower }] of KINDS) {
  const { browser, tab } = await open('about:blank', how);
  const line = await tab.context().newCDPSession(tab);
  await line.send('Network.enable');
  await line.send('Network.setCacheDisabled', { cacheDisabled: true });
  await line.send('Network.emulateNetworkConditions', { offline: false, latency: wait, downloadThroughput: (down * 1e6) / 8, uploadThroughput: 1e6 / 8 });
  await line.send('Emulation.setCPUThrottlingRate', { rate: slower });
  await tab.addInitScript(() => {
    window.seen = { lcp: 0, what: '', moved: 0 };
    new PerformanceObserver((list) => { for (const each of list.getEntries()) { window.seen.lcp = each.startTime; window.seen.what = each.element?.tagName + ' ' + (each.url?.split('/').pop() || each.element?.textContent?.slice(0, 24)); } }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => { for (const each of list.getEntries()) if (!each.hadRecentInput) window.seen.moved += each.value; }).observe({ type: 'layout-shift', buffered: true });
  });
  await tab.goto(site.address, { waitUntil: 'commit' });
  const ready = await tab.waitForSelector('html[data-awake=yes]', { state: 'attached', timeout: 60000 }).then(() => tab.evaluate(() => performance.now()), () => NaN);
  const { seen, first, bytes, script } = await tab.evaluate(() => { const all = performance.getEntriesByType('resource'); const sum = (list) => list.reduce((s, { encodedBodySize }) => s + encodedBodySize, 0); return { seen: window.seen, first: performance.getEntriesByName('first-contentful-paint')[0]?.startTime, bytes: sum(all), script: sum(all.filter(({ name }) => name.endsWith('.js'))) }; });
  console.log(`${name}: first text ${(first / 1000).toFixed(2)} s, largest part ${(seen.lcp / 1000).toFixed(2)} s (${seen.what}), moved by ${seen.moved.toFixed(3)}, 3D awake ${(ready / 1000).toFixed(1)} s, loaded ${(bytes / 1e6).toFixed(1)} MB, of it scripts ${(script / 1e3).toFixed(0)} KB`);
  await browser.close();
}
site.close();
