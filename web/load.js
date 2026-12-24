// How much this page asks of its screen, for the window of HubMods. A page cannot see the memory
// or the storage of the whole device, only its own part of them. Whether the device keeps up is
// seen from outside: does it still draw 60 pictures a second, and are its timers in time?
'use strict';

(() => {
  if (viewOnly) return;
  const EVERY = 15000;
  const BEAT = 50; // milliseconds between timers
  let since = performance.now();

  // Looks for one second.
  function pace() {
    return new Promise((resolve) => {
      const start = performance.now();
      let [frames, late, timers] = [0, 0, 0];
      let due = start + BEAT;
      const frame = () => { frames += 1; if (performance.now() - start < 1000) requestAnimationFrame(frame); };
      const timer = () => {
        const now = performance.now();
        late += Math.max(0, now - due);
        timers += 1;
        if (now - start < 1000) {
          due = now + BEAT;
          setTimeout(timer, BEAT);
        } else {
          // Nothing is drawn while something else covers the page.
          resolve({ frames: document.hidden ? null : Math.round(frames * 1000 / (now - start)), late: Math.round(late / timers) });
        }
      };
      requestAnimationFrame(frame);
      setTimeout(timer, BEAT);
    });
  }

  // Unpacked pictures take four bytes for each of their pixels.
  function pictures() {
    const size = (element) => (element.naturalWidth || element.videoWidth || element.width || 0)
      * (element.naturalHeight || element.videoHeight || element.height || 0) * 4;
    const pages = [document, panel_.page()?.document].filter(Boolean);
    return pages.flatMap((page) => [...page.querySelectorAll('img, canvas, video')]).reduce((sum, element) => sum + size(element), 0);
  }

  // The panel keeps its settings here, too.
  function stored() {
    try {
      return Object.entries(localStorage).reduce((sum, [name, value]) => sum + name.length + value.length, 0);
    } catch { return 0; /* this browser keeps nothing */ }
  }

  // Bytes that the panel got by itself.
  function fetched() {
    const times = panel_.page()?.performance;
    const bytes = times ? times.getEntriesByType('resource').reduce((sum, each) => sum + each.transferSize, 0) : 0;
    times?.clearResourceTimings();
    return bytes;
  }

  async function report() {
    if (panel_.loads()) return; // that is over soon, and says nothing about later
    const { frames, late } = await pace();
    const now = performance.now();
    const took = now - since;
    since = now;
    send({
      t: 'load', frames, late, stored: stored(), pictures: pictures(),
      heap: performance.memory ? performance.memory.usedJSHeapSize : null,
      speed: Math.round((received + fetched()) * 1000 / took), // bytes a second
      up: Math.round(now / 1000),
    });
    received = 0;
  }

  setTimeout(report, 4000); // after it has loaded
  setInterval(report, EVERY);
})();
