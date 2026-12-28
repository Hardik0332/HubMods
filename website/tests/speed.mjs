// Scrolls through everything with the wheel and counts pictures: node tests/speed.mjs strong | weak | feeble | phone [dark] [fresh]
// feeble: like weak, with three times the points and a processor four times slower, as in a very cheap laptop.
// fresh: scrolls at once, while the rest is still loading.
import { chapters, open, serve, settled, spans } from './site.mjs';
const kind = process.argv[2] ?? 'strong';
const site = await serve();
const phone = kind === 'phone';
const feeble = kind === 'feeble';
const { browser, tab } = await open(site.address, { width: phone ? 390 : feeble ? 2560 : 1440, height: phone ? 844 : feeble ? 1440 : 900, scale: phone ? 3 : feeble ? 1 : 2, more: kind === 'strong' ? [] : ['--force_low_power_gpu'], touch: phone, dark: process.argv.includes('dark') });
const fresh = process.argv.includes('fresh');
if (fresh) await tab.waitForSelector('html[data-awake=yes]', { state: 'attached' }); else await settled(tab);
if (feeble) await (await tab.context().newCDPSession(tab)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
const card = await tab.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL).replace(/ANGLE \([^,]*, | \(0x.*/g, ''); });
await tab.evaluate(() => { window.drawn = 0; const real = WebGL2RenderingContext.prototype.drawElements; let own = false; WebGL2RenderingContext.prototype.drawElements = function (...all) { own = true; return real.apply(this, all); }; const count = () => { if (own) window.drawn++; own = false; requestAnimationFrame(count); }; requestAnimationFrame(count);
  window.times = []; let last = performance.now(); const tick = (now) => { window.times.push([now - last, scrollY]); last = now; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
const end = await tab.evaluate(() => document.getElementById('film').offsetHeight - innerHeight);
const began = Date.now();
if (phone) await tab.evaluate(async (to) => { const from = performance.now(); await new Promise((done) => { const step = (now) => { const t = Math.min(1, (now - from) / 12000); scrollTo(0, to * t); if (t < 1) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); }); }, end);
else { await tab.mouse.move(700, 450); while (Date.now() - began < 14000 && (await tab.evaluate(() => scrollY)) < end - 5) { await tab.mouse.wheel(0, 120); await tab.waitForTimeout(70); } }
const { times, ratio, drawn } = await tab.evaluate(() => ({ drawn: window.drawn, times: window.times, ratio: document.querySelector('canvas').width / innerWidth }));
const moving = times.slice(5).map(([ms]) => ms).sort((a, b) => a - b);
const at = (share) => moving[Math.floor(moving.length * share)].toFixed(1);
console.log(`${card} ${kind}${process.argv.includes('dark') ? ' dark' : ''}${fresh ? ' fresh' : ''}: ${(1000 * moving.length / moving.reduce((a, b) => a + b, 0)).toFixed(0)} pictures a second, middle ${at(0.5)} ms, 95 of 100 within ${at(0.95)} ms, longest ${at(0.999)} ms, sharpness at the end ${ratio.toFixed(2)}, ${times.length} pictures, the 3D anew in ${Math.round((100 * drawn) / times.length)} of 100`);
// Where the longest waits are.
const where = (y) => { const p = y / end; const i = Math.max(0, spans.findIndex(({ to }) => p < to)); return `${chapters[i].id} ${((p - spans[i].from) / spans[i].size).toFixed(2)}`; };
console.log('  longest:', times.slice(5).sort((a, b) => b[0] - a[0]).slice(0, 5).map(([ms, y]) => `${ms.toFixed(0)} ms at ${where(y)}`).join(', '));
await browser.close();
site.close();
