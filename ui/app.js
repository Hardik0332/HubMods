// The HubMods window. Everything it knows and does goes through hubmods/app.py.
'use strict';

const $ = (id) => document.getElementById(id);
const COLUMNS = 8;
const ROWS = 4;
const PREVIEW = 'http://127.0.0.1:8765/?view';

let api = null;
let settings = null;
let changing = 0; // changes on their way; the state that comes back is older than them

const HUB_TEXT = {
  none: 'Choose your Nest Hub on the right.',
  connecting: 'Connecting…',
  unreachable: 'Not reachable. Is it on, and on the same network as this PC?',
  idle: 'Shows its own clock.',
  opening: 'Opening the deck…',
  showing: 'Shows your deck.',
  other: 'Shows something else. The deck comes back when that ends.',
};

const LAYOUT_HINT = {
  xl: '',
  mk2: 'Stream Deck treats this as another device, with profiles of its own.',
  custom: 'Shows the top-left part of the 8 × 4 deck. Keys outside it stay in Stream Deck, but not on the Hub.',
};

// ---- changes

async function change(changes) {
  Object.assign(settings, changes);
  render();
  changing++;
  try {
    const problem = await api.change(changes);
    if (problem) console.error(problem);
  } finally {
    changing--;
  }
}

// Sliders report every step; send only where they come to rest for a moment.
const timers = {};
function changeSoon(name, value) {
  settings[name] = value;
  render();
  changing += timers[name] ? 0 : 1;
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => {
    timers[name] = null;
    changing--;
    change({ [name]: value });
  }, 60);
}

// ---- drawing

function drawMini(element, columns, rows) {
  const size = `${columns}x${rows}`;
  if (element.dataset.drawn === size) return;
  element.dataset.drawn = size;
  element.style.gridTemplateColumns = `repeat(${columns}, 6px)`;
  element.replaceChildren(...Array.from({ length: columns * rows }, () => document.createElement('i')));
}

function drawPicker([columns, rows], trying = false) {
  $('picker').classList.toggle('trying', trying);
  [...$('picker').children].forEach((cell, index) => {
    cell.classList.toggle('in', index % COLUMNS < columns && Math.floor(index / COLUMNS) < rows);
  });
  $('custom-size').textContent = `${columns} × ${rows}`;
}

function render() {
  for (const radio of document.getElementsByName('layout')) radio.checked = radio.value === settings.layout;
  $('custom').hidden = settings.layout !== 'custom';
  $('layout-hint').textContent = LAYOUT_HINT[settings.layout];
  drawMini($('custom-mini'), ...settings.custom);
  if (!$('picker').matches(':hover')) drawPicker(settings.custom);

  for (const [name, unit] of [['gap', ' px'], ['radius', '%'], ['background', '']]) {
    $(name).value = settings[name];
    $(name).parentElement.querySelector('output').textContent = settings[name] + unit;
  }
  $('hub-name').textContent = settings.hub.name || settings.hub.host || 'No Hub chosen';
  $('show').hidden = !settings.hub.host;
  $('show').textContent = settings.show ? 'Stop showing' : 'Show on the Hub';
  $('show').classList.toggle('primary', !settings.show);
  for (const button of $('hubs').children) {
    button.setAttribute('aria-pressed', button.dataset.host === settings.hub.host);
  }
}

function setLink(id, kind, text) {
  $(id).className = kind;
  $(id).querySelector('span').textContent = text;
}

function renderStatus({ status, problem, autostart }) {
  $('problem').hidden = !problem;
  $('problem').textContent = problem;
  $('hub-text').textContent = status.hub === 'other' && status.hub_app
    ? `Shows ${status.hub_app}. The deck comes back when that ends.`
    : HUB_TEXT[status.hub];
  setLink('app-link', status.app ? 'good' : '', status.app ? 'Connected' : 'Not connected yet. It looks for the deck every 30 seconds.');
  if (status.relay_problem) setLink('relay-link', 'bad', status.relay_problem);
  else setLink('relay-link', status.address ? 'good' : '', status.address ? `Running at ${status.address}` : 'Starting…');
  $('pair').hidden = status.app || !status.address;
  $('address').textContent = status.address;
  $('autostart').checked = autostart;
  if (status.ready && !$('preview').src) $('preview').src = PREVIEW;
}

function fitPreview() {
  $('preview').style.transform = `scale(${$('preview').parentElement.clientWidth / 1024})`;
}

// ---- controls

function connectControls() {
  for (const mini of document.querySelectorAll('[data-grid]')) drawMini(mini, ...mini.dataset.grid.split('x').map(Number));
  for (const radio of document.getElementsByName('layout')) {
    radio.addEventListener('change', () => change({ layout: radio.value }));
  }

  for (let index = 0; index < COLUMNS * ROWS; index++) {
    const size = [index % COLUMNS + 1, Math.floor(index / COLUMNS) + 1];
    const cell = document.createElement('button');
    cell.type = 'button';
    cell.setAttribute('aria-label', `${size[0]} columns, ${size[1]} rows`);
    cell.addEventListener('pointerenter', () => drawPicker(size, true));
    cell.addEventListener('click', () => { change({ custom: size }); drawPicker(size); });
    $('picker').append(cell);
  }
  $('picker').addEventListener('pointerleave', () => drawPicker(settings.custom));

  for (const name of ['gap', 'radius']) $(name).addEventListener('input', () => changeSoon(name, $(name).valueAsNumber));
  $('background').addEventListener('input', () => changeSoon('background', $('background').value));

  $('show').addEventListener('click', () => change({ show: !settings.show }));
  $('search').addEventListener('click', search);
  $('copy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('address').textContent);
    $('copy').textContent = 'Copied';
    setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500);
  });
  $('autostart').addEventListener('change', async () => {
    changing++;
    try { await api.set_autostart($('autostart').checked); } finally { changing--; }
  });
  $('log').addEventListener('click', () => api.open_log());
  new ResizeObserver(fitPreview).observe($('preview').parentElement);
}

async function search() {
  $('search').disabled = true;
  $('search-text').textContent = 'Looking on your network…';
  try {
    const hubs = await api.search();
    $('hubs').replaceChildren(...hubs.map((hub) => {
      const button = document.createElement('button');
      const model = document.createElement('small');
      button.type = 'button';
      button.dataset.host = hub.host;
      model.textContent = hub.model;
      button.append(hub.name, model);
      button.addEventListener('click', () => change({ hub: { host: hub.host, name: hub.name }, show: true }));
      return button;
    }));
    $('search-text').textContent = hubs.length ? '' : 'Nothing found. Check that the Hub is on the same network as this PC.';
    render();
  } catch (error) {
    $('search-text').textContent = 'The search did not work. Try again.';
    console.error(error);
  } finally {
    $('search').disabled = false;
  }
}

// ---- start

async function poll() {
  try {
    const state = await api.state();
    if (!changing) {
      settings = state.settings;
      render();
      renderStatus(state);
    }
  } finally {
    setTimeout(poll, 1000);
  }
}

async function start() {
  api = window.pywebview.api;
  settings = (await api.state()).settings;
  connectControls();
  poll();
  if (!settings.hub.host) search();
}

if (window.pywebview) start();
else window.addEventListener('pywebviewready', start, { once: true });
