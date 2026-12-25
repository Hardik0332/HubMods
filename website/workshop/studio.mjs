// Serves the website folder and opens a hidden browser on it.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve(import.meta.dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.css': 'text/css' };

export async function studio(page = '/workshop/look.html', size = { width: 1400, height: 900 }, more = []) {
  const server = http.createServer((ask, answer) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(ask.url, 'http://x').pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return answer.writeHead(404).end();
    answer.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    fs.createReadStream(file).pipe(answer);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', ...more] });
  const tab = await browser.newPage({ viewport: size });
  tab.setDefaultTimeout(30000);
  tab.on('pageerror', (error) => console.error('page:', error.message));
  tab.on('console', (line) => { if (['error', 'warning'].includes(line.type()) && !/404|normalized normal|Merged metalness/.test(line.text())) console.error('page:', line.text().slice(0, 300)); });
  await tab.goto(`http://127.0.0.1:${server.address().port}${page}`);
  await tab.waitForFunction(() => window.ready);
  return { tab, close: async () => { await browser.close(); server.close(); } };
}
