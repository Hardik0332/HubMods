// Walks through all chapters as a visitor with a small device, there and back, and checks that each picture is there
// although far ones are let go: node tests/memory.mjs [pc]. Prints the memory of the graphics card for each chapter.
import { chapters, open, place, restOf, serve } from './site.mjs';
const pc = process.argv.includes('pc');
const site = await serve();
const { browser, tab, errors } = await open('about:blank', pc ? { width: 1366, height: 768 } : { width: 390, height: 844, scale: 3, touch: true });
await tab.addInitScript((pc) => {
  if (pc) Object.defineProperty(Navigator.prototype, 'deviceMemory', { get: () => 4 });
  const P = WebGL2RenderingContext.prototype; const held = window.held = new Map(); let on = null; window.dead = 0; const gone = new WeakSet();
  const wrap = (name, f) => { const real = P[name]; P[name] = function (...all) { f.apply(this, all); return real.apply(this, all); }; };
  wrap('bindTexture', (_, what) => { on = what; });
  wrap('texStorage2D', (target, levels, __, w, h) => { held.set(on, (w * h * 4 * (levels > 1 ? 4 / 3 : 1) * (target === 0x8513 ? 6 : 1)) / 1048576); });
  wrap('deleteTexture', (what) => { held.delete(what); });
  // A picture that was let go and is used all the same: three would load it again, from nothing.
  for (const name of ['texSubImage2D', 'texImage2D']) wrap(name, (...all) => { const image = all.at(-1); if (image instanceof ImageBitmap && !image.width) window.dead++; });
}, pc);
await tab.goto(site.address);
await tab.waitForSelector('html[data-asks]', { state: 'attached' }); await tab.waitForSelector('html[data-awake=yes]', { state: 'attached' });
const way = [...chapters.keys(), ...[...chapters.keys()].reverse()];
const [sizes, faults] = [[], []];
for (const i of way) {
  await place(tab, restOf(i)); await tab.waitForLoadState('networkidle'); await tab.waitForTimeout(700);
  const { mb, dead } = await tab.evaluate(() => ({ mb: [...window.held.values()].reduce((a, b) => a + b, 0), dead: window.dead }));
  sizes.push(`${chapters[i].id} ${mb.toFixed(0)}`); if (dead) faults.push(`${chapters[i].id}: ${dead} empty pictures`);
}
console.log(`MB: ${sizes.join(', ')}`);
// A jump from one end to the other, and the picture there.
const shots = []; for (const to of [chapters.length - 1, 4]) { await place(tab, restOf(to)); await tab.waitForTimeout(2500); shots.push(await tab.screenshot({ path: `tests/shots/memory-${chapters[to].id}.png` })); }
console.log(faults.length ? `FAULT ${faults.join('; ')}` : 'no empty pictures', '| errors:', errors.filter((e) => !/Clock/.test(e)).join(' ; ') || 'none');
await browser.close(); site.close();
