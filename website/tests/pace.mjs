// Runs the site with the timing that a real phone reported (tests/hear.js), to see which step of sharpness it takes:
// node tests/pace.mjs. Milliseconds for each picture on each step.
import { open, serve, settled } from './site.mjs';
const site = await serve(); let faults = 0;
const PHONES = [
  ['Mali-G68, limited by the graphics', 'ANGLE (ARM, Mali-G68, OpenGL ES 3.2)', [59, 29.4, 24.4, 22.7, 20.8], (step) => step >= 3],
  ['limited by the processor', 'ANGLE (ARM, Mali-G57, OpenGL ES 3.2)', [40, 26, 25.6, 25.4, 25.2], (step) => step <= 2],
  ['fast', 'ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', [11, 9, 9, 9, 9], (step) => step === 0],
];
await Promise.all(PHONES.map(async ([name, card, ms, good]) => {
  const { browser, tab } = await open('about:blank', { width: 384, height: 796, scale: 2.8125, touch: true });
  await tab.addInitScript(([card, ms]) => {
    const real = WebGL2RenderingContext.prototype.getParameter;
    WebGL2RenderingContext.prototype.getParameter = function (what) { return what === 0x9246 ? card : real.call(this, what); };
    // Every picture comes only when the time of its step is over. What is left over counts for the next one.
    const frame = window.requestAnimationFrame.bind(window);
    let [next, calls, id] = [0, [], 0];
    const tick = (now) => {
      if (now >= next) { next = Math.max(next, now - 12) + ms[parseInt(document.documentElement?.dataset.step ?? 1, 10)]; const all = calls; calls = []; all.forEach(([, call]) => call(now)); }
      frame(tick);
    };
    frame(tick);
    window.requestAnimationFrame = (call) => { calls.push([++id, call]); return id; };
    window.cancelAnimationFrame = (which) => { calls = calls.filter(([each]) => each !== which); };
  }, [card, ms]);
  await tab.goto(site.address); await settled(tab);
  const step = () => tab.evaluate(() => parseInt(document.documentElement.dataset.step, 10));
  const way = [await step()];
  for (let round = 0; round < 5; round++) {
    await tab.evaluate(async () => { const until = performance.now() + 7000; let by = 14; await new Promise((done) => { const go = () => { if (scrollY > 6000) by = -14; if (scrollY < 200) by = 14; scrollBy(0, by); performance.now() < until ? requestAnimationFrame(go) : done(); }; requestAnimationFrame(go); }); });
    await tab.waitForTimeout(900); const now = await step(); if (way.at(-1) !== now) way.push(now);
  }
  const ok = good(way.at(-1)); if (!ok) faults++;
  console.log(`${ok ? 'ok   ' : 'FAULT'} ${name}: steps ${way.join(' > ')}`);
  await browser.close();
}));
console.log(`${faults} faults`); site.close();
