// How long one picture takes, on each graphics card of this PC, one after the other: node measure.mjs
import fs from 'node:fs';
import { studio } from './studio.mjs';
const shots = JSON.parse(fs.readFileSync('posters.json'));
for (const weak of [false, true]) {
  const { tab, close } = await studio(undefined, undefined, weak ? ['--force_low_power_gpu'] : []);
  const card = await tab.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); return gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL).replace(/ANGLE \([^,]*, | \(0x.*/g, ''); });
  for (const [name, extra] of [['arrival', { size: [1440, 900], sharp: 2 }], ['setup', { size: [1440, 900], sharp: 2 }], ['deck', { size: [1440, 900], sharp: 2 }], ['arrival', { size: [390, 844], sharp: 1.5, phone: true }]]) {
    const { ms } = await tab.evaluate((shot) => window.shoot(shot), { ...shots[name], ...extra });
    console.log(card.padEnd(34), (extra.phone ? 'phone set' : 'desktop set').padEnd(12), name.padEnd(8), `${extra.size.join(' x ')} @${extra.sharp}`.padEnd(18), ms, 'ms,', Math.round(1000 / ms), 'pictures a second at most');
  }
  await close();
}
