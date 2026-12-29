// Draws the keys and reports touches.
'use strict';

const deck = document.getElementById('deck');
const grid = document.getElementById('grid');
const strip = document.getElementById('strip');
const dials = document.getElementById('dials');
const points = [...document.querySelectorAll('.point')];
const statusLine = document.getElementById('status');
const clock = document.getElementById('clock');
const startedAt = Date.now();
// Only looks, for the preview in the HubMods window.
const viewOnly = new URLSearchParams(location.search).has('view');
let keys = new Map(); // by the deck's key number
let socket = null;
let build = null;
let lostAt = performance.now(); // null while there is a connection
let received = 0; // bytes, for load.js

function send(message) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
// Used by receiver.js to put what happens on the Hub into the app's log.
window.note = (text) => send({ t: 'note', text });

const STEP = 15; // degrees of a dial for one step, as on the real deck: 24 in a turn
const LONG = 500; // milliseconds
const MOVED = 12; // pixels a finger may slip and still tap

// replaceChildren, for displays with an older browser.
function fill(parent, children) {
  parent.textContent = '';
  parent.append(...children);
}

let turned = 0; // degrees that turn the app's pictures upright

// Sizes in units: k key, s strip, d dial, wide all together, tight share of the gap.
function planFor(count, size) {
  if (count > 4) return { k: 98, s: 84, d: 84, wide: 1000, tight: 0.5 };
  if (count) return { k: 150, s: 120, d: 120, wide: 960, tight: 1 };
  return { k: 205, s: 130, d: 0, wide: 1000, tight: 1, sWide: 130 * size[0] / size[1] };
}

function buildGrid({ cols, rows, keys: numbers, rotate, dials: count, strip: size, points: ends }) {
  const mixed = size[0] > 0;
  deck.classList.toggle('mixed', mixed);
  if (mixed) {
    const { k, s, d, wide, tight, sWide = wide } = planFor(count, size);
    const plan = { k, s, d, wide, tight, 's-wide': sWide, high: rows * k + s + d, lines: rows + (d ? 2 : 1) };
    for (const [name, value] of Object.entries(plan)) deck.style.setProperty(`--${name}`, value);
  }
  turned = rotate;
  strip.hidden = !mixed;
  dials.hidden = !count;
  points.forEach((point) => { point.hidden = !ends; });
  [strip.width, strip.height] = size; // also empties it
  fill(dials, Array.from({ length: count }, (_, number) => makeDial(number)));
  grid.style.setProperty('--cols', cols);
  grid.style.setProperty('--rows', rows);
  keys.forEach(({ image }) => setImage(image, null));
  keys = new Map(numbers.map((number) => {
    const element = document.createElement('div');
    const image = document.createElement('img');
    element.className = 'key';
    image.alt = '';
    image.style.transform = `rotate(${rotate}deg)`;
    element.append(image);
    if (!viewOnly) addTouch(element, () => number);
    return [number, { element, image }];
  }));
  fill(grid, [...keys.values()].map((key) => key.element));
  firstPoint = cols * rows;
}

let firstPoint = 0; // the app counts touch points as keys after the last one
if (!viewOnly) points.forEach((point, index) => addTouch(point, () => firstPoint + index));

function addTouch(element, numberOf) {
  const pointers = new Set();
  const down = (event) => {
    event.preventDefault();
    // Without this a finger that slides off would never report its release here.
    element.setPointerCapture(event.pointerId);
    pointers.add(event.pointerId);
    if (pointers.size === 1) {
      element.classList.add('down');
      send({ t: 'key', k: numberOf(), down: true });
    }
  };
  const up = (event) => {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    element.classList.remove('down');
    send({ t: 'key', k: numberOf(), down: false });
  };
  element.addEventListener('pointerdown', down);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(type, up);
}

// Turning follows the finger around the middle. A tap presses the dial. A finger
// that rests on it holds it down, and can then turn it while it is down.
function makeDial(number) {
  const element = document.createElement('div');
  const knob = document.createElement('i');
  element.className = 'dial';
  element.append(knob);
  if (viewOnly) return element;

  let finger = null; // { id, x, y, angle, rest, moved, held, timer }
  let shown = 0;
  const press = (down) => {
    element.classList.toggle('down', down);
    send({ t: 'dial', d: number, down });
  };
  const angleOf = ({ clientX, clientY }) => {
    const box = knob.getBoundingClientRect();
    return Math.atan2(clientY - box.top - box.height / 2, clientX - box.left - box.width / 2) * 180 / Math.PI;
  };
  element.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (finger) return;
    element.setPointerCapture(event.pointerId);
    finger = { id: event.pointerId, x: event.clientX, y: event.clientY, angle: angleOf(event), rest: 0, moved: false, held: false };
    finger.timer = setTimeout(() => { finger.held = true; press(true); }, LONG);
  });
  element.addEventListener('pointermove', (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    const angle = angleOf(event);
    if (!finger.moved) {
      if (Math.hypot(event.clientX - finger.x, event.clientY - finger.y) < MOVED) return;
      finger.moved = true;
      if (!finger.held) clearTimeout(finger.timer);
      finger.angle = angle;
      return;
    }
    const by = ((angle - finger.angle + 540) % 360) - 180; // the short way round
    finger.angle = angle;
    finger.rest += by;
    shown += by;
    knob.style.setProperty('--angle', `${shown}deg`);
    const steps = Math.trunc(finger.rest / STEP);
    if (steps) {
      finger.rest -= steps * STEP;
      send({ t: 'turn', d: number, by: steps });
    }
  });
  const up = (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    clearTimeout(finger.timer);
    if (finger.held) press(false);
    else if (!finger.moved && event.type === 'pointerup') {
      press(true);
      setTimeout(() => press(false), 60);
    }
    finger = null;
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) element.addEventListener(type, up);
  return element;
}

function connectStrip() {
  let finger = null; // { id, start, done, timer }
  const at = (event) => {
    const box = strip.getBoundingClientRect();
    const inside = (value, size) => Math.round(Math.max(0, Math.min(size - 1, value * size)));
    return [
      inside((event.clientX - box.left) / box.width, strip.width),
      inside((event.clientY - box.top) / box.height, strip.height),
    ];
  };
  const tell = (how, [x, y], [x2, y2] = []) => send({ t: 'strip', how, x, y, x2, y2 });
  strip.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    if (finger || dials.hidden) return; // an info bar only shows
    strip.setPointerCapture(event.pointerId);
    finger = { id: event.pointerId, start: at(event), done: false };
    finger.timer = setTimeout(() => { finger.done = true; tell('hold', finger.start); }, LONG);
  });
  strip.addEventListener('pointermove', (event) => {
    if (finger && event.pointerId === finger.id && Math.abs(at(event)[0] - finger.start[0]) > MOVED) clearTimeout(finger.timer);
  });
  strip.addEventListener('pointerup', (event) => {
    if (!finger || event.pointerId !== finger.id) return;
    clearTimeout(finger.timer);
    const end = at(event);
    if (!finger.done) {
      if (Math.abs(end[0] - finger.start[0]) > 60) tell('swipe', finger.start, end);
      else tell('tap', finger.start);
    }
    finger = null;
  });
  strip.addEventListener('pointercancel', () => {
    if (finger) clearTimeout(finger.timer);
    finger = null;
  });
}

// Parts can arrive faster than they are unpacked, so each waits for the one before.
let drawn = Promise.resolve();
function drawStrip(bytes) {
  const [x, y, width, height] = new Uint16Array(bytes.slice(2, 10).buffer);
  const picture = createImageBitmap(new Blob([bytes.subarray(10)], { type: 'image/jpeg' }));
  drawn = drawn
    .then(() => picture)
    .then((image) => {
      const pen = strip.getContext('2d');
      const [across, down] = turned % 180 ? [height, width] : [width, height];
      pen.save();
      pen.translate(x + width / 2, y + height / 2);
      pen.rotate(turned * Math.PI / 180);
      pen.drawImage(image, -across / 2, -down / 2, across, down);
      pen.restore();
    })
    .catch(() => {}); // a damaged picture: keep the old one
}

function setImage(image, blob) {
  const old = image.src;
  if (blob) image.src = URL.createObjectURL(blob);
  else image.removeAttribute('src');
  if (old) URL.revokeObjectURL(old);
}

function showClock(text) {
  clock.classList.toggle('on', text !== null);
  if (text !== null) clock.textContent = text;
}

// The first touch only brings the deck back. It cannot also press a key, because
// a key reacts only to a touch that starts on it.
clock.addEventListener('pointerdown', (event) => {
  if (viewOnly) return;
  event.preventDefault();
  send({ t: 'wake' });
  showClock(null);
});

function receive(message) {
  switch (message.t) {
    case 'build':
      if (build && build !== message.id) location.reload();
      build = message.id;
      break;
    case 'layout': buildGrid(message); break;
    case 'points':
      message.colours.forEach((colour, index) => points[index].style.setProperty('--light', colour));
      break;
    case 'clear':
      if (message.k === null) strip.getContext('2d').clearRect(0, 0, strip.width, strip.height);
      (message.k === null ? [...keys.values()] : [keys.get(message.k)]).forEach((key) => key && setImage(key.image, null));
      break;
    case 'look':
      deck.style.setProperty('--gap', `${message.gap}px`);
      deck.style.setProperty('--radius', `${message.radius}%`);
      document.body.style.background = message.background;
      break;
    case 'brightness':
      // Never fully black: a black screen would look like a fault.
      deck.style.opacity = Math.max(0.1, message.v / 100);
      break;
    case 'mode': screen_.setMode(message); break;
    case 'screen': screen_.setSize(message); break;
    case 'video': screen_.setVideo(message); break;
    case 'clock': showClock(message.text); break;
    case 'at': panel_.follow(message.x, message.night); break;
    case 'status': statusLine.textContent = message.app ? '' : 'Waiting for the Stream Deck app'; break;
  }
}

// The PC says something at least every five seconds. One that sleeps or lost its power closes no
// connection, it only falls silent.
const SILENT = 15000;
const NO_ANSWER = 10000; // to a new connection
const GONE = 30000; // then the screen gets its own clock back
let heardAt = performance.now();
let triedAt = 0;
let leftAt = 0;

function connect() {
  const up = Math.round((Date.now() - startedAt) / 1000);
  triedAt = performance.now();
  socket = new WebSocket(`ws://${location.host}/ws?${viewOnly ? 'view' : `up=${up}`}`);
  socket.binaryType = 'arraybuffer';
  socket.onopen = () => { [lostAt, heardAt] = [null, performance.now()]; beat(); };
  socket.onmessage = ({ data }) => {
    heardAt = performance.now();
    received += data.byteLength || data.length;
    if (typeof data === 'string') return receive(JSON.parse(data));
    const bytes = new Uint8Array(data);
    if (bytes[0] === 2) return drawStrip(bytes);
    if (bytes[0] === 5) return screen_.draw(data);
    if (bytes[0] === 6) return screen_.film(data);
    const key = keys.get(bytes[1]);
    if (bytes[0] === 1 && key) setImage(key.image, new Blob([bytes.subarray(2)], { type: 'image/jpeg' }));
  };
  socket.onclose = () => lose(performance.now());
}

function lose(since) {
  // Closing takes long when nobody answers, so nothing waits for it.
  Object.assign(socket, { onopen: null, onmessage: null, onclose: null });
  socket.close();
  socket = null;
  lostAt = lostAt ?? since;
  keys.forEach(({ element }) => element.classList.remove('down'));
  statusLine.textContent = 'Reconnecting…';
  clock.textContent = ''; // stay dark, but show no time that has stopped
  setTimeout(connect, 2000);
}

function watch() {
  const now = performance.now();
  if (socket) {
    const { readyState } = socket;
    if (readyState === WebSocket.OPEN && now - heardAt > SILENT) lose(heardAt);
    else if (readyState === WebSocket.CONNECTING && now - triedAt > NO_ANSWER) lose(now);
  }
  if (lostAt === null || now - lostAt < GONE || !window.closeReceiver || now - leftAt < NO_ANSWER) return;
  leftAt = now;
  window.closeReceiver();
}

function beat() {
  send({
    t: 'beat',
    up: Math.round((Date.now() - startedAt) / 1000),
    visible: document.visibilityState,
    screen: `${innerWidth}x${innerHeight}@${devicePixelRatio}`,
  });
}

if (!viewOnly) connectStrip();
setInterval(beat, 15000);
setInterval(watch, 1000);
document.addEventListener('visibilitychange', beat);
document.addEventListener('contextmenu', (event) => event.preventDefault());
