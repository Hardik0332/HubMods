// An imitated cheap phone: the weak graphics unit, which also has to work for something else in every picture (`load`,
// in ms), and a processor so many times slower. node tests/cheap.mjs [load, default 12] [slower, default 5]
// Prints how smoothly it scrolls with a finger's speed, the step it ends on, and the points at rest.
import { chapters, open, restOf, place, serve, spans } from './site.mjs';
const [load, slower] = [Number(process.argv[2] ?? 12), Number(process.argv[3] ?? 5)];
const site = await serve();
const { browser, tab } = await open('about:blank', { width: 412, height: 860, scale: 2.625, touch: true, more: ['--force_low_power_gpu'] });
await tab.addInitScript((load) => {
  // Draws heavy triangles on a small hidden canvas until it takes the card about `load` ms.
  addEventListener('DOMContentLoaded', () => {
    if (!load) return;
    const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 512 }); const gl = canvas.getContext('webgl2'); const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    const part = (kind, text) => { const s = gl.createShader(kind); gl.shaderSource(s, text); gl.compileShader(s); return s; }; const program = gl.createProgram();
    gl.attachShader(program, part(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*4.-1.;gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(program, part(gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;uniform float n;out vec4 o;void main(){float a=gl_FragCoord.x;for(float i=0.;i<n;i++)a=sin(a*1.3+i);o=vec4(a);}'));
    gl.linkProgram(program); gl.useProgram(program); const n = gl.getUniformLocation(program, 'n'); let many = 60; let waiting = null; window.burn = 0;
    const tick = () => {
      if (window.scrolls) { const mine = !waiting && gl.createQuery(); if (mine) gl.beginQuery(ext.TIME_ELAPSED_EXT, mine); gl.uniform1f(n, many); gl.drawArrays(gl.TRIANGLES, 0, 3); if (mine) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting = mine; } gl.flush(); }
      if (waiting && gl.getQueryParameter(waiting, gl.QUERY_RESULT_AVAILABLE)) { const ms = gl.getQueryParameter(waiting, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(waiting); waiting = null; window.burn = ms; many = Math.min(4000, Math.max(5, many * Math.min(1.5, Math.max(0.6, load / Math.max(ms, 0.1))))); }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}, load);
await tab.goto(site.address); await tab.waitForSelector('html[data-awake=yes]', { state: 'attached' });
await (await tab.context().newCDPSession(tab)).send('Emulation.setCPUThrottlingRate', { rate: slower });
const go = (from, to, seconds) => tab.evaluate(async ([from, to, seconds]) => { const long = document.getElementById('film').offsetHeight - innerHeight; const start = performance.now(); let last = start; const times = []; window.scrolls = true; await new Promise((done) => { const step = (now) => { times.push([now - last, scrollY / long]); last = now; const t = Math.min(1, (now - start) / seconds / 1000); scrollTo(0, long * (from + (to - from) * t)); t < 1 ? requestAnimationFrame(step) : done(); }; requestAnimationFrame(step); }); window.scrolls = false; return times.slice(2); }, [from, to, seconds]);
const say = (name, times) => { const all = times.map(([ms]) => ms).sort((a, b) => a - b); console.log(`${name}: ${(1000 * all.length / all.reduce((a, b) => a + b, 0)).toFixed(0)} pictures a second, middle ${all[all.length >> 1].toFixed(0)} ms, 95 of 100 within ${all[Math.floor(all.length * 0.95)].toFixed(0)} ms, longest ${all.at(-1).toFixed(0)} ms`); };
const state = () => tab.evaluate(() => `step ${document.documentElement.dataset.step}, canvas ${document.querySelector('#film canvas')?.width}, other work ${(window.burn ?? 0).toFixed(0)} ms`);
say('first way down', await go(0, 1, 16)); console.log('  ', await state());
const back = await go(1, 0, 16); say('way back', back); console.log('  ', await state());
const slowest = chapters.map(({ id }, i) => { const mine = back.filter(([, p]) => p >= spans[i].from && p < spans[i].to).map(([ms]) => ms); return `${id} ${(1000 * mine.length / Math.max(1, mine.reduce((a, b) => a + b, 0))).toFixed(0)}`; });
console.log('   by chapter:', slowest.join(', '));
await browser.close(); site.close();
