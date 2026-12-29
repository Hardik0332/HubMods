// The real app for the page below the film: node tests/window.mjs
//   public/app/window-*.webp   its window, from its own files in ../ui, with sample settings. Nothing of an
//                              installed HubMods is asked or changed: its address on this PC is never called
//   workshop/out/app.png       the same window for the monitor in the 3D scene, with the keys that the hub shows there
//   workshop/out/site.png      a part of this website, for the browser on that monitor
//   public/app/deck.mp4        its page on the display, made smaller from the recording in reference/
// With `monitor` behind it, only the two for the monitor, and with `windows` only the pictures of the window.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { open, serve } from './site.mjs';

const UI = path.resolve('../ui');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.ico': 'image/x-icon' };
const data = async (file, width) => `data:image/png;base64,${(await sharp(file).resize(width).png().toBuffer()).toString('base64')}`;
const version = fs.readFileSync('../rust/Cargo.toml', 'utf8').match(/^version = "([^"]+)"/m)[1];
/** What the preview in the window shows: recordings of the real pages, and for Display a sample desktop. */
const SHOWN = { deck: 'reference/deck-vscode.png', display: 'public/textures/hub-display.webp', panel: 'reference/panel-home.png', dashhub: 'reference/dashhub.png', settings: 'reference/dashhub.png' }; // the last two are the public demos of PhoneBox and DashHub
const updates = ['HubMods', 'PhoneBox', 'DashHub'].map((name, i) => ({ name, installed: [version, '0.13.7', '0.5.6'][i], newest: i === 1 ? '0.13.8' : null, known: true, getting: null }));
const state = (mode) => ({
  settings: { hub: { host: '192.168.1.30', name: 'Desk display', id: '' }, mode: mode === 'settings' ? 'dashhub' : mode, show: true, layout: 'xl', custom: [6, 3], gap: 12, radius: 14, background: '#000000', clock: { when: 'night', after: 5, from: '23:00', to: '07:00' }, display: { monitor: 'virtual', touch: true, quality: 85, button: true }, panel: { zoom: 125, button: true, direct: true }, dashhub: { button: true }, look_for_updates: true, setup_done: true },
  status: { ready: true, hub: 'showing', hub_app: '', hub_slow: false, app: true, address: '192.168.1.20', relay_problem: '', wsl_missing: false, screens: { address: '192.168.1.20:8765', waiting: [], known: [] } },
  problem: '', autostart: true, stream_deck: true, version,
});
fs.mkdirSync('public/app', { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function windowOf(mode, shown = SHOWN[mode], to = `public/app/window-${mode}.webp`) {
  const tab = await (await browser.newContext({ viewport: { width: 1080, height: 700 }, deviceScaleFactor: 2, colorScheme: 'dark' })).newPage();
  tab.on('pageerror', (error) => console.log(mode, error.message));
  await tab.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const file = path.join(UI, url.pathname);
    if (url.host === '127.0.0.1:8765') return route.fulfill({ contentType: 'text/html', body: '' });
    if (url.host !== 'hubmods.window' || !file.startsWith(UI) || !fs.existsSync(file)) return route.abort();
    return route.fulfill({ contentType: TYPES[path.extname(file)], body: fs.readFileSync(file) });
  });
  await tab.addInitScript(([known, updates]) => {
    const answers = { state: known, monitors: { extra: 'ready', monitors: [{ device: 'one', width: 3440, height: 1440, main: true }] }, panel: { state: 'running', counts_to_12: false }, dashhub: { state: 'running', getting: null, allowed: true }, updates, usage: { pc: { own: 16e6, browser: 0, phonebox: 0, processor: 0.2, storage: 2e6 }, screens: [], uptime: null }, app_keys: { apps: [], problem: '' }, search: [] };
    if (window.top === window) window.pywebview = { api: new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : async () => structuredClone(answers[name] ?? '')) }) };
  }, [state(mode), mode === 'settings' ? updates : []]);
  await tab.goto('http://hubmods.window/index.html');
  if (mode === 'settings') await tab.click('#tab-settings');
  await tab.waitForTimeout(1200);
  tab.removeAllListeners('pageerror'); // from here on it is only a picture, and the app misses its preview
  await tab.evaluate((from) => { const picture = Object.assign(new Image(), { src: from }); picture.style = 'position:absolute;inset:0;width:100%;height:100%'; document.getElementById('preview').replaceWith(picture); return picture.decode(); }, await data(shown, 1400));
  const inside = await tab.screenshot();
  // The frame that Windows puts around it, with the app's own icon.
  await tab.setContent(`<body style="margin:0;width:1080px;height:32px;background:#1f2228;color:#eceae5;font:12px 'Segoe UI';display:flex;align-items:center;gap:9px;padding:0 10px;box-sizing:border-box"><img src="data:image/x-icon;base64,${fs.readFileSync(path.join(UI, 'icon.ico')).toString('base64')}" width="16" height="16">HubMods<svg style="margin-left:auto" width="114" height="12" viewBox="0 0 114 12" fill="none" stroke="#c3c5ca"><path d="M0 6h10M50.500 1.500h9v9h-9zM100 1l10 10m0-10-10 10"/></svg></body>`);
  await tab.waitForTimeout(200);
  const bar = await tab.screenshot({ clip: { x: 0, y: 0, width: 1080, height: 32 } });
  const made = sharp({ create: { width: 2160, height: 1464, channels: 3, background: '#16181c' } }).composite([{ input: bar, left: 0, top: 0 }, { input: inside, left: 0, top: 64 }]);
  const { size } = await (to.endsWith('.png') ? made.png() : made.webp({ quality: 86 })).toFile(to);
  console.log(to, Math.round(size / 1024), 'KB');
}

/** Plays the recording once and writes it down again, smaller. */
async function clip() {
  const server = http.createServer((ask, answer) => { if (ask.url === '/v') return fs.createReadStream('reference/deck.webm').pipe(answer); answer.setHeader('content-type', 'text/html'); answer.end('<body></body>'); });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const tab = await browser.newPage();
  await tab.goto(`http://127.0.0.1:${server.address().port}/`);
  const made = await tab.evaluate(async () => {
    const video = Object.assign(document.createElement('video'), { muted: true, src: URL.createObjectURL(await (await fetch('/v')).blob()) });
    await new Promise((done) => { video.onloadeddata = done; });
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 750 });
    const pen = canvas.getContext('2d');
    pen.imageSmoothingQuality = 'high';
    const draw = () => { pen.drawImage(video, 0, 0, 1280, 750); };
    draw();
    const type = 'video/mp4;codecs=avc1.640028';
    if (!MediaRecorder.isTypeSupported(type)) throw new Error('no H.264 here');
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: 1.6e6 });
    const parts = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    const end = new Promise((done) => { recorder.onstop = done; });
    recorder.start();
    const each = () => { draw(); if (!video.ended) video.requestVideoFrameCallback(each); };
    video.requestVideoFrameCallback(each);
    await video.play();
    await new Promise((done) => { video.onended = done; });
    recorder.stop();
    await end;
    const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 30000) text += String.fromCharCode(...bytes.subarray(i, i + 30000));
    return btoa(text);
  });
  fs.writeFileSync('public/app/deck.mp4', Buffer.from(made, 'base64'));
  const { size } = await sharp('reference/deck-chrome.png').resize(1280).webp({ quality: 84 }).toFile('public/app/deck.webp');
  console.log('deck.mp4', Math.round(fs.statSync('public/app/deck.mp4').size / 1024), 'KB, its first picture', Math.round(size / 1024), 'KB');
  server.close();
}
/** A part of this website, for the browser on the monitor. Needs a finished build. */
async function website() {
  const site = await serve();
  const { browser: other, tab } = await open(site.address, { width: 1720, height: 634, scale: 2, dark: true, reducedMotion: 'reduce' });
  await tab.addStyleTag({ content: 'header, #film { display: none !important; }' });
  await tab.evaluate(async () => { document.getElementById('screens').scrollIntoView(); scrollBy(0, 24); await new Promise((done) => setTimeout(done, 900)); });
  await tab.screenshot({ path: 'workshop/out/site.png' });
  await other.close();
  site.close();
}
const windows = () => Promise.all(Object.keys(SHOWN).map((mode) => windowOf(mode)));
const forMonitor = () => Promise.all([windowOf('deck', 'public/textures/hub-deck-browser.webp', 'workshop/out/app.png'), website()]);
const wanted = process.argv[2];
await (wanted === 'windows' ? windows() : wanted === 'monitor' ? forMonitor() : Promise.all([forMonitor(), windows(), clip()]));
await browser.close();
