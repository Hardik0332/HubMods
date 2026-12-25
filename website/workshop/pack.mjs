// Writes out/raw/hub.glb and setup.glb: node pack.mjs
import fs from 'node:fs';
import { studio } from './studio.mjs';
const { tab, close } = await studio('/workshop/pack.html');
try {
  const files = await tab.evaluate(() => window.pack());
  fs.mkdirSync('out/raw', { recursive: true });
  for (const [name, url] of Object.entries(files)) {
    const [wait] = await Promise.all([tab.waitForEvent('download'), tab.evaluate(([href, download]) => Object.assign(document.createElement('a'), { href, download }).click(), [url, `${name}.glb`])]);
    await wait.saveAs(`out/raw/${name}.glb`);
    console.log(name, (fs.statSync(`out/raw/${name}.glb`).size / 1e6).toFixed(1), 'MB raw');
  }
} finally { await close(); }
