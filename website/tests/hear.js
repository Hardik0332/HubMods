// Put into the page by tests/serve.mjs for a phone in the same home network, never into the published site. While the
// page moves, it counts the pictures, and tells the PC every four seconds.
(() => {
  let [times, last, was, chapter] = [[], 0, -1, ''];
  const card = (() => { try { const gl = document.createElement('canvas').getContext('webgl2'); const name = gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER); gl.getExtension('WEBGL_lose_context')?.loseContext(); return name; } catch { return 'none'; } })();
  const tell = (what) => fetch('/hear', { method: 'POST', body: JSON.stringify(what), keepalive: true }).catch(() => {});
  const about = () => { const c = document.querySelector('#film canvas'); const box = c?.getBoundingClientRect(); return { canvas: c ? `${c.width}x${c.height}` : 'none', shown: box ? `${(box.width * devicePixelRatio).toFixed(1)}x${(box.height * devicePixelRatio).toFixed(1)}` : '', step: document.documentElement.dataset.step }; };
  tell({ card, screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`, cores: navigator.hardwareConcurrency, memory: navigator.deviceMemory, browser: navigator.userAgent.replace(/^Mozilla\/5.0 /, ''), theme: document.documentElement.dataset.theme });
  addEventListener('error', (event) => tell({ error: String(event.message).slice(0, 200) }));
  new MutationObserver(() => { if (document.documentElement.dataset.awake) tell({ awake: Math.round(performance.now()), ...about() }); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-awake'] });
  const tick = (now) => {
    if (scrollY !== was && last) times.push(now - last);
    [last, was] = [now, scrollY];
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setInterval(() => {
    if (times.length < 20) return;
    const all = times.splice(0).sort((a, b) => a - b);
    chapter = document.querySelector('nav a[aria-current]')?.textContent ?? '';
    tell({ pictures: Math.round((1000 * all.length) / all.reduce((a, b) => a + b, 0)), middle: +all[all.length >> 1].toFixed(1), slowest: +all[Math.floor(all.length * 0.95)].toFixed(1), at: Math.round((100 * scrollY) / document.getElementById('film').offsetHeight), chapter, ...about() });
  }, 4000);
})();
