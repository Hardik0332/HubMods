// Presses every button and every thing on the desk, and checks that each one does something:
// node tests/touch.mjs [phone] [desk | hub]
import sharp from 'sharp';
import { calmAir, chapters, open, place, restOf, serve, settled, spans } from './site.mjs';
const phone = process.argv.includes('phone');
const desk = process.argv.includes('desk'); // only what stands on the desk
const hubOnly = process.argv.includes('hub'); // only the page on the hub
const site = await serve();
const rows = [];
process.on('uncaughtException', (error) => { console.log(rows.join('\n')); console.log('STOPPED', String(error).split('\n')[0]); process.exit(1); }); const check = (what, good, more = '') => rows.push(`${good ? 'ok   ' : 'FAULT'}  ${what}  ${more}`);
const start = async (dark) => { const { browser, tab, errors } = await open(site.address, phone ? { width: 390, height: 844, scale: 2, touch: true, dark } : { width: 1536, height: 760, dark }); await settled(tab); await calmAir(tab); return { browser, tab, errors }; };
const go = async (tab, id, at) => { const i = chapters.findIndex((c) => c.id === id); await place(tab, at === undefined ? restOf(i) : spans[i].from + spans[i].size * at); await tab.waitForTimeout(1100); };
const press = (tab, x, y) => (phone ? tab.touchscreen.tap(x, y) : tab.mouse.click(x, y));
const said = (tab) => tab.evaluate(() => document.querySelector('.bg-bar[aria-live]')?.textContent || document.querySelector('#try p[aria-live]')?.textContent || '');
const html = (tab) => tab.evaluate(() => { const page = document.querySelector('#hub-page').cloneNode(true); page.querySelectorAll('canvas').forEach((each) => each.remove()); return page.innerHTML.replace(/\d+:\d\d|\d+(\.\d+)?%/g, ''); });
/** Presses the middle of a button as a person does, and tells whether the page on the hub changed. */
const button = async (tab, name, where = '#hub-page') => {
  const it = tab.locator(where).getByRole('button', { name, exact: true }).first();
  const box = await it.boundingBox({ timeout: 2500 }).catch(() => null);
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
  for (const name of ['Clock with 12 hours', 'Clock with 24 hours', 'Weather in Fahrenheit', 'Weather in Celsius', 'More about Processor', 'More about Graphics card', 'More about Memory', 'More about Network', 'Close', 'Choose a song', 'Clair de lune Debussy 5:01', 'Pause', 'Play', 'Next song', 'Song before']) await button(tab, name);
  for (const name of ['Volume', 'Place in the song']) { const b = await tab.locator('#hub-page').getByRole('slider', { name }).boundingBox(); await press(tab, b.x + b.width * 0.3, b.y + b.height / 2); await tab.waitForTimeout(200); const before = await tab.locator('#hub-page').getByRole('slider', { name }).inputValue(); await press(tab, b.x + b.width * 0.8, b.y + b.height / 2); await tab.waitForTimeout(200); const now = await tab.locator('#hub-page').getByRole('slider', { name }).inputValue(); check(name, before !== now && Math.abs(now - 80) < 8, `${before} to ${now}`); }
};
const dash = async (tab) => {
  await tab.waitForTimeout(700);
  for (const name of ['Lights', 'Desk lamp', 'Light strips', 'Round lamp', 'Voice chat', 'Mute Nova', 'Hear Nova', 'Music', 'Prelude in C Johann Sebastian Bach 2:36', 'First page', 'Mute Nova', 'Hear Mika', 'Next song', 'Song before']) await button(tab, name);
  const which = async () => ((await tab.locator('#hub-page').getByRole('button', { name: 'Pause', exact: true }).count()) ? 'Pause' : 'Play');
  await tab.waitForTimeout(900); await button(tab, await which()); await tab.waitForTimeout(900); await button(tab, await which());
  for (const [name, words] of [['Browser', 'browser'], ['Code', 'code'], ['Document', 'document'], ['Desktop', 'desktop']]) { const b = await tab.locator('#hub-page').getByRole('button', { name, exact: true }).boundingBox(); await press(tab, b.x + b.width / 2, b.y + b.height / 2); await tab.waitForTimeout(250); check(`the card ${name}`, (await said(tab)).includes(words), await said(tab)); }
  for (const name of ['Desk lamp', 'PC sound', 'Place in the song']) { const it = tab.locator('#hub-page').getByRole('slider', { name }); const b = await it.boundingBox(); await press(tab, b.x + b.width * 0.3, b.y + b.height / 2); await tab.waitForTimeout(250); const before = await it.inputValue(); await press(tab, b.x + b.width * 0.7, b.y + b.height / 2); await tab.waitForTimeout(250); const now = await it.inputValue(); check(name, before !== now && Math.abs(now - 70) < 8, `${before} to ${now}`); }
};
const display = async (tab) => {
  for (const name of ['Pick the keys', 'Maximise To do', 'Restore To do', 'Minimise To do', 'To do', 'Draw', 'Colour 2', 'Maximise Draw', 'Restore Draw', 'Close Draw', 'Calculator', '7', 'times', '6', 'equals', 'clear', 'Minimise Calculator', 'Calculator', 'Close Calculator', 'Close To do', 'To do']) await button(tab, name);
  await button(tab, 'Draw');
  const sheet = await tab.locator('.hub-draw canvas').boundingBox(); const ink = () => tab.evaluate(() => { const c = document.querySelector('.hub-draw canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.reduce((s, v, i) => s + (i % 4 === 3 && v ? 1 : 0), 0); });
  const before = await ink(); await tab.mouse.move(sheet.x + 30, sheet.y + 30); await tab.mouse.down(); await tab.mouse.move(sheet.x + sheet.width - 30, sheet.y + sheet.height - 20, { steps: 8 }); await tab.mouse.up(); check('drawing with a finger', (await ink()) > before + 500);
  await tab.locator('#hub-page').getByRole('button', { name: 'Clear' }).click(); check('Clear', (await ink()) === 0);
};

if (!desk) {
/** Drags a window from the display up to the monitor and down again, uses its buttons there, all by mouse or finger. */
const windows = async (tab, cdp) => {
  const send = (type, x, y) => (phone ? cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x, y }] }) : type === 'move' ? tab.mouse.move(x, y) : tab.mouse[type]());
  const drag = async ([x0, y0], [x1, y1]) => { if (!phone) await tab.mouse.move(x0, y0); await send('down', x0, y0); for (let i = 1; i <= 12; i++) { await send('move', x0 + ((x1 - x0) * i) / 12, y0 + ((y1 - y0) * i) / 12); await tab.waitForTimeout(18); } await tab.waitForTimeout(900); /* the camera steps back */ await send('move', x1, y1 + 1); await tab.waitForTimeout(250); await send('up', x1, y1); await tab.waitForTimeout(500); };
  const header = async (name) => { const b = await tab.locator('#hub-page .hub-window', { has: tab.locator('header', { hasText: name }) }).locator('header > span').boundingBox({ timeout: 2500 }).catch(() => null); return b && [b.x + 12, b.y + b.height / 2]; };
  const scrolled = await tab.evaluate(() => scrollY);
  const high = phone ? 190 : 170;
  for (const name of ['To do', 'Draw', 'Calculator']) {
    if (name !== 'To do') await button(tab, name);
    const from = await header(name);
    if (!from) { check(`${name}: is open`, false); continue; }
    const top = await tab.evaluate(() => document.querySelector('#hub-page').getBoundingClientRect().top);
    const up = [Math.min(from[0] + 40, (phone ? 390 : 1536) - 60), Math.max(80, Math.min(high, top - 25))];
    await drag(from, up);
    const there = await said(tab);
    check(`${name}: goes up to the monitor`, /on your monitor now/.test(there), there);
    // It lies where it was let go: the same place takes it down again.
    const back = await hub(tab);
    await tab.waitForTimeout(1300);
    await drag([up[0] + (phone ? 4 : 6), up[1] + 3], [back[0], back[1] - 20]);
    const here = await said(tab);
    check(`${name}: comes down again`, /on your display now/.test(here), here);
    await tab.waitForTimeout(1500);
    if (name !== 'To do') await button(tab, `Close ${name}`);
  }
  check('the page did not scroll meanwhile', Math.abs((await tab.evaluate(() => scrollY)) - scrolled) < 2);
};

const { browser, tab, errors } = await start(false);
const cdp = await tab.context().newCDPSession(tab);
for (const [id, at] of [['arrival'], ['display', 0.75], ['panel', 0.5], ['dashhub', 0.56]]) {
  await go(tab, id, at); rows.push(`--- ${id}`);
  const [x, y] = (phone ? [195, id === 'panel' ? 330 : 260] : { arrival: [820, 430], display: [1150, 480], panel: [560, 480], dashhub: [1050, 480] }[id]);
  if (phone) await press(tab, x, y); else await tab.mouse.move(x, y);
  check('the hub can be used here', await usable(tab), (await hub(tab)).map(Math.round).join());
  await tab.waitForTimeout(500);
  if (id === 'dashhub') { await dash(tab); await button(tab, 'Deck'); continue; }
  if (id !== 'panel') await button(tab, 'Panel');
  await panel(tab); await button(tab, 'DashHub'); await button(tab, 'Display'); await windows(tab, cdp); await display(tab); await button(tab, 'Deck');
  if (id === 'arrival') { await button(tab, 'Code'); await button(tab, 'Document'); }
}
rows.push('--- try'); await go(tab, 'try'); check('the hub can be used here', await usable(tab));
await button(tab, 'Code'); await button(tab, 'Browser'); await button(tab, 'Panel'); await panel(tab); await button(tab, 'DashHub'); await dash(tab); await button(tab, 'Display'); await windows(tab, cdp); await display(tab);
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
      if (!text || done.has(name) || /^(Drag|Display|Panel|Deck|DashHub)/.test(text) || (!/^Turn|Switch|Play or/.test(text))) continue;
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
