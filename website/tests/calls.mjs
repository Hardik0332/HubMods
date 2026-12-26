// How many drawings each picture takes: node tests/calls.mjs [dark]. The limit is 150, except for
// Before / After, which draws the desk twice.
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const site = await serve();
const { browser, tab } = await open('about:blank', { dark: process.argv.includes('dark') });
await tab.addInitScript(() => { window.calls = 0; for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) { const old = WebGL2RenderingContext.prototype[name]; WebGL2RenderingContext.prototype[name] = function (...all) { window.calls++; return old.apply(this, all); }; } });
await tab.goto(site.address);
await settled(tab);
const row = [];
for (const [i, { id }] of chapters.entries()) {
  await place(tab, Math.min(0.9995, restOf(i) + 0.0002));
  await tab.waitForTimeout(700);
  // One point further is one new picture. While the fans turn, there are more of them: the largest counts.
  const calls = await tab.evaluate(() => new Promise((done) => { let [most, n] = [0, 0]; const tick = () => { most = Math.max(most, window.calls); window.calls = 0; if (++n > 14) return done(most); requestAnimationFrame(tick); }; window.calls = 0; scrollBy(0, -1); requestAnimationFrame(tick); }));
  row.push([id, calls]);
}
console.log(row.map((each) => each.join(' ')).join(', '));
const over = row.filter(([id, calls]) => calls > 150 && id !== 'compare');
console.log(over.length ? `FAULT: too many in ${over.map(([id]) => id).join(', ')}` : 'no faults');
await browser.close();
site.close();
