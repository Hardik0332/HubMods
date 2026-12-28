// Photographs the moments that stand still, by day and in the evening, for browsers without 3D:
// node tests/stills.mjs. Needed after a change in the models, the light, the cameras or interface/.
import fs from 'node:fs';
import sharp from 'sharp';
import { stills } from '../experience/journey.ts';
import { chapters, open, place, serve, settled, spans } from './site.mjs';

const HIDE = 'header, #film > :not(:first-child), #film [role=status], #film picture, #hub-page { visibility: hidden !important; } #words, .z-20 { display: none !important; } .z-10 { opacity: 0 !important; }';
const site = await serve();
fs.rmSync('public/stills', { recursive: true, force: true });
fs.mkdirSync('public/stills', { recursive: true });
let [count, bytes] = [0, 0];
const keep = async (png, name) => { const { size } = await sharp(png).webp({ quality: 74, smartSubsample: true }).toFile(`public/stills/${name}.webp`); count++; bytes += size; };
await Promise.all([['wide', 1600, 1000, 1], ['tall', 430, 932, 2.5]].flatMap(([shape, width, height, scale]) => [false, true].map(async (dark) => {
  // With less motion, the 3D shows exactly these moments.
  const { browser, tab } = await open(site.address, { width, height, scale, dark, touch: shape === 'tall', reducedMotion: 'reduce' });
  await settled(tab);
  const end = `-${shape}${dark ? '-evening' : ''}`;
  await tab.evaluate(() => { document.documentElement.dataset.bare = 'yes'; });
  await tab.addStyleTag({ content: HIDE });
  await place(tab, spans[1].from + spans[1].size * 0.5); // away from the start, so that it is drawn again without the veil
  await tab.waitForTimeout(300);
  let after;
  for (const { key, progress } of stills) {
    await place(tab, progress);
    await tab.waitForTimeout(700);
    if (!key.startsWith('compare')) { await keep(await tab.screenshot(), `${key}${end}`); continue; }
    if (key === 'compare') { fs.writeFileSync(`tests/shots/before${end}.png`, await tab.screenshot()); continue; }
    // Both sides of the line, from the same place: once with the line far right, once far left.
    const line = tab.getByRole('slider');
    const move = async (way) => { await line.focus(); for (let i = 0; i < 26; i++) await tab.keyboard.press(way); await tab.waitForTimeout(500); return tab.screenshot(); };
    const before = await move('ArrowRight');
    const [w, h] = [width * scale, height * scale].map(Math.round);
    const rest = Math.round(w * 0.92);
    const edge = await sharp(`tests/shots/before${end}.png`).extract({ left: rest, top: 0, width: w - rest, height: h }).toBuffer();
    await keep(await sharp(before).composite([{ input: edge, left: rest, top: 0 }]).png().toBuffer(), `compare-before${end}`);
    after = await move('ArrowLeft');
  }
  // What the line still covers at the far left comes from where it has passed.
  await tab.emulateMedia({ reducedMotion: 'no-preference' });
  await tab.reload();
  await settled(tab);
  await tab.evaluate(() => { document.documentElement.dataset.bare = 'yes'; });
  await tab.addStyleTag({ content: HIDE });
  const { from, size } = spans[chapters.findIndex(({ id }) => id === 'compare')];
  await place(tab, from + size * 0.825);
  await tab.waitForTimeout(1500);
  const edge = await sharp(await tab.screenshot()).extract({ left: 0, top: 0, width: Math.round(width * scale * 0.08), height: Math.round(height * scale) }).toBuffer();
  await keep(await sharp(after).composite([{ input: edge, left: 0, top: 0 }]).png().toBuffer(), `compare-after${end}`);
  await browser.close();
})));
site.close();
console.log(count, 'pictures,', Math.round(bytes / 1024), 'KB, each', Math.round(bytes / count / 1024), 'KB');
