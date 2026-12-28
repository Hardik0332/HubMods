// Compares two builds point for point, in every chapter: node tests/same.mjs <folder of the other out/> [phone] [dark] [step-1]
// The wind stands still for it. Saves the largest differences as tests/shots/same.png.
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import sharp from 'sharp';
import { calmAir, chapters, open, place, restOf, serve, settled } from './site.mjs';
const words = process.argv.slice(2); const phone = words.includes('phone'); const step = words.find((e) => /^step/.test(e));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const other = http.createServer((ask, answer) => { let file = path.join(words[0], new URL(ask.url, 'http://x').pathname); if (file.endsWith(path.sep)) file += 'index.html'; if (!fs.existsSync(file)) { answer.writeHead(404); return answer.end(); } answer.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream'); fs.createReadStream(file).pipe(answer); });
await new Promise((done) => other.listen(0, '127.0.0.1', done));
const site = await serve();
const shoot = async (address, mine) => {
  const { browser, tab } = await open(address, { ...(phone ? { width: 390, height: 844, scale: 3, touch: true } : { width: 1440, height: 900 }), dark: words.includes('dark') });
  await settled(tab); await calmAir(tab);
  if (step && mine) { await tab.evaluate((detail) => dispatchEvent(new CustomEvent('hubmods-step', { detail })), Number(step.slice(4))); }
  await tab.addStyleTag({ content: 'body *:not(canvas):not(:has(canvas)) { visibility: hidden !important } canvas { visibility: visible !important }' });
  const all = [];
  for (let i = 0; i < chapters.length; i++) { await place(tab, restOf(i)); await tab.waitForTimeout(900); all.push(await tab.screenshot()); }
  await browser.close(); return all;
};
const [a, b] = await Promise.all([shoot(`http://127.0.0.1:${other.address().port}/`, false), shoot(site.address, true)]);
const rows = [];
for (let i = 0; i < a.length; i++) {
  const [x, y] = await Promise.all([a[i], b[i]].map((e) => sharp(e).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
  let [sum, most, seen] = [0, 0, 0]; for (let k = 0; k < x.data.length; k++) { const d = Math.abs(x.data[k] - y.data[k]); sum += d; if (d > most) most = d; if (d > 12) seen++; }
  rows.push({ i, mean: sum / x.data.length, most, seen: (100 * seen) / x.data.length });
  console.log(`${chapters[i].id}: mean ${rows.at(-1).mean.toFixed(3)} of 255, largest ${most}, clearly different ${rows.at(-1).seen.toFixed(2)} %`);
}
const worst = rows.sort((p, q) => q.seen - p.seen).slice(0, 2);
const w = phone ? 390 : 900, h = phone ? 844 : 563;
await sharp({ create: { width: w * 2 + 8, height: h * 2 + 8, channels: 3, background: '#fff' } }).composite((await Promise.all(worst.flatMap(({ i }, k) => [a[i], b[i]].map(async (e, n) => ({ input: await sharp(e).resize(w, h).png().toBuffer(), left: n * (w + 8), top: k * (h + 8) }))))) ).png().toFile('tests/shots/same.png');
other.close(); site.close(); process.exit(0);
