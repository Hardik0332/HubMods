// How long the graphics card takes for each step of a picture: node tests/passes.mjs [weak] [sharpness] [phone] [chapter ...]
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const words = process.argv.slice(2);
const other = words.find((each) => each.startsWith('http')); // another address, to compare
const [weak, phone] = ['weak', 'phone'].map((each) => words.includes(each));
const scale = Number(words.find((each) => /^[\d.]+$/.test(each)) ?? 1);
const ids = words.filter((each) => chapters.some(({ id }) => id === each));
const step = words.find((each) => /^step-?\d+$/.test(each)); // a certain step of sharpness: step0 is the best, step-1 the lowest
const still = words.includes('still'); // `mean`: for phones that glide, where each picture does another part of the work // while only the fans and the air move
const site = await serve();
const { browser, tab } = await open('about:blank', { dark: words.includes('dark'), ...(phone ? { width: 412, height: 860, touch: true } : {}), scale, more: weak ? ['--force_low_power_gpu'] : [] });
await tab.addInitScript(() => {
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const gl = real.call(this, kind, ...rest);
    if (kind !== 'webgl2' || !gl || gl.timed) return gl;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    gl.timed = true;
    if (!ext) return gl;
    const [bind, view, elements, arrays] = ['bindFramebuffer', 'viewport', 'drawElements', 'drawArrays'].map((name) => gl[name].bind(gl));
    let [open_, size, target] = [null, '', null];
    let nth = new Map(); // the steps of the same size, in their order
    const waiting = [];
    window.steps = new Map();
    const end = () => { if (open_) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(open_); open_ = null; } };
    const begin = () => { if (!open_ && window.timing) { if (!target && window.counted !== window.frame) { window.counted = window.frame; window.pictures++; } const query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); open_ = { query, name: (() => { const name = `${target ? '' : 'canvas '}${size}`; const n = (nth.get(name) ?? 0) + 1; nth.set(name, n); return `${name}#${n}`; })(), frame: window.frame }; } };
    gl.bindFramebuffer = (where, buffer) => { if (buffer !== target) end(); target = buffer; bind(where, buffer); };
    gl.viewport = (x, y, w, h) => { if (size !== `${w}x${h}`) end(); size = `${w}x${h}`; view(x, y, w, h); };
    // `draws`: each thing on the canvas by itself, with the number of its corners
    gl.drawElements = (...all) => { if (window.single) { end(); size = `${size.split(" ")[0]} ${all[1]} corners`; } begin(); elements(...all); if (window.single) end(); };
    gl.drawArrays = (...all) => { begin(); arrays(...all); };
    // What happens between the drawings: putting the smoothed edges together, emptying, and the smaller copies.
    for (const name of ['blitFramebuffer', 'clear', 'generateMipmap']) {
      const real = gl[name].bind(gl);
      gl[name] = (...all) => { end(); const was = size; size = `${name}${name === 'blitFramebuffer' ? ` ${all[2]}x${all[3]}` : ''}`; begin(); real(...all); end(); size = was; };
    }
    const tick = () => {
      end(); nth = new Map(); window.frame = (window.frame ?? 0) + 1;
      while (waiting.length && gl.getQueryParameter(waiting[0].query, gl.QUERY_RESULT_AVAILABLE)) {
        const { query, name, frame } = waiting.shift();
        const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
        gl.deleteQuery(query);
        const row = window.steps.get(name) ?? new Map(); row.set(frame, (row.get(frame) ?? 0) + ms); window.steps.set(name, row);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return gl;
  };
});
if (words.includes('draws')) await tab.addInitScript(() => { window.single = true; });
await tab.goto(other ?? site.address);
await settled(tab);
if (step) { await tab.evaluate((detail) => dispatchEvent(new CustomEvent('hubmods-step', { detail })), Number(step.slice(4))); await tab.waitForTimeout(400); }
for (const id of ids.length ? ids : ['arrival', 'setup', 'compare', 'deck', 'anywhere']) {
  await place(tab, restOf(chapters.findIndex((each) => each.id === id)));
  await tab.waitForTimeout(500);
  const rows = await tab.evaluate(async ([still, mean]) => {
    window.steps = new Map(); window.timing = true; window.pictures = 0;
    const from = scrollY;
    for (let i = 0; i < 24; i++) { if (!still) scrollTo(0, from + (i % 2)); await new Promise((done) => setTimeout(done, mean ? 40 : 90)); }
    window.timing = false; await new Promise((done) => setTimeout(done, 500));
    return [...window.steps].map(([name, frames]) => { const all = [...frames.values()].sort((a, b) => a - b); return [name, still || mean ? all.reduce((a, b) => a + b, 0) / Math.max(1, window.pictures) : all[all.length >> 1], all.length]; });
  }, [still, words.includes('mean')]);
  const seen = rows.filter(([, , count]) => count > 5).sort((a, b) => b[1] - a[1]);
  console.log(`${id}: ${seen.reduce((sum, [, ms]) => sum + ms, 0).toFixed(1)} ms = ${seen.map(([name, ms]) => `${name} ${ms.toFixed(1)}`).join(', ')}`);
}
await browser.close(); site.close();
