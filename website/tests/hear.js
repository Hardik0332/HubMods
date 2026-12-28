// Put into the page by tests/serve.mjs for a phone in the same home network, never into the published site. While the
// page moves, it counts the pictures and how long the processor and the graphics unit work for each, and tells the PC
// every four seconds. The button "Measure" scrolls by itself, once for each step of sharpness.
(() => {
  const tell = (what) => fetch('/hear', { method: 'POST', body: JSON.stringify(what), keepalive: true }).catch(() => {});
  let [times, last, was, script, card] = [[], 0, -1, 0, []];
  // The time of the graphics unit, if the browser tells it: from the first drawing of a picture to its last.
  let [gl, ext, open, waiting, programs, linking] = [null, null, null, [], 0, 0];
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
    const made = real.call(this, kind, ...more);
    if (kind === 'webgl2' && made && this.closest('#film') && made !== gl) {
      gl = made; ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const link = gl.linkProgram.bind(gl); gl.linkProgram = (each) => { programs++; const from = performance.now(); link(each); linking += performance.now() - from; };
    }
    return made;
  };
  const after = new MessageChannel();
  const end = () => { if (open) { gl.endQuery(ext.TIME_ELAPSED_EXT); waiting.push(open); open = null; } };
  after.port1.onmessage = end;
  const frame = window.requestAnimationFrame.bind(window);
  let of = 0;
  window.requestAnimationFrame = (call) => frame((now) => {
    if (now !== of) {
      of = now;
      while (waiting.length && gl.getQueryParameter(waiting[0], gl.QUERY_RESULT_AVAILABLE)) { const each = waiting.shift(); card.push(gl.getQueryParameter(each, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(each); }
      if (ext && !open && waiting.length < 3) { open = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, open); after.port2.postMessage(0); }
    }
    const from = performance.now();
    try { call(now); } finally { script += performance.now() - from; }
  });
  const name = (() => { try { const own = real.call(document.createElement('canvas'), 'webgl2'); const text = own.getParameter(own.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? own.RENDERER); own.getExtension('WEBGL_lose_context')?.loseContext(); return text; } catch { return 'none'; } })();
  const about = () => { const c = document.querySelector('#film canvas'); const box = c?.getBoundingClientRect(); return { step: document.documentElement.dataset.step, canvas: c ? `${c.width}x${c.height}` : 'none', shown: box ? `${(box.width * devicePixelRatio).toFixed(1)}x${(box.height * devicePixelRatio).toFixed(1)}` : '' }; };
  const sum = () => {
    const all = times.splice(0).sort((a, b) => a - b); const own = card.splice(0).sort((a, b) => a - b); const mine = script; script = 0;
    return { pictures: Math.round((1000 * all.length) / all.reduce((a, b) => a + b, 0)), middle: +all[all.length >> 1].toFixed(1), slowest: +all[Math.floor(all.length * 0.95)].toFixed(1), script: +(mine / all.length).toFixed(1), graphics: own.length ? +(own.reduce((a, b) => a + b, 0) / own.length).toFixed(1) : null };
  };
  tell({ card: name, screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, browser: navigator.userAgent.replace(/^Mozilla\/5.0 /, ''), theme: document.documentElement.dataset.theme });
  addEventListener('error', (event) => tell({ error: String(event.message).slice(0, 200) }));
  let awake = false;
  new MutationObserver(() => { if (document.documentElement.dataset.awake && !awake) { awake = true; tell({ awake: Math.round(performance.now()), programs, linking: Math.round(linking), timer: Boolean(ext), ...about() }); } }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-awake'] });
  const tick = (now) => {
    if (scrollY !== was && last) times.push(now - last);
    [last, was] = [now, scrollY];
    frame(tick);
  };
  frame(tick);
  let measuring = false;
  setInterval(() => { if (!measuring && times.length >= 20) tell({ ...sum(), at: Math.round((100 * scrollY) / document.getElementById('film').offsetHeight), programs, ...about() }); }, 4000);

  const button = Object.assign(document.createElement('button'), { textContent: 'Measure', type: 'button' });
  button.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:99;padding:6px 14px;border-radius:99px;border:0;background:#ffb454;color:#111;font:600 13px sans-serif';
  button.onclick = async () => {
    if (measuring) return;
    measuring = true;
    const long = document.getElementById('film').offsetHeight - innerHeight;
    const go = (seconds) => new Promise((done) => { times = []; script = 0; card = []; const from = performance.now(); const step = (now) => { const t = Math.min(1, (now - from) / 1000 / seconds); scrollTo(0, long * t); t < 1 ? frame(step) : done(sum()); }; frame(step); });
    dispatchEvent(new Event('hubmods-load-all'));
    for (let k = 0; k < 40 && document.documentElement.dataset.pictures !== 'all'; k++) await new Promise((done) => setTimeout(done, 500));
    for (const step of [4, 2, 1, 0, 4]) {
      button.textContent = `Measuring, step ${step}`;
      dispatchEvent(new CustomEvent('hubmods-step', { detail: step })); scrollTo(0, 0); await new Promise((done) => setTimeout(done, 900));
      const result = await go(9); tell({ measured: step, ...result, programs, ...about() });
    }
    button.textContent = 'Done, thank you'; measuring = false;
  };
  document.body.append(button);
})();
