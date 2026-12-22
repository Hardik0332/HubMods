// Draws the keys and reports touches.
'use strict';

const deck = document.getElementById('deck');
const grid = document.getElementById('grid');
const strip = document.getElementById('strip');
const dials = document.getElementById('dials');
const statusLine = document.getElementById('status');
const clock = document.getElementById('clock');
const startedAt = Date.now();
// Only looks, for the preview in the HubMods window.
const viewOnly = new URLSearchParams(location.search).has('view');
let keys = new Map(); // by the deck's key number
let socket = null;
let build = null;
let lostAt = Date.now();

function send(message) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}
// Used by receiver.js to put what happens on the Hub into the app's log.
window.note = (text) => send({ t: 'note', text });

const STEP = 15; // degrees of a dial for one step, as on the real deck: 24 in a turn
const LONG = 500; // milliseconds
const MOVED = 12; // pixels a finger may slip and still tap

function buildGrid({ cols, rows, keys: numbers, rotate, dials: count, strip: size }) {
  deck.classList.toggle('dials', count > 0);
  strip.hidden = dials.hidden = !count;
  [strip.width, strip.height] = size; // also empties it
  dials.replaceChildren(...Array.from({ length: count }, (_, number) => makeDial(number)));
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
    if (!viewOnly) addTouch(element, number);
    return [number, { element, image }];
  }));
  grid.replaceChildren(...[...keys.values()].map((key) => key.element));
}

function addTouch(element, number) {
  const pointers = new Set();
  const down = (event) => {
    event.preventDefault();
    // Without this a finger that slides off would never report its release here.
    element.setPointerCapture(event.pointerId);
    pointers.add(event.pointerId);
    if (pointers.size === 1) {
      element.classList.add('down');
      send({ t: 'key', k: number, down: true });
    }
  };
  const up = (event) => {
    if (!pointers.delete(event.pointerId) || pointers.size) return;
    element.classList.remove('down');
    send({ t: 'key', k: number, down: false });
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
    if (finger) return;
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
    .then((image) => strip.getContext('2d').drawImage(image, x, y, width, height))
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
    case 'clock': showClock(message.text); break;
    case 'status': statusLine.textContent = message.app ? '' : 'Waiting for the Stream Deck app'; break;
  }
}

function connect() {
  socket = new WebSocket(`ws://${location.host}/ws`);
  socket.binaryType = 'arraybuffer';
  socket.onopen = () => { lostAt = null; beat(); };
  socket.onmessage = ({ data }) => {
    if (typeof data === 'string') return receive(JSON.parse(data));
    const bytes = new Uint8Array(data);
    if (bytes[0] === 2) return drawStrip(bytes);
    const key = keys.get(bytes[1]);
    if (bytes[0] === 1 && key) setImage(key.image, new Blob([bytes.subarray(2)], { type: 'image/jpeg' }));
  };
  socket.onclose = () => {
    lostAt = lostAt || Date.now();
    keys.forEach(({ element }) => element.classList.remove('down'));
    statusLine.textContent = 'Reconnecting…';
    clock.textContent = ''; // stay dark, but show no time that has stopped
    // The PC is off: give the screen back to the Hub's own clock.
    if (Date.now() - lostAt > 60000 && window.closeReceiver) window.closeReceiver();
    else setTimeout(connect, 2000);
  };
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
document.addEventListener('visibilitychange', beat);
document.addEventListener('contextmenu', (event) => event.preventDefault());
connect();
