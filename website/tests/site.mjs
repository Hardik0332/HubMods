// Serves the built site (out/) and opens it in a hidden browser, in light mode or with `dark`.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { chromium } from 'playwright-core';
import { chapters } from '../experience/chapters.ts';
import { restOf, spans } from '../experience/journey.ts';

export { chapters, restOf, spans };
const ROOT = process.env.HUBMODS_OUT ? path.resolve(process.env.HUBMODS_OUT) : path.resolve(import.meta.dirname, '../out'); // another build, to compare
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon' };
/** host: where it can be reached. By default only on this PC. */
export async function serve(port = 0, host = '127.0.0.1', hear = null) {
  const server = http.createServer((ask, answer) => {
    // hear: the page tells this PC how smoothly it runs on the other device (tests/hear.js). Only for trying it at home.
    if (hear && ask.url === '/hear' && ask.method === 'POST') {
      let text = '';
      ask.on('data', (part) => { text += part; if (text.length > 20000) ask.destroy(); });
      ask.on('end', () => { answer.writeHead(204).end(); try { hear(JSON.parse(text)); } catch { /* not ours */ } });
      return;
    }
    let file;
    try { file = path.join(ROOT, decodeURIComponent(new URL(ask.url, 'http://x').pathname)); } catch { answer.writeHead(400); return answer.end(); } // not an address
    if (file.endsWith(path.sep) || file === ROOT) file = path.join(file, 'index.html');
    if (fs.existsSync(`${file}.html`)) file += '.html'; // /terms, as Cloudflare Pages does
    if (!file.startsWith(ROOT + path.sep) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) { answer.writeHead(404, { 'content-type': 'text/html' }); return fs.createReadStream(path.join(ROOT, '404.html')).pipe(answer); }
    answer.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    answer.setHeader('cache-control', 'no-cache'); // always the newest build
    if (hear && file.endsWith('.html') && !file.startsWith(path.join(ROOT, 'try'))) return answer.end(fs.readFileSync(file, 'utf8').replace('</body>', `<script>${fs.readFileSync(path.join(import.meta.dirname, 'hear.js'), 'utf8')}</script></body>`));
    // Texts are sent smaller, as every real host does.
    if (!/\.(html|js|css|json|txt)$/.test(file)) return fs.createReadStream(file).pipe(answer);
    answer.setHeader('content-encoding', 'gzip');
    fs.createReadStream(file).pipe(zlib.createGzip()).pipe(answer);
  });
  await new Promise((done) => server.listen(port, host, done));
  return { address: `http://${host}:${server.address().port}/`, close: () => server.close() };
}
/** HUBMODS_CARD=weak: uses the graphics part of the processor, so that a game on the real card is not disturbed. */
export async function open(address, { width = 1440, height = 900, scale = 1, touch = false, dark = false, more = [], ...context } = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...(process.env.HUBMODS_CARD === 'weak' ? ['--force_low_power_gpu', '--disable-direct-composition'] : []), ...more] });
  const tab = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: scale, hasTouch: touch, isMobile: touch, colorScheme: dark ? 'dark' : 'light', ...context })).newPage();
  tab.setDefaultTimeout(20000);
  const errors = [];
  tab.on('pageerror', (error) => errors.push(error.message));
  tab.on('console', (line) => { if (['error', 'warning'].includes(line.type())) errors.push(line.text().slice(0, 240)); });
  await tab.goto(address);
  return { browser, tab, errors };
}
/** Loads everything, also the pictures that otherwise come only when somebody moves towards them, and waits until both screens are on. */
export const settled = async (tab) => { await tab.waitForSelector('html[data-asks]', { state: 'attached' }); await tab.evaluate(() => dispatchEvent(new Event('hubmods-load-all'))); await tab.waitForSelector('html[data-awake=yes][data-pictures=all][data-row]', { state: 'attached' }); await tab.waitForTimeout(150); };
/** No wind: leaves, dust and steam stand still, so that two pictures of the same place can be compared. */
export const calmAir = (tab) => tab.evaluate(() => { document.documentElement.dataset.air = 'still'; });
export const place = (tab, progress) => tab.evaluate((p) => { const film = document.getElementById('film'); scrollTo(0, film.offsetTop + p * (film.offsetHeight - innerHeight)); }, progress);
