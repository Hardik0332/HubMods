// The quiet sounds: none before a visitor switches them on, and how loud each one is: node tests/sound.mjs
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const site = await serve();
const { browser, tab, errors } = await open('about:blank', { width: 1440, height: 900, dark: true });
await tab.addInitScript(() => {
  // Listens to everything that goes to the loudspeaker.
  const real = AudioNode.prototype.connect;
  window.ears = { rooms: 0, loudest: 0, sum: 0, count: 0 };
  const Room = window.AudioContext;
  window.AudioContext = class extends Room { constructor(...all) { super(...all); window.ears.rooms++; } };
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && !this.heard) {
      this.heard = true;
      const ear = this.context.createScriptProcessor(1024, 1, 1);
      ear.onaudioprocess = ({ inputBuffer }) => { for (const each of inputBuffer.getChannelData(0)) { window.ears.loudest = Math.max(window.ears.loudest, Math.abs(each)); window.ears.sum += each * each; window.ears.count++; } };
      real.call(this, ear); real.call(ear, to);
    }
    return real.call(this, to, ...rest);
  };
});
await tab.goto(site.address); await settled(tab);
const go = async (id) => { await place(tab, restOf(chapters.findIndex((c) => c.id === id))); await tab.waitForTimeout(1300); };
const rows = []; let faults = 0;
const listen = async (name, act, [low, high], wait = 450) => {
  await tab.evaluate(() => { Object.assign(window.ears, { loudest: 0, sum: 0, count: 0 }); });
  await act(); await tab.waitForTimeout(wait);
  const { loudest, sum, count } = await tab.evaluate(() => ({ ...window.ears }));
  const good = loudest >= low && loudest <= high;
  if (!good) faults++;
  rows.push(`${good ? 'ok   ' : 'FAULT'}  ${name}: loudest ${loudest.toFixed(3)} of 1, on average ${count ? Math.sqrt(sum / count).toFixed(4) : 0}`);
};
const silent = [0, 0.0005], soft = [0.01, 0.35];
const button = tab.getByRole('switch', { name: 'Sound' });
await go('setup');
await listen('before it is switched on, a key', () => tab.mouse.click(756, 681), silent);
const rooms = await tab.evaluate(() => window.ears.rooms);
rows.push(`${rooms ? 'FAULT' : 'ok   '}  before that, the browser was not even asked for sound (${rooms})`); if (rooms) faults++;
await listen('switched on', () => button.click(), soft, 1200); // the loudspeaker needs a moment to start
await tab.waitForTimeout(3000);
await listen('nothing touched', async () => {}, silent, 900);
await listen('a lamp goes off', () => tab.mouse.click(90, 320), soft);
await listen('a lamp goes on', () => tab.mouse.click(90, 320), soft);
await listen('the monitor changes', () => tab.mouse.click(900, 430), soft, 700);
await listen('the PC works, its fans', () => tab.mouse.click(300, 430), soft, 3500);
await tab.waitForTimeout(4500);
await listen('the PC rests again', async () => {}, silent, 900);
await go('try');
await listen('a key of the display', () => tab.locator('#hub-page .hub-key', { hasText: 'New tab' }).first().click(), soft);
await listen('a louder volume', () => tab.locator('#hub-page .hub-key', { hasText: 'Vol +' }).first().click(), soft);
await tab.getByRole('button', { name: '4 dials' }).click();
await listen('a dial', async () => { const { x, y, width, height } = await tab.locator('.hub-turn').first().boundingBox(); await tab.mouse.move(x + width - 8, y + height / 2); await tab.mouse.down(); await tab.mouse.move(x + width / 2, y + height - 8, { steps: 12 }); await tab.mouse.up(); }, soft);
await go('how');
await listen('the display is found', () => tab.getByRole('button', { name: /Choose your screen/ }).click(), soft, 1100);
await listen('switched off, a key', async () => { await button.click(); await tab.waitForTimeout(400); await tab.evaluate(() => { Object.assign(window.ears, { loudest: 0 }); }); await tab.mouse.click(877, 719); }, silent);
const bad = errors.filter((each) => !/Clock|ScriptProcessor/.test(each));
rows.push(`${bad.length ? 'FAULT' : 'ok   '}  no errors  ${bad.join(' | ').slice(0, 300)}`); if (bad.length) faults++;
console.log(rows.join('\n')); console.log(faults, 'faults of', rows.length);
await browser.close(); site.close(); process.exitCode = faults ? 1 : 0;
