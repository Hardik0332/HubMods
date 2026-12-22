// Shows a Windows screen instead of the deck, and sends touches back.
'use strict';

const screen_ = (() => {
  const canvas = document.getElementById('screen');
  const back = document.getElementById('switch');
  const pen = canvas.getContext('2d', { alpha: false });
  let mode = 'deck';
  let described = false;
  let queue = Promise.resolve();
  let counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };

  function room() {
    const sharp = window.devicePixelRatio || 1;
    send({ t: 'room', w: Math.round(innerWidth * sharp), h: Math.round(innerHeight * sharp) });
  }

  function setMode(message) {
    mode = message.mode;
    document.body.classList.toggle('display', mode === 'display');
    back.hidden = viewOnly || !message.button;
    back.textContent = mode === 'display' ? 'Deck' : 'Display';
    counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };
    if (mode !== 'display') return;
    room();
    if (!viewOnly && !described) describe();
    described = true;
  }

  function setSize({ w, h }) {
    canvas.width = w;
    canvas.height = h;
    pen.imageSmoothingEnabled = false; // moves go by whole pixels
    // The largest size with the same shape that fits.
    canvas.style.setProperty('--shape', w / h);
  }

  // A picture has boxes that only move, and several new parts. The browser unpacks the parts at
  // the same time, then all is drawn at once. Pictures are drawn in order, and the PC waits for
  // each "drawn".
  function draw(data) {
    const began = performance.now();
    const head = new DataView(data);
    const [moving, coming] = [head.getUint8(1), head.getUint8(2)];
    const number = (at) => head.getUint16(at, true);
    const moves = [];
    const parts = [];
    let place = 3;
    for (let left = moving; left > 0; left -= 1, place += 12) moves.push([0, 2, 4, 6, 8, 10].map((at) => number(place + at)));
    let start = place + coming * 12;
    for (let left = coming; left > 0; left -= 1, place += 12) {
      const [x, y] = [number(place), number(place + 2)];
      const length = head.getUint32(place + 8, true);
      const jpeg = new Blob([new Uint8Array(data, start, length)], { type: 'image/jpeg' });
      parts.push(createImageBitmap(jpeg).then((picture) => ({ picture, x, y }), () => null));
      start += length;
    }
    queue = queue.then(() => Promise.all(parts)).then((all) => {
      for (const [x, y, width, height, toX, toY] of moves) pen.drawImage(canvas, x, y, width, height, toX, toY, width, height);
      for (const part of all) {
        if (!part) continue;
        pen.drawImage(part.picture, part.x, part.y);
        if (part.picture.close) part.picture.close();
      }
      count(performance.now() - began, data.byteLength);
    }).catch(() => {}).then(() => send({ t: 'drawn' }));
  }

  // What this device could do, for later improvements.
  function describe() {
    const video = window.MediaSource && MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01F"');
    window.note(`can do: ${navigator.hardwareConcurrency} cores, ${innerWidth}x${innerHeight}@${devicePixelRatio}, `
      + `video ${Boolean(video)}, decoder ${'VideoDecoder' in window}, peer ${'RTCPeerConnection' in window}, ${navigator.userAgent}`);
  }

  // Tells the log how fast this device is.
  function count(milliseconds, size) {
    const now = performance.now();
    if (!counted.since) counted.since = now;
    counted.pictures += 1;
    counted.unpack += milliseconds;
    counted.bytes += size;
    const seconds = (now - counted.since) / 1000;
    if (seconds < 20) return;
    if (!viewOnly) {
      window.note(`${(counted.pictures / seconds).toFixed(1)} pictures a second, ${Math.round(counted.unpack / counted.pictures)} ms each, `
        + `${Math.round(counted.bytes / counted.pictures / 1024)} KB each`);
    }
    counted = { pictures: 0, unpack: 0, bytes: 0, since: 0 };
  }

  // ---- touches

  const fingers = new Map(); // pointer id: number
  const moves = new Map(); // number: latest place, sent once per picture of this device
  let planned = false;

  function place(event) {
    const box = canvas.getBoundingClientRect();
    const inside = (value) => Math.max(0, Math.min(1, value));
    return { x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) };
  }

  function sendMoves() {
    planned = false;
    moves.forEach((at, number) => send({ t: 'finger', n: number, k: 'move', ...at }));
    moves.clear();
  }

  if (!viewOnly) {
    canvas.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      canvas.setPointerCapture(event.pointerId);
      let number = 0;
      while ([...fingers.values()].includes(number)) number += 1;
      fingers.set(event.pointerId, number);
      send({ t: 'finger', n: number, k: 'down', ...place(event) });
    });
    canvas.addEventListener('pointermove', (event) => {
      const number = fingers.get(event.pointerId);
      if (number === undefined) return;
      moves.set(number, place(event));
      if (!planned) { planned = true; requestAnimationFrame(sendMoves); }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (event) => {
        const number = fingers.get(event.pointerId);
        if (number === undefined) return;
        fingers.delete(event.pointerId);
        if (moves.has(number)) sendMoves();
        send({ t: 'finger', n: number, k: 'up', ...place(event) });
      });
    }
    back.addEventListener('click', () => send({ t: 'mode', to: mode === 'display' ? 'deck' : 'display' }));
    window.addEventListener('resize', () => { if (mode === 'display') room(); });
  }

  return { setMode, setSize, draw };
})();

connect(); // only now can every message be handled
