// Presses every button and every thing on the desk, and checks that each one does something:
// node tests/touch.mjs [phone] [desk | hub]
import sharp from 'sharp';
import { calmAir, chapters, open, place, restOf, serve, settled, spans } from './site.mjs';
const phone = process.argv.includes('phone');
const desk = process.argv.includes('desk'); // only what stands on the desk
const hubOnly = process.argv.includes('hub'); // only the page on the hub
const site = await serve();
const rows = []; const check = (what, good, more = '') => rows.push(`${good ? 'ok   ' : 'FAULT'}  ${what}  ${more}`);
const start = async (dark) => { const { browser, tab, errors } = await open(site.address, phone ? { width: 390, height: 844, scale: 2, touch: true, dark } : { width: 1536, height: 760, dark }); await settled(tab); await calmAir(tab); return { browser, tab, errors }; };
const go = async (tab, id, at) => { const i = chapters.findIndex((c) => c.id === id); await place(tab, at === undefined ? restOf(i) : spans[i].from + spans[i].size * at); await tab.waitForTimeout(1100); };
const press = (tab, x, y) => (phone ? tab.touchscreen.tap(x, y) : tab.mouse.click(x, y));
const said = (tab) => tab.evaluate(() => document.querySelector('.bg-bar[aria-live]')?.textContent || document.querySelector('#try p[aria-live]')?.textContent || '');
const html = (tab) => tab.evaluate(() => { const page = document.querySelector('#hub-page').cloneNode(true); page.querySelectorAll('canvas').forEach((each) => each.remove()); return page.innerHTML.replace(/\d+:\d\d|\d+(\.\d+)?%/g, ''); });
/** Presses the middle of a button as a person does, and tells whether the page on the hub changed. */
const button = async (tab, name, where = '#hub-page') => {
  const it = tab.locator(where).getByRole('button', { name, exact: true }).first();
  const box = await it.boundingBox().catch(() => null);
  if (!box) return check(`${name}: is there`, false);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  const free = await it.evaluate((e, [x, y]) => { const at = document.elementFromPoint(x, y); return e === at || e.contains(at); }, [x, y]);
  const before = await html(tab);
  await press(tab, x, y); await tab.waitForTimeout(260);
  check(`${name}`, free && (await html(tab)) !== before, free ? await said(tab) : 'something lies over it');
};
const usable = (tab) => tab.waitForFunction(() => { const e = document.querySelector('#hub-page'); return !e.inert && getComputedStyle(e).opacity > 0.95; }, null, { timeout: 3000 }).then(() => true, () => false);
const hub = (tab) => tab.evaluate(() => { const r = document.querySelector('#hub-page').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; });

const panel = async (tab) => {
  for (const name of ['Clock with 12 hours', 'Clock with 24 hours', 'Weather in Fahrenheit', 'Weather in Celsius', 'More about Processor', 'More about Graphics card', 'More about Memory', 'More about Network', 'Close', 'Choose a song', 'Clair de lune Debussy 5:02', 'Pause', 'Play', 'Next song', 'Song before']) await button(tab, name);
  for (const name of ['Volume', 'Place in the song']) { const b = await tab.locator('#hub-page').getByRole('slider', { name }).boundingBox(); const before = await tab.locator('#hub-page').getByRole('slider', { name }).inputValue(); await press(tab, b.x + b.width * 0.8, b.y + b.height / 2); await tab.waitForTimeout(200); const now = await tab.locator('#hub-page').getByRole('slider', { name }).inputValue(); check(name, before !== now && Math.abs(now - 80) < 8, `${before} to ${now}`); }
};
const display = async (tab) => {
  for (const name of ['Pick the keys', 'Maximise To do', 'Restore To do', 'Minimise To do', 'To do', 'Draw', 'Colour 2', 'Maximise Draw', 'Restore Draw', 'Close Draw', 'Calculator', '7', 'times', '6', 'equals', 'clear', 'Minimise Calculator', 'Calculator', 'Close Calculator', 'Close To do', 'To do']) await button(tab, name);
  await button(tab, 'Draw');
  const sheet = await tab.locator('.hub-draw canvas').boundingBox(); const ink = () => tab.evaluate(() => { const c = document.querySelector('.hub-draw canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.reduce((s, v, i) => s + (i % 4 === 3 && v ? 1 : 0), 0); });
  const before = await ink(); await tab.mouse.move(sheet.x + 30, sheet.y + 30); await tab.mouse.down(); await tab.mouse.move(sheet.x + sheet.width - 30, sheet.y + sheet.height - 20, { steps: 8 }); await tab.mouse.up(); check('drawing with a finger', (await ink()) > before + 500);
  await tab.locator('#hub-page').getByRole('button', { name: 'Clear' }).click(); check('Clear', (await ink()) === 0);
};

if (!desk) {
const { browser, tab, errors } = await start(false);
for (const [id, at] of [['arrival'], ['display', 0.75], ['panel', 0.5]]) {
  await go(tab, id, at); rows.push(`--- ${id}`);
  const [x, y] = (phone ? [195, id === 'panel' ? 330 : 260] : { arrival: [820, 430], display: [1150, 480], panel: [560, 480] }[id]);
  if (phone) await press(tab, x, y); else await tab.mouse.move(x, y);
  check('the hub can be used here', await usable(tab), (await hub(tab)).map(Math.round).join());
  await tab.waitForTimeout(500);
  if (id !== 'panel') await button(tab, 'Panel');
  await panel(tab); await button(tab, 'Display'); await display(tab); await button(tab, 'Deck');
  if (id === 'arrival') { await button(tab, 'Code'); await button(tab, 'Document'); }
}
rows.push('--- try'); await go(tab, 'try'); check('the hub can be used here', await usable(tab));
await button(tab, 'Code'); await button(tab, 'Browser'); await button(tab, 'Panel'); await panel(tab); await button(tab, 'Display'); await display(tab);
rows.push(`errors: ${errors.filter((e) => !/Clock|Multiple readback/.test(e)).join(' | ') || 'none'}`);
await browser.close();
}

// Everything else on the desk is found by the label it shows under the mouse, as a visitor finds it.
if (!phone && !hubOnly) await Promise.all([false, true].map(async (dark) => {
  const { browser, tab } = await start(dark); const when = dark ? 'evening' : 'day';
  const label = () => tab.evaluate(() => { const e = [...document.querySelectorAll('p[aria-hidden]')].find((p) => p.className.includes('bg-coal')); return e?.style.opacity === '1' ? e.textContent : ''; });
  const raw = async () => sharp(await tab.screenshot()).resize(512).removeAlpha().raw().toBuffer();
  const done = new Set();
  for (const id of ['setup', 'download']) {
    await go(tab, id);
    for (let y = 72; y < 700; y += 24) for (let x = 12; x < 1530; x += 27) {
      await tab.mouse.move(x, y); await tab.waitForTimeout(9);
      const text = await label();
      const name = text.replace(/^Turn (on|off) /, '');
      if (!text || done.has(name) || /^(Drag|Display|Panel|Deck)/.test(text) || (!/^Turn|Give|Switch|Play or/.test(text))) continue;
      if (await tab.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName !== 'CANVAS', [x, y])) continue;
      done.add(name);
      await tab.mouse.move(3, 755); await tab.waitForTimeout(450);
      const a = await raw(); await tab.mouse.click(x, y); await tab.waitForTimeout(150); const words = await said(tab); await tab.mouse.move(3, 755); await tab.waitForTimeout(1250); const b = await raw();
      let far = 0; for (let k = 0; k < a.length; k++) if (Math.abs(a[k] - b[k]) > 16) far++;
      const share = (100 * far) / a.length;
      check(`${when}: ${text} (${id} ${x},${y})`, words !== '' && (share > (/round/.test(text) ? 0.25 : 0.8) || /music/.test(words)), `${share.toFixed(1)} % of the picture changes clearly. “${words}”`);
    }
  }
  await browser.close();
}));
site.close();
console.log(rows.join('\n')); const faults = rows.filter((row) => row.startsWith('FAULT')).length; console.log(faults, 'faults of', rows.filter((row) => /^(ok|FAULT)/.test(row)).length); process.exitCode = faults ? 1 : 0;
