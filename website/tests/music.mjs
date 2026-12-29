// The song on the panel: heard only when the sound is on and the panel shows it, and what is shown is what is played:
// node tests/music.mjs [phone]
import sharp from 'sharp';
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const phone = process.argv.includes('phone');
const site = await serve(); const rows = []; let faults = 0;
const check = (what, good, more = '') => { if (!good) faults++; rows.push(`${good ? 'ok   ' : 'FAULT'}  ${what}  ${more}`); };
const { browser, tab, errors } = await open('about:blank', phone ? { width: 390, height: 844, scale: 2, touch: true } : { width: 1440, height: 900 });
await tab.addInitScript(() => {
  // Listens at the loudspeaker, and keeps hold of the player.
  window.ears = { sum: 0, count: 0, loudest: 0 }; window.players = [];
  const real = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) { if (to instanceof AudioDestinationNode && !this.heard) { this.heard = true; const ear = this.context.createScriptProcessor(1024, 1, 1); ear.onaudioprocess = ({ inputBuffer }) => { for (const v of inputBuffer.getChannelData(0)) { window.ears.sum += v * v; window.ears.count++; window.ears.loudest = Math.max(window.ears.loudest, Math.abs(v)); } }; real.call(this, ear); real.call(ear, to); } return real.call(this, to, ...rest); };
  const Own = window.Audio; window.Audio = function (...all) { const made = new Own(...all); window.players.push(made); return made; };
});
await tab.goto(site.address); await settled(tab);
const go = async (id, wait = 1300) => { await place(tab, restOf(chapters.findIndex((c) => c.id === id))); await tab.waitForTimeout(wait); };
const loud = async (ms = 1500) => { await tab.evaluate(() => Object.assign(window.ears, { sum: 0, count: 0, loudest: 0 })); await tab.waitForTimeout(ms); return tab.evaluate(() => (window.ears.count ? Math.sqrt(window.ears.sum / window.ears.count) : 0)); };
const player = () => tab.evaluate(() => { const p = window.players[0]; return p ? { on: !p.paused, at: p.currentTime, long: p.duration } : null; });
const asked = () => tab.evaluate(() => performance.getEntriesByType('resource').filter(({ name }) => name.includes('/music/')).map(({ name }) => name.split('/').pop()));
const switcher = tab.getByRole('switch', { name: 'Sound' });
const press = (what) => (phone ? what.tap() : what.click());
const heard = (level) => level > 0.004 && level < 0.25;

await go('panel');
check('nobody turned the sound on: nothing is heard, and no song is loaded', (await loud(700)) === 0 && !(await player()) && !(await asked()).length);
await press(switcher); await tab.waitForTimeout(2500);
let level = await loud(3000); check('sound on, at the panel: the song is heard', heard(level) && (await player()).on, `level ${level.toFixed(4)}`);
check('only this one song is loaded', (await asked()).join() === 'gymnopedie-1.mp3', (await asked()).join());
await tab.screenshot({ path: 'tests/shots/music-3d.png' });
await go('try', 1800); level = await loud(900); check('the panel is gone: the song is too', level < 0.0005 && !(await player()).on, `level ${level.toFixed(4)}`);
const left = (await player()).at;
await go('panel', 1800); level = await loud(1500); check('back at the panel: it goes on where it was', heard(level) && (await player()).at > left - 0.5, `${left.toFixed(1)} s, now ${(await player()).at.toFixed(1)} s`);
await go('try'); const page = tab.locator('#hub-page'); await press(page.getByRole('button', { name: 'Panel', exact: true })); await tab.waitForTimeout(1800);
level = await loud(); check('the panel in "Try it": heard', heard(level), `level ${level.toFixed(4)}`);
await tab.screenshot({ path: 'tests/shots/music-page.png' });
await press(page.getByRole('button', { name: 'DashHub', exact: true })); await tab.waitForTimeout(1800); level = await loud(); check('DashHub plays the same song on', heard(level) && (await page.getByText('Gymnopédie No. 1').first().isVisible()), `level ${level.toFixed(4)}`);
await press(page.getByRole('button', { name: 'Panel', exact: true })); await tab.waitForTimeout(1300);
await press(page.getByRole('button', { name: 'Pause', exact: true })); await tab.waitForTimeout(1300);
check('Pause: silent, and the button is Play', (await loud(700)) < 0.0005 && (await page.getByRole('button', { name: 'Play', exact: true }).isVisible()));
await press(page.getByRole('button', { name: 'Play', exact: true })); await tab.waitForTimeout(1200); check('Play: heard again', heard(await loud()));
for (const [name, file] of [['Clair de lune', 'clair-de-lune.mp3'], ['Prelude in C', 'prelude-in-c.mp3']]) {
  await press(page.getByRole('button', { name: 'Next song' })); await tab.waitForTimeout(1600); level = await loud(3000);
  check(`Next song: ${name}`, heard(level) && (await page.getByText(name).first().isVisible()) && (await asked()).includes(file), `level ${level.toFixed(4)}`);
}
const bar = async (name, share) => { const box = await page.getByLabel(name).boundingBox(); const [x, y] = [box.x + box.width * share, box.y + box.height / 2]; if (phone) await tab.touchscreen.tap(x, y); else await tab.mouse.click(x, y); await tab.waitForTimeout(900); };
await bar('Place in the song', 0.5); const { at } = await player(); check('the bar: jumps to the middle', Math.abs(at - 79) < 6 && heard(await loud()), `at ${at.toFixed(0)} s`);
const before = await loud(2500); await bar('Volume', 0.05); const after = await loud(2500); check('the volume: quieter', after < before * 0.5, `${before.toFixed(4)} to ${after.toFixed(4)}`);
await bar('Volume', 0.985); await loud(4000); const most = await tab.evaluate(() => window.ears.loudest); check('full volume: loud, and it does not crackle', most > 0.12 && most < 0.98, `highest ${most.toFixed(2)}`);
await tab.evaluate(() => { window.players[0].currentTime = window.players[0].duration - 5.2; }); await tab.waitForTimeout(4200);
check('at its end, the next song begins', (await page.getByText('Gymnopédie No. 1').first().isVisible()) && (await player()).on && (await player()).at < 12, `at ${(await player()).at.toFixed(1)} s`);
await press(switcher); await tab.waitForTimeout(1200); check('sound off: silent', (await loud(700)) < 0.0005 && !(await player()).on && (await page.getByRole('button', { name: 'Play', exact: true }).isVisible()));
await press(page.getByRole('button', { name: 'Play', exact: true })); await tab.waitForTimeout(1800); check('Play while the sound is off turns it on', heard(await loud()) && (await switcher.getAttribute('aria-checked')) === 'true');
const bad = errors.filter((each) => !/Clock|ScriptProcessor/.test(each)); check('no errors', !bad.length, bad.join(' | ').slice(0, 300));
console.log(rows.join('\n')); console.log(faults, 'faults of', rows.length); await browser.close(); site.close();
await sharp({ create: { width: 1600, height: 500, channels: 3, background: '#f0f' } }).composite(await Promise.all(['3d', 'page'].map(async (n, i) => ({ input: await sharp(`tests/shots/music-${n}.png`).resize({ width: 796, height: 500, fit: 'inside' }).toBuffer(), left: i * 804, top: 0 })))).jpeg().toFile('tests/shots/music.jpg');
process.exitCode = faults ? 1 : 0;
