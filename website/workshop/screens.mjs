// Draws all pictures for the monitor (3440 x 1440): node screens.mjs [names...]
import fs from 'node:fs';
import sharp from 'sharp';
import { studio } from './studio.mjs';

const wanted = process.argv.slice(2);
fs.mkdirSync('out/screens', { recursive: true });
fs.mkdirSync('../public/textures', { recursive: true });
const { tab, close } = await studio('/workshop/pictures/screens.html', { width: 3440, height: 1440 });
const at = tab.url();
const names = (await tab.evaluate(() => window.names)).filter((name) => !wanted.length || wanted.some((each) => name.startsWith(each)));
const work = async () => {
  for (let name = names.shift(); name; name = names.shift()) {
    const page = await tab.context().browser().newPage({ viewport: { width: 3440, height: 1440 }, deviceScaleFactor: 1 });
    page.on('pageerror', (error) => console.error(name, error.message));
    await page.goto(at);
    await page.waitForFunction(() => window.ready);
    const size = await page.evaluate((each) => window.draw(each), name);
    const png = await page.locator('#screen').screenshot({ path: `out/screens/${name}.png` });
    const { size: bytes } = await sharp(png).webp({ quality: /app/.test(name) ? 72 : /desktop/.test(name) ? 80 : 88, smartSubsample: true }).toFile(`../public/textures/${name}.webp`);
    console.log(name, size.join('x'), Math.round(bytes / 1024), 'KB');
    await page.close();
  }
};
await Promise.all([1, 2, 3, 4].map(work));
await close();
