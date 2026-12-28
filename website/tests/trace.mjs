// What the browser's main thread does for each picture while scrolling, on an imitated slow phone:
// node tests/trace.mjs [slower, default 5]. Times are as measured on that slow processor.
import { open, place, serve } from './site.mjs';
const slower = Number(process.argv[2] ?? 5);
const site = await serve();
const flags = process.argv.slice(3);
const { browser, tab } = await open(site.address, { width: 412, height: 860, scale: 2.625, touch: true, more: flags });
await tab.waitForSelector('html[data-awake=yes]', { state: 'attached' });
const run = (seconds) => tab.evaluate(async (seconds) => { const long = document.getElementById('film').offsetHeight - innerHeight; const start = performance.now(); let n = 0; await new Promise((done) => { const step = (now) => { n++; const t = Math.min(1, (now - start) / seconds / 1000); scrollTo(0, long * t); t < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); }); return n; }, seconds);
await run(6); await place(tab, 0); await tab.waitForTimeout(500);
await (await tab.context().newCDPSession(tab)).send('Emulation.setCPUThrottlingRate', { rate: slower });
await browser.startTracing(tab, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'cc', 'gpu', 'viz'] });
const n = await run(9);
const { traceEvents: all } = JSON.parse(await browser.stopTracing());
const names = new Map(all.filter((e) => e.name === 'thread_name').map((e) => [`${e.pid} ${e.tid}`, e.args.name]));
const threads = new Map();
for (const e of all) if (e.ph === 'X' && e.dur) { const key = `${e.pid} ${e.tid}`; if (!threads.has(key)) threads.set(key, []); threads.get(key).push(e); }
console.log(`${(n / 9).toFixed(0)} pictures a second`);
for (const [key, events] of threads) {
  events.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  const own = new Map(); const stack = []; let busy = 0;
  for (const e of events) { while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop(); const up = stack.at(-1); if (up) own.set(up.name, own.get(up.name) - e.dur); else busy += e.dur; own.set(e.name, (own.get(e.name) ?? 0) + e.dur); stack.push(e); }
  if (busy / 1000 / n < 1) continue;
  console.log(`${names.get(key)}: ${(busy / 1000 / n).toFixed(1)} ms for each picture = ${[...own].sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, us]) => `${name} ${(us / 1000 / n).toFixed(1)}`).join(', ')}`);
}
await browser.close(); site.close();
