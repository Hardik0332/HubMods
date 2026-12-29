// The HubMods window. Everything it knows and does goes through rust/src/api.rs.
'use strict';

const $ = (id) => document.getElementById(id);
const make = (tag, content) => Object.assign(document.createElement(tag), { textContent: content });
const COLUMNS = 8;
const ROWS = 4;
const PREVIEW = 'http://127.0.0.1:8765/?view';
const MODES = ['deck', 'display', 'panel', 'dashhub'];
const TABS = [...MODES, 'settings'];

let api = null;
let settings = null;
let status = null; // what the engine says about itself, once a second
let hasStreamDeck = false;
let firstLook = true;
let addingKeys = false;
let appsFor = ''; // the layout whose apps are listed
let tab = 'deck'; // what the window shows; what the screen shows is settings.mode
let changing = 0; // changes on their way; the state that comes back is older than them

const ABOUT = {
  deck: { name: 'Deck', text: 'Stream Deck keys that you touch.' },
  display: { name: 'Display', text: 'A second screen for Windows: more room for your windows, or a copy of a screen.' },
  panel: { name: 'Panel', text: 'Clock, weather, music, how busy your PC is, and buttons of your own.' },
  dashhub: { name: 'DashHub', text: 'A dashboard with widgets for your music, games, Discord, lights and more.' },
};
const called = (mode) => (mode === 'dashhub' ? 'DashHub' : `the ${mode}`);

const HUB_TEXT = {
  none: '',
  connecting: 'Connecting…',
  unreachable: 'Not reachable. Is it on, and on the same network as this PC? HubMods keeps looking for it.',
  stuck: 'On, but it lets nobody connect. Unplug it for ten seconds, then plug it in again.',
  idle: 'Shows its own clock.',
  opening: 'Opening…',
  showing: 'Connected',
  other: 'Shows something else. Yours comes back when that ends.',
};

// Why something that is chosen is not on the screen yet.
const WAITS = {
  connecting: 'Connecting to your screen…',
  unreachable: 'Your screen does not answer. This comes as soon as it does.',
  stuck: 'Your screen is on, but it lets nobody connect. Unplug it for ten seconds. This comes back by itself.',
  idle: 'Opening on your screen…',
  opening: 'Opening on your screen…',
  other: 'Your screen shows something else. This comes when that ends.',
  closed: 'Open the address in the browser of your screen.',
};

const CLOCK_AFTER = [1, 2, 5, 10, 15, 30, 60]; // minutes

const LAYOUT_HINT = {
  xl: '',
  mk2: 'Stream Deck treats this as another device, with profiles of its own.',
  neo: 'Stream Deck treats this as another device, a Stream Deck Neo, with profiles of its own. The bar shows the time or the page, and the buttons beside it turn pages.',
  plus: 'Stream Deck treats this as another device, a Stream Deck +, with profiles of its own. Turn a dial by moving your finger around it, tap to press it.',
  plusxl: 'Stream Deck treats this as another device, a Stream Deck + XL, with profiles of its own. The first time, Stream Deck also installs the plugins for its sample keys.',
  custom: 'Shows the top-left part of the 8 × 4 deck. Keys outside it stay in Stream Deck, but not on the screen.',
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

const changeDisplay = (part) => change({ display: { ...settings.display, ...part } });
const changePanel = (part) => change({ panel: { ...settings.panel, ...part } });

// ---- drawing

function drawMini(element, columns, rows) {
  const size = `${columns}x${rows}`;
  if (element.dataset.drawn === size) return;
  element.dataset.drawn = size;
  element.style.gridTemplateColumns = `repeat(${columns}, auto)`;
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
  if (appsFor !== settings.layout && !addingKeys) {
    // Every layout has profiles of its own, so the list no longer fits.
    appsFor = settings.layout;
    drawApps([]);
    $('apps-text').textContent = '';
  }

  for (const [name, unit] of [['gap', ' px'], ['radius', '%'], ['background', '']]) {
    $(name).value = settings[name];
    $(name).parentElement.querySelector('output').textContent = settings[name] + unit;
  }
  const { when, after, from, to } = settings.clock;
  $('clock-when').value = when;
  $('clock-now').textContent = { never: 'Off', night: `${from} to ${to}`, always: `After ${after} min` }[when];
  $('clock-more').hidden = when === 'never';
  for (const row of document.querySelectorAll('.night')) row.hidden = when !== 'night';
  $('clock-after').value = after;
  for (const [end, time] of [['from', from], ['to', to]]) {
    // Not while typing: half a time would be replaced under the fingers.
    if (document.activeElement !== $(`clock-${end}`)) $(`clock-${end}`).value = time;
  }

  const { monitor, touch, quality, button } = settings.display;
  $('touch').checked = touch;
  $('touch-link').hidden = touch;
  $('quality').value = quality;
  const radios = [...document.getElementsByName('monitor')];
  const chosen = radios.find((radio) => radio.value === monitor)
    || (monitor === EXTRA ? null : radios.find((radio) => radio.dataset.main));
  for (const radio of radios) radio.checked = radio === chosen;
  for (const radio of document.getElementsByName('zoom')) radio.checked = Number(radio.value) === settings.panel.zoom;
  $('switch-display').checked = button;
  $('switch-panel').checked = settings.panel.button;
  $('switch-dashhub').checked = settings.dashhub.button;
  $('look-for-updates').checked = settings.look_for_updates;
  $('direct').checked = settings.panel.direct;
  renderNow();
}

// ---- tabs, and what the screen shows

function showTab(name) {
  tab = name;
  for (const each of TABS) {
    $(`tab-${each}`).setAttribute('aria-selected', each === name);
    $(`tab-${each}`).tabIndex = each === name ? 0 : -1;
  }
  for (const part of document.querySelectorAll('[data-tab]')) part.classList.toggle('away', !part.dataset.tab.split(' ').includes(name));
  if (name === 'display') listMonitors();
  if (name === 'panel') lookForPhoneBox();
  if (name === 'dashhub') lookForDashHub();
  if (name === 'settings') showUsage();
  if (name === 'settings' && settings.hub.host && !$('hubs').childElementCount) {
    $('hubs').replaceChildren(hubButton({ ...settings.hub, model: 'Your display' })); // known without a search
  }
  scrollTo(0, 0);
  render();
  if (status) renderStatus();
}

const screenHere = () => status?.screens.known.find(({ here }) => here);
const hasScreen = () => Boolean(settings.hub.host) || Boolean(status?.screens.known.length);
// A browser shows what is chosen as long as it is open. Only a Google display can be told to stop.
const isShown = (mode) => settings.mode === mode && hasScreen() && (!settings.hub.host || settings.show || Boolean(screenHere()));

// Each tab has one button: it brings this to the screen, or takes it away again.
function renderNow() {
  if (tab === 'settings') return;
  const { name, text } = ABOUT[tab];
  const shown = isShown(tab);
  let waits = shown && !screenHere() && status ? WAITS[settings.hub.host ? status.hub : 'closed'] : '';
  let live = 'On your screen now';
  if (shown && tab === 'display' && settings.display.monitor === EXTRA) {
    if (extra === 'ready') live += '. Drag windows onto it.';
    else waits = 'The extra monitor is missing. Add it again, or choose a copy.';
  }
  $('now').className = `now ${shown ? waits ? 'waits' : 'on' : ''}`;
  $('now-title').textContent = name;
  $('now-text').textContent = shown ? waits || live : text;
  const button = $('now-button');
  button.textContent = shown ? 'Stop' : hasScreen() ? 'Show on my screen' : 'Choose my screen';
  button.classList.toggle('primary', !shown);
  button.hidden = shown && !settings.hub.host;
  $('elsewhere').hidden = settings.mode === tab;
  $('elsewhere').textContent = `${isShown(settings.mode) ? 'Your screen shows' : 'Preview of'} ${called(settings.mode)}`;
}

function pressNow() {
  if (!hasScreen()) {
    showTab('settings');
    search();
  } else if (isShown(tab)) {
    change({ show: false });
  } else {
    change({ mode: tab, show: true });
  }
}

function setLink(id, kind, text) {
  $(id).className = kind;
  $(id).querySelector('span').textContent = text;
}

function renderStatus() {
  const { hub, hub_app: running } = status;
  const browser = screenHere();
  $('screen-link').querySelector('b').textContent = settings.hub.name || settings.hub.host || (browser || status.screens.known[0])?.name || 'No screen yet';
  let text = HUB_TEXT[hub];
  let kind = { showing: 'good', unreachable: 'bad', stuck: 'bad' }[hub] || '';
  if (hub === 'other' && running) text = `Shows ${running}. It shows ${called(settings.mode)} again when that ends.`;
  if (status.hub_slow) [kind, text] = ['bad', 'It cannot load the page. Allow HubMods in Windows Firewall, for private and public networks.'];
  if (!settings.hub.host) [kind, text] = browser ? ['good', 'Connected'] : ['', hasScreen() ? `Not connected. Open ${status.screens.address} in its browser.` : 'Choose the one you have.'];
  setLink('screen-link', kind, text);
  $('change-screen').textContent = hasScreen() ? 'Change' : 'Choose';

  if (status.relay_problem) setLink('app-link', 'bad', status.relay_problem);
  else setLink('app-link', status.app ? 'good' : '', status.app ? 'Connected' : status.address ? 'Not connected yet. It looks for the deck every 30 seconds.' : 'Starting…');
  $('app-link').classList.toggle('away', tab !== 'deck');
  $('touch-link').classList.toggle('away', tab !== 'display');
  $('pair').hidden = status.app || !status.address || !settings.setup_done;
  $('address').textContent = status.address;
  for (const code of document.querySelectorAll('.address')) code.textContent = status.screens.address;
  for (const button of document.querySelectorAll('.found')) button.setAttribute('aria-checked', isChosen(button.dataset));
  renderScreens(status.screens);
  if (status.ready && !$('preview').src) $('preview').src = PREVIEW;
  renderNow();
}

// ---- the Windows screen to show

const EXTRA = 'virtual';
const EXTRA_TEXT = {
  none: '',
  ready: 'The extra monitor is there only while your screen shows it. After that, its windows move back.',
  other: 'Another program has installed a virtual monitor of the kind HubMods uses, so HubMods cannot add its own.',
};
let extra = 'none'; // or 'ready', or 'other' for one that another program installed

function monitorRow(device, name, about, main) {
  const row = document.createElement('label');
  const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'monitor', value: device });
  if (main) radio.dataset.main = true;
  radio.addEventListener('change', () => changeDisplay({ monitor: device }));
  row.append(radio, make('b', name), make('small', about));
  return row;
}

async function listMonitors() {
  const found = await api.monitors();
  extra = found.extra;
  const rows = found.monitors.map(({ device, width, height, main }, index) =>
    monitorRow(device, `Copy of screen ${index + 1}`, `${width} × ${height}${main ? ', your main screen' : ''}`, main));
  if (extra === 'ready') rows.unshift(monitorRow(EXTRA, 'Extra monitor', 'More room for your windows'));
  if (extra === 'none') rows.unshift(addRow());
  $('monitors').replaceChildren(...rows);
  $('extra-text').textContent = EXTRA_TEXT[extra];
  $('extra-tools').hidden = extra !== 'ready';
  render();
}

function addRow() {
  const row = document.createElement('div');
  const button = Object.assign(make('button', 'Add'), { id: 'add-extra', type: 'button' });
  button.addEventListener('click', async () => {
    if (await changeExtra(button, () => api.add_screen(), 'Adding…')) changeDisplay({ monitor: EXTRA });
  });
  row.append(make('b', 'Extra monitor'), make('small', 'More room for your windows. Needs a small driver, so Windows asks for your permission once.'), button);
  return row;
}

async function changeExtra(button, act, busy) {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = busy;
  $('extra-problem').textContent = '';
  const problem = await act();
  button.disabled = false;
  button.textContent = label;
  $('extra-problem').textContent = problem;
  settings = (await api.state()).settings; // removing it also changes them
  await listMonitors();
  return !problem;
}

// ---- updates

let updates = []; // the installed programs, with what is new
const later = new Set(); // what is not to be seen again before the next start
const updating = {}; // problems and work, by name
const told = (each) => `${each.name} ${each.newest}`;

async function lookAtUpdates() {
  updates = await api.updates();
  drawUpdates();
}

function drawUpdates() {
  const rows = updates.filter((each) => updating[each.name]?.busy || each.newest && !later.has(told(each)));
  const now = JSON.stringify([rows, updating]);
  if ($('updates').dataset.shows !== now) {
    $('updates').dataset.shows = now;
    $('updates').replaceChildren(...rows.map(updateRow));
  }
  $('updates').hidden = !rows.length;
  const all = JSON.stringify(updates);
  if ($('versions').dataset.shows === all) return;
  $('versions').dataset.shows = all;
  $('versions').replaceChildren(...updates.map((each) => {
    const row = document.createElement('li');
    row.className = each.newest || !each.known ? '' : 'good';
    const text = each.newest ? `${each.installed}, new: ${each.newest}` : each.known ? `${each.installed}, the newest` : each.installed;
    row.append(make('b', each.name), make('span', text));
    return row;
  }));
}

function updateRow(each) {
  const { name, installed, newest, getting } = each;
  const { busy, problem } = updating[name] || {};
  const row = document.createElement('div');
  const text = make('p', '');
  text.append(make('b', newest ? told(each) : name), newest ? ` is available. You have ${installed}.${name === 'HubMods' ? ' HubMods restarts for it.' : ''}` : '');
  const button = make('button', getting?.step === 'loading' ? `Downloading… ${getting.percent}%`
    : getting ? 'Installing…' : busy ? 'One moment…' : 'Update');
  Object.assign(button, { type: 'button', className: 'primary', disabled: Boolean(busy || getting) });
  button.addEventListener('click', () => update(name));
  const about = Object.assign(make('button', 'What is new'), { type: 'button', className: 'quiet' });
  about.addEventListener('click', () => api.about_update(name));
  const wait = Object.assign(make('button', 'Later'), { type: 'button', className: 'quiet', hidden: Boolean(busy || getting) });
  wait.addEventListener('click', () => { later.add(told(each)); drawUpdates(); });
  row.append(text, button, about, wait);
  if (problem) row.append(Object.assign(make('p', problem), { className: 'hint' }));
  return row;
}

async function update(name) {
  if (updating[name]?.busy) return;
  updating[name] = { busy: true };
  drawUpdates();
  let problem = 'That did not work. Try again.';
  try {
    problem = await api.update(name);
  } finally {
    updating[name] = { problem };
    await lookAtUpdates();
  }
}

async function lookNow() {
  $('look-now').disabled = true;
  $('look-text').textContent = 'Looking…';
  let text = 'That did not work. Try again.';
  try {
    text = await api.look_for_updates();
    later.clear();
    await lookAtUpdates();
    text = text || (updates.some(({ newest }) => newest) ? 'There is something new. See the top of this window.' : 'You have the newest versions.');
  } finally {
    $('look-text').textContent = text;
    $('look-now').disabled = false;
  }
}

// ---- the program that draws the panel

// Two programs by other makers. HubMods gets one only when the user asks for it.
const PROGRAMS = {
  phonebox: {
    name: 'PhoneBox',
    missing: {
      title: 'The panel needs PhoneBox',
      text: 'PhoneBox is a free program by Ersin Koç. HubMods downloads it from its GitHub page (about 55 MB) and opens its installer. You can skip everything about phones in it.',
      button: 'Install PhoneBox',
      act: () => api.install_phonebox(),
    },
    stopped: { title: 'PhoneBox is not running', text: 'It draws the panel, so it has to run.', button: 'Start PhoneBox', act: () => api.start_phonebox() },
    clash: {
      title: 'PhoneBox needs a restart',
      text: 'It uses the same port on this PC as HubMods. After a restart it gets one of its own.',
      button: 'Restart PhoneBox',
      act: () => api.start_phonebox(),
    },
  },
  dashhub: {
    name: 'DashHub',
    missing: {
      title: 'DashHub is not installed',
      text: 'It is free. HubMods downloads it from its GitHub page (about 50 MB) and opens its installer.',
      button: 'Install DashHub',
      act: () => api.install_dashhub(),
    },
    stopped: { title: 'DashHub is not running', text: 'It has to run before a screen can show it.', button: 'Start DashHub', act: () => api.start_dashhub() },
  },
};
// For DashHub's own CSS. It draws the next page only when a swipe begins, which takes a Nest Hub
// 117 to 233 ms. With these lines it is 17 to 50.
const SMOOTH = `/* Smooth swiping on a Nest Hub: the pages stay ready */
.track .page { will-change: transform; }
.track.moving { will-change: auto; }
.page.away { content-visibility: visible !important; }`;
const programs = { phonebox: 'running', dashhub: 'running' }; // how they are
const busy = {}; // what was pressed and has not ended yet
let countsTo12 = null; // null while PhoneBox decides by itself
let savingClock = false;

async function lookForPhoneBox() {
  const { state, getting, counts_to_12: hours } = await api.panel();
  if (!savingClock) countsTo12 = hours;
  drawProgram('phonebox', state, getting);
  $('panel-content').hidden = $('panel-clock').hidden = state !== 'running'; // it can only be asked while it runs
  for (const radio of document.getElementsByName('hours')) radio.checked = countsTo12 !== null && (radio.value === '12') === countsTo12;
}

async function lookForDashHub() {
  const { state, getting, allowed } = await api.dashhub();
  drawProgram('dashhub', state, getting);
  $('dashhub-content').hidden = state !== 'running';
  $('dashhub-allow').hidden = state !== 'running' || allowed;
  $('dashhub-address').textContent = settings.hub.host;
}

async function chooseHours(twelve) {
  [countsTo12, savingClock] = [twelve, true];
  try {
    $('clock-problem').textContent = await api.count_to_12(twelve);
  } finally {
    savingClock = false;
    lookForPhoneBox();
  }
}

// What is missing or being done, with one button for it.
function drawProgram(id, state, getting) {
  if (state !== programs[id] && !busy[id]) $(`${id}-problem`).textContent = '';
  programs[id] = state;
  const { name, [state]: about } = PROGRAMS[id];
  const working = getting || busy[id];
  $(`${id}-guide`).hidden = !about && !working;
  $(`${id}-progress`).hidden = getting?.step !== 'loading';
  $(`${id}-button`).disabled = Boolean(working);
  $(`${id}-page`).hidden = state !== 'missing' || Boolean(working);
  if (getting?.step === 'loading') {
    $(`${id}-progress`).value = getting.percent;
    $(`${id}-button`).textContent = `Downloading… ${getting.percent}%`;
  } else if (getting) {
    $(`${id}-button`).textContent = `Finish the installer of ${name}`;
  } else if (working) {
    $(`${id}-button`).textContent = 'Starting…';
  }
  if (!about) return;
  $(`${id}-title`).textContent = about.title;
  $(`${id}-text`).textContent = about.text;
  if (!working) $(`${id}-button`).textContent = about.button;
}

async function pressProgram(id, look) {
  const about = PROGRAMS[id][programs[id]];
  if (!about || busy[id]) return;
  busy[id] = true;
  $(`${id}-button`).disabled = true;
  $(`${id}-problem`).textContent = '';
  let problem = 'That did not work. Try again.';
  try {
    const done = about.act();
    look();
    problem = await done;
  } finally {
    busy[id] = false;
    await look();
    $(`${id}-problem`).textContent = problem;
  }
}

// ---- screens

let screensDrawn = '';

function renderScreens(screens) {
  // Drawn only when something changed, so that a button is not replaced under the mouse.
  const now = JSON.stringify([screens, settings.mode]);
  if (now === screensDrawn) return;
  screensDrawn = now;
  const button = (text, act) => {
    const element = Object.assign(make('button', text), { type: 'button' });
    element.addEventListener('click', act);
    return element;
  };
  $('joining').replaceChildren(...screens.waiting.map(({ code, name }) => {
    const row = document.createElement('div');
    const question = make('p', `${name} wants to be a screen of HubMods. Allow it only if it shows this number: `);
    const allow = button('Allow', () => api.allow_screen(code, true));
    question.append(make('b', code));
    allow.className = 'primary';
    row.append(question, allow, button('Refuse', () => api.allow_screen(code, false)));
    return row;
  }));
  $('screens').replaceChildren(...screens.known.map(({ id, name, here }) => {
    const row = document.createElement('div');
    row.append(make('b', name), make('small', here ? `Shows ${called(settings.mode)}` : 'Not connected'), button('Remove', () => api.forget_screen(id)));
    return row;
  }));
}

let picked = null; // the display chosen on the welcome page, until "Start"
const isChosen = ({ host, id }) => {
  const hub = picked || settings.hub;
  return hub.id ? id === hub.id : host === hub.host;
};

function hubButton({ host, name, id, model }) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'found' });
  Object.assign(button.dataset, { host, id });
  button.setAttribute('role', 'radio');
  button.append(make('b', name), make('small', model));
  button.addEventListener('click', () => {
    if ($('welcome').hidden) {
      change({ hub: { host, name, id }, show: true });
    } else {
      picked = { host, name, id };
      $('welcome-missing').textContent = '';
    }
    for (const each of document.querySelectorAll('.found')) each.setAttribute('aria-checked', isChosen(each.dataset));
  });
  button.setAttribute('aria-checked', isChosen({ host, id }));
  return button;
}

let searching = false;
async function search() {
  if (searching) return;
  searching = true;
  const tell = (text) => { $('search-text').textContent = $('welcome-search').textContent = text; };
  $('search').disabled = true;
  tell('Looking on your network…');
  try {
    const hubs = await api.search();
    for (const list of ['hubs', 'welcome-hubs']) $(list).replaceChildren(...hubs.map(hubButton));
    tell(hubs.length ? '' : 'No Google display found. It must be on, and on the same network as this PC.');
    if (hubs.length === 1 && !$('welcome').hidden) $('welcome-hubs').firstChild.click(); // nothing to choose
  } catch (error) {
    tell('The search did not work. Try again.');
    console.error(error);
  } finally {
    $('search').disabled = searching = false;
  }
}

// ---- what HubMods uses

const amount = (bytes) => {
  if (bytes < 1000) return `${Math.round(bytes)} bytes`;
  const [size, unit] = bytes < 1e6 ? [bytes / 1e3, 'KB'] : bytes < 1e9 ? [bytes / 1e6, 'MB'] : [bytes / 1e9, 'GB'];
  return `${size < 10 ? size.toFixed(1) : Math.round(size)} ${unit}`;
};
const lasting = (seconds) => {
  const [days, hours, minutes] = [Math.floor(seconds / 86400), Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60];
  if (days) return `${days} d ${hours} h`;
  return hours ? `${hours} h ${minutes} min` : minutes ? `${minutes} min` : 'less than a minute';
};

// Whether a screen keeps up: it should draw nearly 60 pictures a second, and its timers should be in time.
function strain({ frames, late }) {
  if (frames === null) return ['', 'Shows something else right now'];
  if (frames >= 50 && late <= 15) return ['good', 'Relaxed. It has no trouble with HubMods.'];
  if (frames >= 25 && late <= 60) return ['busy', 'Busy right now. That is normal while something moves.'];
  return ['bad', 'At its limit right now. If it stays so, restart the screen, or choose Smoothest in the Display tab.'];
}

function usageCard(name, [kind, verdict], rows) {
  const card = document.createElement('div');
  const list = document.createElement('dl');
  for (const [what, value, more] of rows) {
    const field = make('dd', value);
    if (more) field.append(' ', make('small', more));
    list.append(make('dt', what), field);
  }
  card.append(make('h3', name), Object.assign(make('p', verdict), { className: kind }), list);
  return card;
}

function screenCard({ name, hub, frames, late, memory, stored, speed, up, fewest, before }, uptime) {
  const rows = [
    memory === null ? ['Memory', 'Not told by this screen'] : ['Memory', amount(memory), up > 900 && before ? `at first ${amount(before)}` : ''],
    ['Storage', amount(stored), stored < 1000 ? 'next to nothing' : ''],
    ['Pictures it can draw', frames === null ? '–' : `${frames} a second`, up > 900 && fewest !== null ? `fewest ${fewest} in the last hour` : frames !== null && frames <= 62 ? 'of 60' : ''],
    ['Reacts after', `${Math.max(1, late)} ms`],
    ['Gets from this PC', `${amount(speed)} a second`],
    ['HubMods open for', lasting(up)],
  ];
  if (hub && uptime) rows.push(['On without a restart for', lasting(uptime)]);
  return usageCard(name || 'Your screen', strain({ frames, late }), rows);
}

function pcCard({ own, browser, phonebox: box, processor, storage }) {
  const busy = processor !== null && processor > 10;
  const rows = [
    ['Memory', amount(own + browser), browser ? `${amount(browser)} of it for this window and the panel` : ''],
    ['Processor', processor === null ? '…' : processor < 0.1 ? 'less than 0.1 %' : `${processor.toFixed(1)} %`],
    ['Storage', amount(storage)],
  ];
  if (box) rows.push(['PhoneBox, besides', amount(box), 'memory']);
  return usageCard('This PC', busy ? ['busy', 'Working hard right now'] : ['good', 'Relaxed'], rows);
}

let looking = false;
async function showUsage() {
  if (looking) return;
  looking = true;
  try {
    const { pc, screens, uptime } = await api.usage();
    const cards = screens.map((screen) => screenCard(screen, uptime));
    if (!cards.length) cards.push(usageCard('Your screen', ['', hasScreen() ? 'Tells it a few seconds after HubMods opened there.' : 'No screen yet'], []));
    $('usage').replaceChildren(...cards, pcCard(pc));
  } finally {
    looking = false;
  }
}

// ---- the first start

const chosenPurpose = () => [...document.getElementsByName('purpose')].find((radio) => radio.checked)?.value;

function welcome() {
  $('welcome').hidden = false;
  $('app').hidden = true;
  search();
  // The display may be turned on only now.
  const again = setInterval(() => {
    if ($('welcome').hidden) clearInterval(again);
    else if (!$('welcome-hubs').childElementCount) search();
  }, 10000);
}

function leaveWelcome(name) {
  $('welcome').hidden = true;
  $('app').hidden = false;
  picked = null;
  showTab(name);
}

async function startUsing() {
  const mode = chosenPurpose();
  const missing = !picked && !hasScreen() ? 'Choose your screen first, or open the address on it.' : mode ? '' : 'Choose what it should show.';
  $('welcome-missing').textContent = missing;
  if (missing) return;
  if ($('welcome-autostart').checked) api.set_autostart(true);
  const changes = { mode, show: true };
  if (picked) changes.hub = picked;
  leaveWelcome(mode);
  await change(changes);
}

// ---- the guide of the deck

function setStep(id, done, text, button) {
  const step = $(id);
  step.classList.toggle('done', done);
  step.querySelector('p').textContent = text;
  step.querySelector('button').hidden = !button;
}

function renderGuide() {
  const ready = hasStreamDeck && Boolean(status.address) && status.app;
  if (firstLook && ready && hasScreen() && !settings.setup_done) change({ setup_done: true }); // set up before there was a guide
  firstLook = false;
  $('guide').hidden = settings.setup_done;
  if (settings.setup_done) return;

  setStep('step-app', hasStreamDeck, hasStreamDeck ? 'Installed' : 'Install the free app from Elgato. You do not need a Stream Deck.', !hasStreamDeck);

  let wsl = hasStreamDeck || settings.mode === 'deck' ? 'Starting…' : 'Finish the first step.';
  if (status.address) wsl = 'Ready';
  else if (status.wsl_missing) {
    wsl = 'Stream Deck only accepts decks outside this PC, so HubMods uses this free part of Windows. '
      + 'A black window opens. Choose any name and password when it asks, restart the PC, then open HubMods again.';
  } else if (status.relay_problem) wsl = status.relay_problem;
  setStep('step-wsl', Boolean(status.address), wsl, status.wsl_missing);

  let add = 'Finish the step above first.';
  if (status.app) add = 'Connected';
  else if (status.address) add = `Click the device name at the top left, choose Add Network Device, pick HubMods and click Pair Device. If it is not in the list, turn on Add Manually and enter ${status.address}`;
  setStep('step-add', status.app, add, !status.app && Boolean(status.address));

  $('finish').textContent = ready ? 'Finish' : 'Hide these steps';
  $('finish').classList.toggle('primary', ready);
}

async function copyText(button, text) {
  const label = button.textContent;
  if (label === 'Copied') return;
  await navigator.clipboard.writeText(text);
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = label; }, 1500);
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

  $('clock-after').append(...CLOCK_AFTER.map((minutes) => new Option(minutes === 1 ? '1 minute' : `${minutes} minutes`, minutes)));
  const changeClock = (part) => change({ clock: { ...settings.clock, ...part } });
  $('clock-when').addEventListener('change', () => changeClock({ when: $('clock-when').value }));
  $('clock-after').addEventListener('change', () => changeClock({ after: Number($('clock-after').value) }));
  for (const end of ['from', 'to']) {
    const input = $(`clock-${end}`);
    input.addEventListener('change', () => { if (input.value) changeClock({ [end]: input.value }); });
    input.addEventListener('blur', () => { input.value = settings.clock[end]; });
  }

  for (const [index, name] of TABS.entries()) {
    $(`tab-${name}`).addEventListener('click', () => showTab(name));
    $(`tab-${name}`).addEventListener('keydown', ({ key }) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[key];
      if (!step) return;
      const next = TABS[(index + step + TABS.length) % TABS.length];
      showTab(next);
      $(`tab-${next}`).focus();
    });
  }
  $('now-button').addEventListener('click', pressNow);
  $('change-screen').addEventListener('click', () => { showTab('settings'); search(); });

  $('remove-extra').addEventListener('click', () => changeExtra($('remove-extra'), () => api.remove_screen(), 'Removing…'));
  $('arrange').addEventListener('click', () => api.arrange_screens());
  $('touch').addEventListener('change', () => changeDisplay({ touch: $('touch').checked }));
  $('touch-on').addEventListener('click', () => changeDisplay({ touch: true }));
  $('quality').addEventListener('change', () => changeDisplay({ quality: Number($('quality').value) }));

  $('phonebox-button').addEventListener('click', () => pressProgram('phonebox', lookForPhoneBox));
  $('phonebox-page').addEventListener('click', () => api.get_phonebox());
  $('dashhub-button').addEventListener('click', () => pressProgram('dashhub', lookForDashHub));
  $('dashhub-page').addEventListener('click', () => api.get_dashhub());
  for (const id of ['set-up-dashhub', 'open-dashhub']) $(id).addEventListener('click', () => api.set_up_dashhub());
  $('dashhub-about').addEventListener('click', () => api.get_dashhub());
  $('copy-smooth').addEventListener('click', () => copyText($('copy-smooth'), SMOOTH));
  for (const radio of document.getElementsByName('hours')) radio.addEventListener('change', () => chooseHours(radio.value === '12'));
  $('set-up-panel').addEventListener('click', () => api.set_up_panel());
  for (const radio of document.getElementsByName('zoom')) radio.addEventListener('change', () => changePanel({ zoom: Number(radio.value) }));
  $('direct').addEventListener('change', () => changePanel({ direct: $('direct').checked }));

  $('switch-display').addEventListener('change', () => changeDisplay({ button: $('switch-display').checked }));
  $('switch-panel').addEventListener('change', () => changePanel({ button: $('switch-panel').checked }));
  $('switch-dashhub').addEventListener('change', () => change({ dashhub: { button: $('switch-dashhub').checked } }));
  $('look-for-updates').addEventListener('change', () => change({ look_for_updates: $('look-for-updates').checked }));
  $('look-now').addEventListener('click', lookNow);
  $('search').addEventListener('click', search);
  $('autostart').addEventListener('change', async () => {
    changing++;
    try { await api.set_autostart($('autostart').checked); } finally { changing--; }
  });
  $('log').addEventListener('click', () => api.open_log());
  $('quit').addEventListener('click', () => api.quit());

  $('choose-apps').addEventListener('click', chooseOrAddApps);
  for (const id of ['copy', 'step-copy']) $(id).addEventListener('click', () => copyText($(id), $('address').textContent));
  $('get-app').addEventListener('click', () => api.get_stream_deck());
  $('install-wsl').addEventListener('click', () => api.install_wsl());
  $('finish').addEventListener('click', () => change({ setup_done: true }));
  for (const radio of document.getElementsByName('purpose')) radio.addEventListener('change', () => { $('welcome-missing').textContent = ''; });
  $('welcome-start').addEventListener('click', startUsing);
  $('welcome-skip').addEventListener('click', () => leaveWelcome('deck'));
  new ResizeObserver(fitPreview).observe($('preview').parentElement);
}

// ---- keys for apps


function drawApps(apps) {
  $('apps').replaceChildren(...apps.map(({ name, state }) => {
    const row = document.createElement('label');
    row.className = 'row check';
    if (state === 'done') {
      const note = document.createElement('small');
      note.textContent = 'has keys';
      row.classList.add('done');
      row.append(name, note);
    } else {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = name;
      box.addEventListener('change', nameAddButton);
      row.append(box, name);
    }
    return row;
  }));
  nameAddButton();
}

const chosenApps = () => [...$('apps').querySelectorAll(':checked')].map((box) => box.value);

// One button for both steps: first it lists the apps, then it adds the keys.
function nameAddButton() {
  const count = chosenApps().length;
  const left = $('apps').querySelectorAll('input').length;
  $('choose-apps').textContent = count ? `Add keys for ${count} ${count === 1 ? 'app' : 'apps'}` : 'Choose apps';
  $('choose-apps').classList.toggle('primary', count > 0);
  $('choose-apps').hidden = $('apps').childElementCount > 0 && !count && left > 0;
}

async function listApps() {
  const { apps, problem } = await api.app_keys();
  drawApps(apps);
  if (problem) return problem;
  if (!apps.some(({ state }) => state !== 'done')) return apps.length ? 'All your supported apps have keys.' : 'None of the supported apps was found.';
  return '';
}

async function chooseOrAddApps() {
  if (addingKeys) return;
  addingKeys = true;
  $('choose-apps').disabled = true;
  const names = chosenApps();
  let text = '';
  try {
    for (const box of $('apps').querySelectorAll('input')) box.disabled = true;
    for (const name of names) {
      $('apps-text').textContent = `Adding keys for ${name}…`;
      text = await api.add_app_keys(name);
      if (text) break;
    }
    const about = await listApps();
    if (!text && names.length) text = 'Done. Close the Stream Deck window to use them: it does not switch keys while it is open.';
    text = text || about || (names.length ? '' : 'Tick the apps you use.');
  } catch (error) {
    text = 'That did not work. Try again.';
    console.error(error);
  } finally {
    $('apps-text').textContent = text;
    $('choose-apps').disabled = false;
    addingKeys = false;
  }
}

// ---- start

function take(state) {
  settings = state.settings;
  status = state.status;
  hasStreamDeck = state.stream_deck;
  $('problem').hidden = !state.problem;
  $('problem').textContent = state.problem;
  $('autostart').checked = state.autostart;
  $('version').textContent = state.version;
  render();
  renderStatus();
  renderGuide();
}

let polls = 0;
async function poll() {
  try {
    lookAtUpdates();
    if (tab === 'panel') lookForPhoneBox();
    if (tab === 'dashhub') lookForDashHub();
    if (tab === 'settings' && !(++polls % 3)) showUsage();
    const state = await api.state();
    if (!changing) take(state);
  } finally {
    setTimeout(poll, 1000);
  }
}

async function start() {
  api = window.pywebview.api;
  const state = await api.state();
  settings = state.settings;
  connectControls();
  take(state);
  showTab(settings.mode);
  if (hasScreen() || settings.setup_done) {
    $('app').hidden = false;
    if (!settings.hub.host) search();
  } else {
    welcome();
  }
  poll();
}

if (window.pywebview) start();
else window.addEventListener('pywebviewready', start, { once: true });
