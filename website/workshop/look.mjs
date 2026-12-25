// Takes the pictures of shots.json: node look.mjs [names...]
import fs from 'node:fs';
import { studio } from './studio.mjs';

const read = (name) => JSON.parse(fs.readFileSync(new URL(name, import.meta.url)));
const shots = { ...read('shots.json'), ...read('posters.json') };
const wanted = process.argv.slice(2);
const names = Object.keys(shots).filter((name) => !wanted.length || wanted.some((each) => name.startsWith(each)));
fs.mkdirSync('out/looks', { recursive: true });
// Up to three at the same time, each in a browser of its own.
const take = async () => {
  const { tab, close } = await studio();
  try {
    for (let name = names.shift(); name; name = names.shift()) {
      const shot = { size: [1200, 760], ...shots[name] };
      await tab.setViewportSize({ width: shot.size[0], height: shot.size[1] });
      const about = await tab.evaluate((each) => window.shoot(each), shot);
      const picture = await tab.evaluate(() => document.querySelector('canvas').toDataURL('image/png'));
      fs.writeFileSync(`out/looks/${name}.png`, Buffer.from(picture.split(',')[1], 'base64')); // twice as fine as the page
      console.log(name, JSON.stringify(about));
    }
  } finally { await close(); }
};
await Promise.all(Array.from({ length: Math.min(3, names.length) }, take));
