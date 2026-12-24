// The HubMods window. Everything it knows and does goes through rust/src/api.rs.
'use strict';

const $ = (id) => document.getElementById(id);
const COLUMNS = 8;
const ROWS = 4;
const PREVIEW = 'http://127.0.0.1:8765/?view';

let api = null;
let settings = null;
let firstLook = true;
let addingKeys = false;
let appsFor = ''; // the layout whose apps are listed
const TABS = ['deck', 'display', 'panel'];
let tab = 'deck'; // what the window shows; what the screen shows is settings.mode
let hasStreamDeck = false;
let changing = 0; // changes on their way; the state that comes back is older than them

const HUB_TEXT = {
  none: 'Choose a Google display on the right, or use the browser of another screen.',
  connecting: 'Connecting…',
  unreachable: 'Not reachable. HubMods keeps looking for it. Is it on, and on the same network as this PC?',
  idle: 'Shows its own clock.',
  opening: 'Opening…',
  showing: 'Connected.',
  other: 'Shows something else. Yours comes back when that ends.',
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
  $('clock-when').value = settings.clock.when;
  $('clock-more').hidden = settings.clock.when === 'never';
  for (const row of document.querySelectorAll('.night')) row.hidden = settings.clock.when !== 'night';
  $('clock-after').value = settings.clock.after;
  for (const end of ['from', 'to']) {
    // Not while typing: half a time would be replaced under the fingers.
    if (document.activeElement !== $(`clock-${end}`)) $(`clock-${end}`).value = settings.clock[end];
  }
  renderMode();
  $('guide').hidden = firstLook || settings.setup_done || tab !== 'deck'; // only the deck needs all of it
  $('hub-name').textContent = settings.hub.name || settings.hub.host || 'No Google display chosen';
  $('show').hidden = !settings.hub.host;
  $('show').textContent = settings.show ? 'Stop showing' : `Show the ${settings.mode}`;
  $('show').classList.toggle('primary', !settings.show);
  for (const button of $('hubs').children) {
    const { host, id } = settings.hub;
    button.setAttribute('aria-pressed', id ? button.dataset.id === id : button.dataset.host === host);
  }
}

// ---- deck, display or panel

function showTab(name) {
  tab = name;
  for (const each of TABS) $(`tab-${each}`).setAttribute('aria-selected', each === name);
  for (const part of document.querySelectorAll('[data-tab]')) part.hidden = part.dataset.tab !== name;
  if (name === 'display') listMonitors();
  if (name === 'panel') lookForPhoneBox();
  render();
}

// What the screen shows or could show, and the button that changes it. Each tab offers its own.
function modeNote() {
  const isExtra = settings.display.monitor === EXTRA;
  const shown = settings.mode === tab;
  if (tab === 'deck') return { text: `The screen shows the ${settings.mode} now.`, button: 'Back to the deck', to: 'deck' };
  // Without the Stream Deck app there is no deck to go back to.
  const back = hasStreamDeck ? 'Back to the deck' : '';
  if (tab === 'panel') {
    if (shown) return { text: 'The screen shows the panel now.', button: back, to: 'deck' };
    return { text: 'Turn the screen into a desk panel: clock, weather, music, how busy your PC is, and buttons of your own.', button: 'Show the panel', to: 'panel' };
  }
  if (!shown) {
    if (isExtra) return { text: 'Use the screen as an extra monitor.', button: 'Extend my desktop', to: 'display' };
    return { text: 'Show your Windows desktop on the screen.', button: 'Show my desktop', to: 'display' };
  }
  let text = isExtra ? 'The screen is an extra monitor now. Drag windows onto it.' : 'The screen shows your Windows desktop now.';
  if (isExtra && extra !== 'ready') text = 'The extra monitor is missing. Add it again, or choose another screen.';
  return { text, button: back, to: 'deck' };
}

function renderMode() {
  const isExtra = settings.display.monitor === EXTRA;
  $('mode').hidden = tab === 'deck' && settings.mode === 'deck';
  const { text, button: label, to } = modeNote();
  $('mode-text').textContent = text;
  $('mode-button').textContent = label;
  $('mode-button').hidden = !label;
  $('mode-button').dataset.to = to;
  $('mode-button').classList.toggle('primary', tab !== 'deck' && to !== 'deck');
  $('panel-buttons').checked = settings.panel.button;
  $('panel-zoom').value = settings.panel.zoom;
  const { monitor, touch, quality, button } = settings.display;
  $('touch').checked = touch;
  $('switch-button').checked = button;
  $('quality').value = quality;
  const radios = [...document.getElementsByName('monitor')];
  const chosen = radios.find((radio) => radio.value === monitor) || (isExtra ? null : radios[0]); // the main one is first
  if (chosen) chosen.checked = true;
}

const EXTRA = 'virtual';
const EXTRA_TEXT = {
  none: 'These show a copy. To extend your desktop onto the screen, add an extra monitor. Windows asks for your permission once.',
  ready: 'It is there only while a display shows it. After that, its windows move back to your other screens.',
  other: 'These show a copy. Another program has installed a virtual monitor of the kind HubMods uses, so HubMods cannot add its own.',
};
let extra = 'none'; // or 'ready', or 'other' for one that another program installed

function monitorRow(device, name, about) {
  const row = document.createElement('label');
  const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'monitor', value: device });
  radio.addEventListener('change', () => changeDisplay({ monitor: device }));
  row.append(radio, name, Object.assign(document.createElement('small'), { textContent: about }));
  return row;
}

async function listMonitors() {
  const found = await api.monitors();
  extra = found.extra;
  const rows = found.monitors.map(({ device, width, height, main }, index) =>
    monitorRow(device, `Screen ${index + 1}${main ? ' (main)' : ''}`, `Copy, ${width} × ${height}`));
  if (extra === 'ready') rows.push(monitorRow(EXTRA, 'Extra monitor', 'Extends your desktop'));
  $('monitors').replaceChildren(...rows);
  $('extra-text').textContent = EXTRA_TEXT[extra];
  $('add-extra').hidden = extra !== 'none';
  $('extra-tools').hidden = extra !== 'ready';
  renderMode();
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

// ---- the panel

const PHONEBOX = {
  missing: {
    text: 'The panel is drawn by PhoneBox, a free program by another maker. Install it once. You can skip everything about phones in it.',
    button: 'Get PhoneBox',
    act: () => api.get_phonebox(),
  },
  stopped: { text: 'PhoneBox draws the panel. It is installed, but not running.', button: 'Start PhoneBox', act: startPhoneBox },
  running: { text: 'PhoneBox draws the panel. It is running.', button: 'Choose what it shows', act: () => api.set_up_panel() },
  clash: {
    text: 'PhoneBox uses the same port on this PC as HubMods. It needs a restart to get one of its own.',
    button: 'Restart PhoneBox',
    act: startPhoneBox,
  },
};
let phonebox = 'missing';
let starting = false;

async function lookForPhoneBox() {
  const found = await api.panel();
  if (found !== phonebox && !starting) $('phonebox-problem').textContent = '';
  phonebox = found;
  drawPhoneBox();
}

function drawPhoneBox() {
  if (starting) return;
  const { text, button } = PHONEBOX[phonebox];
  $('phonebox-text').textContent = text;
  $('phonebox-button').textContent = button;
  $('phonebox-button').hidden = false;
  $('phonebox-button').classList.toggle('primary', phonebox !== 'running');
}

async function startPhoneBox() {
  starting = true;
  $('phonebox-button').disabled = true;
  $('phonebox-button').textContent = 'Starting…';
  $('phonebox-problem').textContent = '';
  try {
    $('phonebox-problem').textContent = await api.start_phonebox();
  } finally {
    starting = false;
    $('phonebox-button').disabled = false;
    phonebox = await api.panel();
    drawPhoneBox();
  }
}

const changeDisplay = (part) => change({ display: { ...settings.display, ...part } });

function setLink(id, kind, text) {
  $(id).className = kind;
  $(id).querySelector('span').textContent = text;
}

function renderStatus({ status, problem, autostart }) {
  $('problem').hidden = !problem;
  $('problem').textContent = problem;
  $('hub-text').textContent = status.hub === 'other' && status.hub_app
    ? `Shows ${status.hub_app}. The ${settings.mode} comes back when that ends.`
    : HUB_TEXT[status.hub];
  setLink('app-link', status.app ? 'good' : '', status.app ? 'Connected' : 'Not connected yet. It looks for the deck every 30 seconds.');
  if (status.relay_problem) setLink('relay-link', 'bad', status.relay_problem);
  else setLink('relay-link', status.address ? 'good' : '', status.address ? `Running at ${status.address}` : 'Starting…');
  $('pair').hidden = tab !== 'deck' || status.app || !status.address || !settings.setup_done;
  $('address').textContent = status.address;
  $('autostart').checked = autostart;
  renderScreens(status.screens);
  if (status.ready && !$('preview').src) $('preview').src = PREVIEW;
}

// ---- other screens

let screensDrawn = '';

function renderScreens(screens) {
  // Drawn only when something changed, so that a button is not replaced under the mouse.
  const now = JSON.stringify(screens);
  if (now === screensDrawn) return;
  screensDrawn = now;
  $('screen-address').textContent = screens.address;
  const button = (text, act) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', act);
    return element;
  };
  const text = (tag, content) => Object.assign(document.createElement(tag), { textContent: content });
  $('joining').replaceChildren(...screens.waiting.map(({ code, name }) => {
    const row = document.createElement('div');
    const question = text('p', `${name} wants to be a screen of HubMods. Allow it only if it shows this number: `);
    const allow = button('Allow', () => api.allow_screen(code, true));
    question.append(text('b', code));
    allow.className = 'primary';
    row.append(question, allow, button('Refuse', () => api.allow_screen(code, false)));
    return row;
  }));
  $('screens').replaceChildren(...screens.known.map(({ id, name, here }) => {
    const row = document.createElement('div');
    row.append(text('span', name), text('small', here ? `Shows your ${settings.mode}` : 'Not connected'), button('Remove', () => api.forget_screen(id)));
    return row;
  }));
}

// ---- the guide for the first start

const RUNNING = ['showing', 'other'];

function setStep(id, done, text, button) {
  const step = $(id);
  step.classList.toggle('done', done);
  step.querySelector('p').textContent = text;
  step.querySelector('button').hidden = !button;
}

function renderGuide({ status, stream_deck: hasApp }) {
  const other = status.screens.known.find(({ here }) => here);
  const hubDone = Boolean(other) || (Boolean(settings.hub.host) && (RUNNING.includes(status.hub) || !settings.show));
  const steps = [hasApp, hubDone, Boolean(status.address), status.app];
  const ready = steps.every(Boolean);
  if (firstLook && ready && !settings.setup_done) change({ setup_done: true }); // set up before there was a guide
  firstLook = false;
  render(); // it may be the first time that the guide can be seen
  if (settings.setup_done) return;

  setStep('step-app', hasApp, hasApp ? 'Installed' : 'Install the free app from Elgato. You do not need a Stream Deck.', !hasApp);

  let hub = HUB_TEXT[status.hub];
  if (!settings.hub.host) hub = `Google display: choose it on the right. Echo Show or tablet: open ${status.screens.address} in its browser. Both must be on the same network as this PC.`;
  else if (status.hub_slow) hub = 'The display cannot load the deck. Allow HubMods in Windows Firewall, for private and public networks.';
  if (other && !settings.hub.host) hub = `${other.name}: shows your deck.`;
  setStep('step-hub', hubDone, settings.hub.host ? `${settings.hub.name}: ${hub}` : hub, !settings.hub.host && !other);

  let wsl = hasApp || settings.mode === 'deck' ? 'Starting…' : 'Finish the first step.';
  if (status.address) wsl = 'Ready';
  else if (status.wsl_missing) {
    wsl = 'Stream Deck only accepts decks outside this PC, so HubMods uses this free part of Windows. '
      + 'A terminal opens. Choose any name and password when it asks, restart the PC, then open HubMods again.';
  } else if (status.relay_problem) wsl = status.relay_problem;
  setStep('step-wsl', Boolean(status.address), wsl, status.wsl_missing);

  let add = 'Finish the step above first.';
  if (status.app) add = 'Connected';
  else if (status.address) add = `Click the device name at the top left, choose Add Network Device, pick HubMods and click Pair Device. If it is not in the list, turn on Add Manually and enter ${status.address}`;
  setStep('step-add', status.app, add, !status.app && Boolean(status.address));

  $('finish').textContent = ready ? 'Finish' : 'Hide this guide';
  $('finish').classList.toggle('primary', ready);
}

async function copyAddress(button) {
  const label = button.textContent;
  await navigator.clipboard.writeText($('address').textContent);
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

  for (const name of TABS) $(`tab-${name}`).addEventListener('click', () => showTab(name));
  $('mode-button').addEventListener('click', () => change({ mode: $('mode-button').dataset.to }));
  $('phonebox-button').addEventListener('click', () => PHONEBOX[phonebox].act());
  const changePanel = (part) => change({ panel: { ...settings.panel, ...part } });
  $('panel-buttons').addEventListener('change', () => changePanel({ button: $('panel-buttons').checked }));
  $('panel-zoom').addEventListener('change', () => changePanel({ zoom: Number($('panel-zoom').value) }));
  $('add-extra').addEventListener('click', async () => {
    if (await changeExtra($('add-extra'), () => api.add_screen(), 'Adding…')) changeDisplay({ monitor: EXTRA });
  });
  $('remove-extra').addEventListener('click', () => changeExtra($('remove-extra'), () => api.remove_screen(), 'Removing…'));
  $('arrange').addEventListener('click', () => api.arrange_screens());
  $('touch').addEventListener('change', () => changeDisplay({ touch: $('touch').checked }));
  $('switch-button').addEventListener('change', () => changeDisplay({ button: $('switch-button').checked }));
  $('quality').addEventListener('change', () => changeDisplay({ quality: Number($('quality').value) }));

  $('show').addEventListener('click', () => change({ show: !settings.show }));
  $('search').addEventListener('click', search);
  $('choose-apps').addEventListener('click', chooseOrAddApps);
  for (const id of ['copy', 'step-copy']) $(id).addEventListener('click', () => copyAddress($(id)));
  $('get-app').addEventListener('click', () => api.get_stream_deck());
  $('step-search').addEventListener('click', search);
  $('install-wsl').addEventListener('click', () => api.install_wsl());
  $('finish').addEventListener('click', () => change({ setup_done: true }));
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
      button.dataset.id = hub.id;
      model.textContent = hub.model;
      button.append(hub.name, model);
      button.addEventListener('click', () => change({ hub: { host: hub.host, name: hub.name, id: hub.id }, show: true }));
      return button;
    }));
    $('search-text').textContent = hubs.length ? '' : 'Nothing found. Check that the display is on the same network as this PC.';
    render();
  } catch (error) {
    $('search-text').textContent = 'The search did not work. Try again.';
    console.error(error);
  } finally {
    $('search').disabled = false;
  }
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

async function poll() {
  try {
    if (tab === 'panel') lookForPhoneBox();
    const state = await api.state();
    hasStreamDeck = state.stream_deck;
    if (!changing) {
      settings = state.settings;
      render();
      renderStatus(state);
      renderGuide(state);
    }
  } finally {
    setTimeout(poll, 1000);
  }
}

async function start() {
  api = window.pywebview.api;
  const state = await api.state();
  settings = state.settings;
  hasStreamDeck = state.stream_deck;
  connectControls();
  showTab(settings.mode);
  poll();
  if (!settings.hub.host) search();
}

if (window.pywebview) start();
else window.addEventListener('pywebviewready', start, { once: true });
