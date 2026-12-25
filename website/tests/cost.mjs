// How long one picture takes in each chapter, without waiting for the screen:
// node tests/cost.mjs [weak] [sharpness] [chapter:at ...]
import { chapters, open, place, restOf, serve, settled, spans } from './site.mjs';
const words = process.argv.slice(2);
const weak = words.includes('weak');
const scale = Number(words.find((each) => /^[\d.]+$/.test(each)) ?? 1.5);
const extra = words.filter((each) => each.includes(':')).map((each) => { const [id, at] = each.split(':'); const { from, size } = spans[chapters.findIndex((c) => c.id === id)]; return [each, from + size * Number(at)]; });
const site = await serve();
const { browser, tab } = await open(site.address, { scale, more: ['--disable-gpu-vsync', '--disable-frame-rate-limit', ...(weak ? ['--force_low_power_gpu'] : [])] });
await settled(tab);
const all = extra.length ? extra : chapters.map(({ id }, i) => [id, restOf(i)]);
const row = [];
for (const [name, at] of all) {
  await place(tab, at);
  const [ms, ratio] = await tab.evaluate(() => new Promise((done) => {
    const [times, began, from] = [[], performance.now(), scrollY];
    const gl = document.querySelector('canvas').getContext('webgl2');
    const point = new Uint8Array(4);
    let last = began;
    let count = 0;
    // Reading one point waits until the card has drawn everything.
    const tick = () => { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point); const now = performance.now(); if (now - began > 600) times.push(now - last); last = now; count++; scrollTo(0, from - (count % 2)); if (now - began < 1700) requestAnimationFrame(tick); else { times.sort((a, b) => a - b); done([times[times.length >> 1], document.querySelector('canvas').width / innerWidth]); } };
    requestAnimationFrame(tick);
  }));
  row.push(`${name} ${ms.toFixed(1)}${ratio < scale ? ` (at ${ratio})` : ''}`);
}
console.log(`${weak ? 'weak' : 'strong'} card, sharpness ${scale}, ms for a picture: ${row.join(', ')}`);
await browser.close();
site.close();
