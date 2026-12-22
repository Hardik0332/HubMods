// Draws the keys and reports touches.
'use strict';

const grid = document.getElementById('grid');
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

function buildGrid({ cols, rows, keys: numbers, rotate }) {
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
      (message.k === null ? [...keys.values()] : [keys.get(message.k)]).forEach((key) => key && setImage(key.image, null));
      break;
    case 'look':
      grid.style.setProperty('--gap', `${message.gap}px`);
      grid.style.setProperty('--radius', `${message.radius}%`);
      document.body.style.background = message.background;
      break;
    case 'brightness':
      // Never fully black: a black screen would look like a fault.
      grid.style.opacity = Math.max(0.1, message.v / 100);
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

setInterval(beat, 15000);
document.addEventListener('visibilitychange', beat);
document.addEventListener('contextmenu', (event) => event.preventDefault());
connect();
