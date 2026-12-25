// Photographs every chapter where it rests: node tests/shots.mjs <width> <height> [phone] [dark] [chapter:at ...]
import fs from 'node:fs';
import sharp from 'sharp';
import { chapters, open, place, restOf, serve, settled, spans } from './site.mjs';

const [width, height, ...more] = process.argv.slice(2);
const phone = more.includes('phone');
const dark = more.includes('dark');
const extra = more.filter((each) => each.includes(':')).map((each) => { const [id, at] = each.split(':'); const i = chapters.findIndex((c) => c.id === id); return [`${id}-${at}`, spans[i].from + spans[i].size * Number(at)]; });
const all = extra.length ? extra : chapters.map(({ id }, i) => [id, restOf(i)]);
const site = await serve();
fs.mkdirSync('tests/shots', { recursive: true });
const name = `${width}x${height}${dark ? '-dark' : ''}${extra.length ? '-more' : ''}`;
const files = [];
await Promise.all([0, 1].map(async (half) => {
  const { browser, tab, errors } = await open(site.address, { width: +width, height: +height, scale: phone ? 2 : 1, touch: phone, dark });
  await settled(tab);
  for (let i = half; i < all.length; i += 2) {
    await place(tab, all[i][1]);
    await tab.waitForTimeout(850);
    files[i] = await tab.screenshot();
  }
  const bad = [...new Set(errors)].filter((each) => !each.includes('Clock'));
  if (bad.length) console.log(bad.join('\n').slice(0, 1200));
  await browser.close();
}));
site.close();
const wide = phone ? 300 : 800;
const small = await Promise.all(files.map((file) => sharp(file).resize(wide).toBuffer({ resolveWithObject: true })));
const high = small[0].info.height;
const across = phone ? 6 : 2;
await sharp({ create: { width: across * (wide + 6), height: Math.ceil(small.length / across) * (high + 6), channels: 3, background: '#fff' } })
  .composite(small.map(({ data }, i) => ({ input: data, left: (i % across) * (wide + 6), top: Math.floor(i / across) * (high + 6) }))).png().toFile(`tests/shots/${name}.png`);
files.forEach((file, i) => fs.writeFileSync(`tests/shots/${name}-${all[i][0]}.png`, file));
console.log(name, all.map(([id]) => id).join(' '));
