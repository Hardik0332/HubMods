// The whole journey as one picture: node tests/strip.mjs <width> <height> <pictures> [phone]
import sharp from 'sharp';
import { open, place, serve, settled } from './site.mjs';
const [width, height, count] = process.argv.slice(2, 5).map(Number);
const phone = process.argv.includes('phone');
const site = await serve();
const files = [];
await Promise.all([0, 1, 2].map(async (part) => {
  const { browser, tab } = await open(site.address, { width, height, touch: phone });
  await settled(tab);
  for (let i = part; i < count; i += 3) { await place(tab, i / (count - 1)); await tab.waitForTimeout(480); files[i] = await tab.screenshot(); }
  await browser.close();
}));
site.close();
const [across, wide] = phone ? [14, 140] : [6, 330];
const small = await Promise.all(files.map((file) => sharp(file).resize(wide).toBuffer({ resolveWithObject: true })));
const high = small[0].info.height;
await sharp({ create: { width: across * (wide + 4), height: Math.ceil(count / across) * (high + 4), channels: 3, background: '#fff' } }).composite(small.map(({ data }, i) => ({ input: data, left: (i % across) * (wide + 4), top: Math.floor(i / across) * (high + 4) }))).png().toFile(`tests/shots/strip-${width}.png`);
