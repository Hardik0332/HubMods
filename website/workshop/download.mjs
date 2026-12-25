// Fetches the free (CC0) assets from Poly Haven into downloads/, one folder each.
import fs from 'node:fs/promises';
import path from 'node:path';

const WANTED = { potted_plant_04: '1k', black_walnut_veneer_02: '4k', brown_photostudio_02: '1k', rough_linen: '1k', leather_white: '1k', beige_wall_001: '1k', concrete_floor_worn_001: '1k' };
/** Photographs all around, for what the monitor shows. */
const PHOTOS = ['simons_town_rocks', 'lakeside_sunrise', 'secluded_beach', 'cape_hill', 'mossy_forest'];
const headers = { 'User-Agent': 'website-workshop' };
const get = async (url) => {
  const answer = await fetch(url, { headers, signal: AbortSignal.timeout(90000) });
  if (!answer.ok) throw new Error(`${answer.status} ${url}`);
  return answer;
};
async function save(url, file) {
  if (!url.startsWith('https://dl.polyhaven.org/')) throw new Error(`not from Poly Haven: ${url}`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.from(await (await get(url)).arrayBuffer()));
}
await Promise.all(PHOTOS.map(async (name) => {
  const { tonemapped } = await (await get(`https://api.polyhaven.com/files/${name}`)).json();
  await save(tonemapped.url, path.join('downloads', 'photos', `${name}.jpg`));
  console.log(name, Math.round(tonemapped.size / 1e6), 'MB');
}));
await Promise.all(Object.entries(WANTED).map(async ([name, size]) => {
  const files = await (await get(`https://api.polyhaven.com/files/${name}`)).json();
  const folder = path.join('downloads', name);
  const jobs = [];
  if (files.gltf) {
    const { url, include } = files.gltf[size].gltf;
    jobs.push(save(url, path.join(folder, `${name}.gltf`)));
    for (const [inside, each] of Object.entries(include)) {
      const file = path.resolve(folder, inside);
      if (!file.startsWith(path.resolve(folder))) throw new Error(`odd path ${inside}`);
      if (!jobs.some((job) => job.file === file)) jobs.push(save(each.url, file));
    }
  } else if (files.hdri) jobs.push(save(files.hdri[size].hdr.url, path.join(folder, `${name}.hdr`)));
  else for (const map of ['Diffuse', 'nor_gl', 'Rough']) jobs.push(save(files[map][size].jpg.url, path.join(folder, `${map}.jpg`)));
  await Promise.all(jobs);
  console.log(name, size, jobs.length, 'files');
}));
