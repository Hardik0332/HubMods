// Photographs the hub's interface for the 3D screens, so that both are the same: node tests/pictures.mjs [phone]
// Only some of them: node tests/pictures.mjs hub-panel hub-panel-ways
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import sharp from 'sharp';
import { chromium } from 'playwright-core';

const some = process.argv.slice(2).filter((each) => each !== 'phone');
/** Smaller ones for phones, which have less memory for pictures. What the hub itself shows fills the whole
 *  width of a phone, which has about 1,100 points across: with half the size its keys would be blurred. */
async function forPhones() {
  const LARGE = /^hub-(deck|display|panel|dashhub)/;
  const all = fs.readdirSync('public/textures').filter((file) => (!some.length || some.includes(file.replace('.webp', ''))) && /^(hub|monitor|window)[a-z-]*\.webp$/.test(file) && !file.includes('-phone'));
  const sizes = await Promise.all(all.map(async (file) => { const picture = sharp(`public/textures/${file}`); const { width } = await picture.metadata(); return (await picture.resize(width * (LARGE.test(file) ? 0.75 : 0.5)).webp({ quality: 84, alphaQuality: 90, smartSubsample: true }).toFile(`public/textures/${file.replace('.webp', '-phone.webp')}`)).size; }));
  console.log(all.length, 'for phones,', Math.round(sizes.reduce((a, b) => a + b, 0) / 1024), 'KB');
}
if (process.argv[2] === 'phone') { await forPhones(); process.exit(); } // only these, from the pictures that are there

const PORT = 3217;
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--port', String(PORT)], { env: { ...process.env, PICTURES: '1' }, stdio: 'pipe' });
const address = `http://localhost:${PORT}/pictures`;
try {
  for (let i = 0; ; i++) { try { if ((await fetch(address)).ok) break; } catch { /* not yet */ } if (i > 80) throw new Error('the page does not come'); await new Promise((done) => setTimeout(done, 250)); }
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 });
  context.setDefaultTimeout(9000);
  const first = await context.newPage();
  first.on('pageerror', (error) => console.log('page:', error.message.slice(0, 300)));
  await first.goto(address, { waitUntil: 'networkidle' });
  const names = (await first.locator('#picture').getAttribute('data-names')).split(',').filter((name) => !some.length || some.includes(name));
  await Promise.all([0, 1, 2].map(async (part) => {
    const tab = await context.newPage();
    tab.on('pageerror', (error) => console.log('page:', error.message.slice(0, 400)));
    for (let i = part; i < names.length; i += 3) {
      // The first visits can meet a page that is still being made.
      for (let again = 0; ; again++) {
        await tab.goto(`${address}?name=${names[i]}`, { waitUntil: 'load' });
        if (await tab.waitForSelector('#picture > *', { timeout: 3000 }).catch(() => null)) break;
        if (again > 4) throw new Error(`no ${names[i]}: ${await tab.locator('body').innerHTML()}`.slice(0, 600));
      }
      await tab.evaluate(() => Promise.all([document.fonts.ready, ...[...document.images].map((each) => each.decode())]));
      await tab.addStyleTag({ content: 'nextjs-portal { display: none }' });
      const png = await tab.locator('#picture > *').screenshot({ omitBackground: true });
      const { size, width, height } = await sharp(png).webp({ quality: 90, alphaQuality: 90, smartSubsample: true }).toFile(`public/textures/${names[i]}.webp`);
      console.log(names[i], `${width} x ${height}`, Math.round(size / 1024), 'KB');
    }
  }));
  await browser.close();
} finally { server.kill(); }
await forPhones();
