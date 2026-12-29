// The made-up PC behind the window of the app, on the website only: it answers everything that rust/src/api.rs
// answers in the real app. Nothing leaves this page, nothing is kept, and nothing on the visitor's PC is touched.
'use strict';

(() => {
  const VERSION = 'VERSION'; // make.mjs writes it here
  const first = new URLSearchParams(location.search).has('first'); // as after the installation
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
  const DESK = { host: '192.168.1.30', name: 'Desk display', id: 'desk' };
  const FOUND = [{ ...DESK, model: 'Google Nest Hub' }, { host: '192.168.1.31', name: 'Kitchen display', id: 'kitchen', model: 'Google Nest Hub Max' }];

  let settings = {
    layout: 'xl', custom: [6, 3], gap: 12, radius: 14, background: '#000000',
    clock: { when: first ? 'never' : 'night', after: 5, from: '23:00', to: '07:00' },
    hub: first ? { host: '', name: '', id: '' } : DESK, show: true, mode: 'deck',
    display: { monitor: first ? '' : 'virtual', touch: true, quality: 70, button: !first },
    panel: { button: !first, zoom: 125, direct: true }, dashhub: { button: !first },
    look_for_updates: true, setup_done: !first,
  };
  let hub = first ? 'none' : 'showing';
  let extra = first ? 'none' : 'ready';
  let streamDeck = !first;
  let linux = !first;
  let connected = !first; // the Stream Deck app has the deck
  let autostart = !first;
  let twelve = false;
  let allowed = !first;
  const began = Date.now() - (first ? 0 : 7.4e6);
  const waiting = [];
  let known = [];
  /** The programs by other makers. */
  const programs = {
    PhoneBox: { state: first ? 'missing' : 'running', getting: null, installed: '0.13.7', newest: null, next: '0.13.8' },
    DashHub: { state: first ? 'missing' : 'running', getting: null, installed: '0.5.6', newest: null, next: null },
  };
  const APPS = { Chrome: 'browser', 'VS Code': 'code', Word: 'document' };
  const withKeys = first ? {} : { xl: ['VS Code'] }; // by deck: each has profiles of its own
  const deckOf = () => (settings.layout === 'custom' ? 'xl' : settings.layout);
  let app = 'code'; // what is in front on this PC, so what the keys are for

  // ---- for the display in the window (interface/Screen.tsx), and for the page around it (components/TryApp.tsx)

  const listeners = new Set();
  const make = () => ({ settings, app, connected, twelve, touch: settings.display.touch, phonebox: programs.PhoneBox.state, dashhub: programs.DashHub.state });
  let shown = make();
  const tell = () => { shown = make(); listeners.forEach((each) => each()); };
  /** The window asks once a second. What was pressed outside of it, it hears at once (ui/app.js). */
  const refresh = () => {
    if (typeof take === 'function') take(structuredClone(answers.state()));
    if (typeof lookAtUpdates === 'function') lookAtUpdates();
    if (typeof lookForPhoneBox === 'function') lookForPhoneBox();
  };
  const pc = window.pc = {
    get: () => shown,
    listen: (each) => { listeners.add(each); return () => listeners.delete(each); },
    /** A key opened another app. */
    open: (name) => { app = name; tell(); },
    /** A small button at the edge of the display. The window follows here, so that nothing covers the display. */
    go: (mode) => { change({ mode }); refresh(); document.getElementById(`tab-${mode}`).click(); },
    twelve: (yes) => { twelve = yes; tell(); refresh(); },
    say: (text) => pc.page?.say(text),
    /** The page around the window: { say, close, small, sound }. */
    page: null,
    // What only happens now and then can be tried too.
    tablet: () => {
      if (known.length + waiting.length) return pc.say(waiting.length ? 'It still waits for your answer, at the top of the window.' : 'The tablet is already allowed. You find it in Settings.');
      waiting.push({ code: String(1000 + Math.floor(Math.random() * 9000)), name: 'Android tablet' });
      refresh();
      pc.say('A tablet opened the address of HubMods. Allow it at the top of the window.');
    },
    news: () => {
      const box = programs.PhoneBox;
      if (box.installed === box.next || box.state === 'missing') return pc.say('Everything is up to date.');
      box.newest = box.next;
      refresh();
      pc.say('PhoneBox has a new version. See the top of the window.');
    },
  };

  // ---- the display

  let steps = 0;
  /** It takes a moment until a display shows something, as in reality. */
  async function openOnHub() {
    const turn = ++steps;
    for (const [state, ms] of [['connecting', 700], ['opening', 1100], ['showing', 0]]) {
      if (turn !== steps) return;
      hub = state;
      await wait(ms);
    }
  }
  const SAYS = {
    quality: 'Videos go to the display like this from now on. Text stays sharp.',
    touch: (yes) => (yes ? 'Now you can also use Windows on the display.' : 'Now the display only shows, and touching it does nothing.'),
    direct: (yes) => (yes ? 'The display draws the panel itself now, so swiping is smooth.' : 'HubMods sends pictures of the panel now.'),
    look_for_updates: (yes) => (yes ? 'HubMods asks GitHub for new versions twice a day.' : 'HubMods does not look for new versions any more.'),
  };
  function change(changes) {
    const before = settings;
    settings = { ...settings, ...structuredClone(changes) };
    const now = settings;
    if (now.hub.host && now.show && (now.hub.host !== before.hub.host || !before.show)) openOnHub();
    if (now.hub.host && !now.show && before.show) { steps++; hub = 'idle'; pc.say('Your display shows its own clock again.'); }
    for (const [name, is, was] of [['quality', now.display.quality, before.display.quality], ['touch', now.display.touch, before.display.touch], ['direct', now.panel.direct, before.panel.direct], ['look_for_updates', now.look_for_updates, before.look_for_updates]]) {
      if (is !== was) pc.say(typeof SAYS[name] === 'string' ? SAYS[name] : SAYS[name](is));
    }
    tell();
    return '';
  }

  // ---- programs

  async function load(name) {
    const program = programs[name];
    for (let percent = 0; percent <= 100; percent += 4) { program.getting = { step: 'loading', percent }; await wait(110); }
    program.getting = { step: 'installing' };
    await wait(1600);
    Object.assign(program, { getting: null, state: 'running' });
    tell();
  }
  async function start(name) { await wait(1200); programs[name].state = 'running'; tell(); return ''; }
  /** Pages of other makers are the real ones. */
  const visit = (address) => { window.open(address, '_blank', 'noopener'); };

  const about = (value, part = 0.03) => value * (1 + (Math.random() - 0.5) * part * 2);
  const answers = {
    state: () => ({
      settings, autostart, stream_deck: streamDeck, version: VERSION, problem: '',
      status: {
        ready: true, hub, hub_app: '', hub_slow: false, app: connected, address: linux ? '192.168.1.20' : '', relay_problem: '', wsl_missing: streamDeck && !linux,
        screens: { address: '192.168.1.20:8765', waiting, known },
      },
    }),
    change,
    search: async () => { await wait(1700); return FOUND; },
    usage: () => {
      const up = (Date.now() - began) / 1000;
      const screen = { hub: true, name: settings.hub.name, frames: 60, late: Math.round(about(3, 0.4)), memory: about(41e6), stored: 210, speed: about(settings.mode === 'display' ? 310e3 : 1400, 0.3), up, fewest: 57, before: 38e6 };
      const others = known.map(({ name }) => ({ ...screen, hub: false, name, memory: null, up: 60, fewest: null }));
      return { pc: { own: about(16e6), browser: about(96e6), phonebox: programs.PhoneBox.state === 'running' ? about(120e6) : 0, processor: about(0.3, 0.6), storage: 2.1e6 }, screens: [...(hub === 'showing' ? [screen] : []), ...others], uptime: 9.3e5 };
    },
    app_keys: async () => { await wait(500); const done = withKeys[deckOf()] ?? []; return { apps: Object.keys(APPS).map((name) => ({ name, state: done.includes(name) ? 'done' : 'new' })), problem: '' }; },
    add_app_keys: async (name) => {
      await wait(1100);
      (withKeys[deckOf()] ??= []).push(name);
      pc.open(APPS[name]);
      pc.say(`${name} is in front on your PC now, so the display shows its keys.`);
      return '';
    },
    monitors: () => ({ extra, monitors: [{ device: 'one', width: 3440, height: 1440, main: true }] }),
    add_screen: async () => { pc.say('Windows asks for your permission here, once.'); await wait(2200); extra = 'ready'; return ''; },
    remove_screen: async () => {
      await wait(1300);
      extra = 'none';
      if (settings.display.monitor === 'virtual') change({ display: { ...settings.display, monitor: '' }, mode: 'deck' });
      return '';
    },
    arrange_screens: () => pc.say('The display settings of Windows open here. There you put the new monitor where your display stands.'),
    panel: () => ({ state: programs.PhoneBox.state, getting: programs.PhoneBox.getting, counts_to_12: twelve }),
    count_to_12: async (yes) => { await wait(200); twelve = yes; tell(); return ''; },
    install_phonebox: async () => { await load('PhoneBox'); return ''; },
    start_phonebox: () => start('PhoneBox'),
    get_phonebox: () => visit('https://github.com/ersinkoc/phonebox/releases/latest'),
    set_up_panel: () => pc.say('PhoneBox opens here. In it, you choose the pages and buttons of the panel.'),
    dashhub: () => ({ state: programs.DashHub.state, getting: programs.DashHub.getting, allowed }),
    install_dashhub: async () => { await load('DashHub'); return ''; },
    start_dashhub: () => start('DashHub'),
    get_dashhub: () => visit('https://github.com/alexistb2904/DashHub/releases/latest'),
    set_up_dashhub: () => { pc.say(allowed ? 'DashHub opens here. In it, you choose the pages, widgets and themes.' : 'DashHub opens here, and you allow your display in it. Now it is allowed.'); allowed = true; tell(); },
    updates: () => [
      { name: 'HubMods', installed: VERSION, newest: null, known: true, getting: null },
      ...Object.entries(programs).filter(([, { state }]) => state !== 'missing').map(([name, { installed, newest, getting }]) => ({ name, installed, newest, known: true, getting })),
    ],
    look_for_updates: async () => { await wait(1300); const box = programs.PhoneBox; if (box.state !== 'missing' && box.installed !== box.next) box.newest = box.next; return ''; },
    update: async (name) => { const program = programs[name]; await load(name); Object.assign(program, { installed: program.newest, newest: null }); pc.say(`${name} is up to date now.`); return ''; },
    about_update: () => visit('https://github.com/ersinkoc/phonebox/releases'),
    allow_screen: (code, yes) => {
      const at = waiting.findIndex((each) => each.code === code);
      if (at < 0) return;
      const [{ name }] = waiting.splice(at, 1);
      if (yes) known = [{ id: code, name, here: true }];
      pc.say(yes ? 'The tablet shows the same as your display now.' : 'The tablet cannot use HubMods.');
    },
    forget_screen: (id) => { known = known.filter((each) => each.id !== id); },
    set_autostart: (yes) => { autostart = yes; pc.say(yes ? 'HubMods starts together with Windows.' : 'HubMods only starts when you open it.'); },
    get_stream_deck: async () => { pc.say('The page of Elgato opens here. Let us say the app is installed now.'); await wait(1400); streamDeck = true; },
    install_wsl: async () => {
      pc.say('Windows installs Linux here, and starts anew once. Let us say that is done.');
      await wait(2200);
      linux = true;
      await wait(7000); // time to read the last step
      connected = true;
      tell();
      pc.say('You added the deck in the Stream Deck app, and it is connected.');
    },
    open_log: () => pc.say('The log opens here. It says what HubMods did, in case something does not work.'),
    quit: () => pc.page?.close(true),
  };
  // As the real one, it answers later, with a copy. What it does not know has no answer.
  window.pywebview = { api: new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : async (...words) => { const answer = await answers[name]?.(...words); return answer === undefined ? null : structuredClone(answer); }) }) };

  // Without https, browsers do not let a page copy like this.
  if (!navigator.clipboard) {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { const field = Object.assign(document.createElement('textarea'), { value: text }); document.body.append(field); field.select(); document.execCommand('copy'); field.remove(); } } });
  }
  addEventListener('keydown', (event) => { if (event.key === 'Escape') pc.page?.small(); });
})();
