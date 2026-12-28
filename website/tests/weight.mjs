// What a weak device has to carry: memory of the graphics card, draw calls and work of the processor for each
// picture. node tests/weight.mjs [phone] [slow = processor so many times slower, default 4]
import { chapters, open, place, restOf, serve, settled, spans } from './site.mjs';
const phone = process.argv.includes('phone');
const slow = Number(process.argv.find((each) => /^\d+$/.test(each)) ?? 4);
const site = await serve();
const { browser, tab } = await open('about:blank', phone ? { width: 390, height: 844, scale: 3, touch: true } : { width: 1366, height: 768, more: ['--force_low_power_gpu'] });
await tab.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype;
  const T = window.held = { textures: new Map(), buffers: new Map(), calls: 0, corners: 0 };
  let texture = null, slot = 0; const slots = new Map(); let render = null; const array = new Map();
  const wrap = (name, before) => { const real = P[name]; P[name] = function (...all) { before.apply(this, all); return real.apply(this, all); }; };
  const bytes = (gl, format) => ({ [gl.RGBA16F]: 8, [gl.RGBA32F]: 16, [gl.R8]: 1, [gl.RG8]: 2, [gl.R16F]: 2, [gl.RG16F]: 4, [gl.R11F_G11F_B10F]: 4, [gl.DEPTH_COMPONENT16]: 2 })[format] ?? 4;
  const cube = (t) => t >= 0x8515 && t <= 0x851a;
  wrap('activeTexture', (unit) => { slot = unit; });
  wrap('bindTexture', (target, what) => { slots.set(slot + target / 1e6, what); texture = what; });
  wrap('deleteTexture', (what) => T.textures.delete(what));
  wrap('texStorage2D', function (target, levels, format, w, h) { T.textures.set(texture, { w, h, mb: (w * h * bytes(this, format) * (levels > 1 ? 4 / 3 : 1) * (target === this.TEXTURE_CUBE_MAP ? 6 : 1)) / 1048576 }); });
  wrap('texImage2D', function (target, level, format, w, h) { if (level || typeof h !== 'number' || !texture) return; if (cube(target) && target !== 0x8515) return; T.textures.set(texture, { w, h, mb: (w * h * bytes(this, format) * (cube(target) ? 6 : 1)) / 1048576 }); });
  wrap('generateMipmap', () => { const row = T.textures.get(texture); if (row && !row.mips) { row.mips = true; } });
  wrap('bindRenderbuffer', (_, what) => { render = what; });
  wrap('deleteRenderbuffer', (what) => T.textures.delete(what));
  wrap('renderbufferStorageMultisample', function (_, samples, format, w, h) { T.textures.set(render, { w, h, mb: (w * h * bytes(this, format) * Math.max(1, samples)) / 1048576, samples }); });
  wrap('renderbufferStorage', function (_, format, w, h) { T.textures.set(render, { w, h, mb: (w * h * bytes(this, format)) / 1048576 }); });
  wrap('bindBuffer', (target, what) => { array.set(target, what); });
  wrap('bufferData', (target, data) => { T.buffers.set(array.get(target), (typeof data === 'number' ? data : data?.byteLength ?? 0) / 1048576); });
  wrap('drawElements', (_, count) => { T.calls++; T.corners += count; });
  wrap('drawArrays', (_, __, count) => { T.calls++; T.corners += count; });
  wrap('drawElementsInstanced', (_, count, __, ___, many) => { T.calls++; T.corners += count * many; });
});
await tab.goto(site.address);
const cdp = await tab.context().newCDPSession(tab);
const weigh = (label) => tab.evaluate((label) => {
  const all = [...window.held.textures.values()]; const sum = (list) => list.reduce((a, b) => a + b.mb, 0);
  const buffers = [...window.held.buffers.values()].reduce((a, b) => a + b, 0);
  return `${label}: textures and targets ${sum(all).toFixed(0)} MB, models ${buffers.toFixed(0)} MB. Largest: ${all.sort((a, b) => b.mb - a.mb).slice(0, 12).map((e) => `${e.w}x${e.h}${e.samples ? ` x${e.samples}` : ''} ${e.mb.toFixed(0)}`).join(', ')}`;
}, label);
await tab.waitForSelector('html[data-awake=yes]', { state: 'attached' });
console.log(await weigh('at the start'));
await settled(tab);
console.log(await weigh('everything loaded'));
for (const id of ['arrival', 'display', 'compare', 'anywhere']) {
  const i = chapters.findIndex((each) => each.id === id); if (i < 0) continue;
  await place(tab, restOf(i)); await tab.waitForTimeout(400);
  const row = await tab.evaluate(async () => { const T = window.held; let best = null; for (let k = 0; k < 8; k++) { T.calls = T.corners = 0; scrollTo(0, scrollY + (k % 2 ? -1 : 1)); await new Promise((d) => requestAnimationFrame(() => requestAnimationFrame(d))); if (T.calls && (!best || T.calls < best[0])) best = [T.calls, T.corners]; } return best; });
  console.log(`${id}: ${row?.[0]} draw calls, ${(row?.[1] / 3000).toFixed(0)} thousand triangles in one picture`);
}
// The work of a slow processor while scrolling.
await place(tab, 0); await tab.waitForTimeout(500);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Performance.enable');
const metric = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((e) => [e.name, e.value]));
const before = await metric(); await cdp.send('Profiler.start');
const frames = await tab.evaluate(async () => { const end = document.getElementById('film').offsetHeight - innerHeight; const from = performance.now(); const times = []; let last = from; await new Promise((done) => { const step = (now) => { times.push(now - last); last = now; const t = Math.min(1, (now - from) / 12000); scrollTo(0, end * t); if (t < 1) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); }); return times.slice(2); });
const { profile } = await cdp.send('Profiler.stop'); const after = await metric();
const sorted = [...frames].sort((a, b) => a - b);
console.log(`processor ${slow} times slower: ${(1000 * frames.length / frames.reduce((a, b) => a + b, 0)).toFixed(0)} pictures a second, middle ${sorted[sorted.length >> 1].toFixed(1)} ms, 95 of 100 within ${sorted[Math.floor(sorted.length * .95)].toFixed(1)} ms; for each picture: script ${(1000 * (after.ScriptDuration - before.ScriptDuration) / frames.length).toFixed(1)} ms, layout ${(1000 * (after.LayoutDuration - before.LayoutDuration) / frames.length).toFixed(1)} ms, styles ${(1000 * (after.RecalcStyleDuration - before.RecalcStyleDuration) / frames.length).toFixed(1)} ms`);
// Including everything that each function calls: the way from the start of the picture down.
const parent = new Map(); profile.nodes.forEach((n) => n.children?.forEach((c) => parent.set(c, n.id)));
const all = new Map(); const frameOf = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
profile.samples.forEach((id, k) => { const seen = new Set(); for (let at = id; at; at = parent.get(at)) { const f = frameOf.get(at); const key = `${f.functionName || '(nameless)'} ${f.url.split('/').pop()}:${f.lineNumber}:${f.columnNumber}`; if (!seen.has(key)) { seen.add(key); all.set(key, (all.get(key) ?? 0) + profile.timeDeltas[k] / 1000); } } });
console.log('  with what they call:\n' + [...all].sort((a, b) => b[1] - a[1]).slice(0, 26).map(([key, ms]) => `  ${(ms / frames.length).toFixed(2)} ms ${key}`).join('\n') + '\n  by themselves:');
const own = new Map(); const names = new Map(profile.nodes.map((n) => [n.id, n.callFrame]));
profile.samples.forEach((id, k) => { const f = names.get(id); const key = `${f.functionName || '(nameless)'} ${f.url.split('/').pop()}:${f.lineNumber}:${f.columnNumber}`; own.set(key, (own.get(key) ?? 0) + profile.timeDeltas[k] / 1000); });
console.log([...own].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([key, ms]) => `  ${(ms / frames.length).toFixed(2)} ms ${key}`).join('\n'));
await browser.close(); site.close();
