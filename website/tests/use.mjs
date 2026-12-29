// Uses the site the way people do: node tests/use.mjs
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import sharp from 'sharp';
import * as THREE from 'three';
import { site as about } from '../content/site.ts';
import { FIRST, LATER, needsOf, SIDEBOARD } from '../experience/ahead.ts';
import { compare, pace } from '../experience/chapters.ts';
import { aim, newPose, shapeOf, stills, viewAt, wayFor } from '../experience/journey.ts';
import { calmAir, chapters, open, place, restOf, serve, settled, spans } from './site.mjs';

const site = await serve();
const rows = [];
const check = (what, good, more = '') => rows.push([good ? 'ok   ' : 'FAULT', what, more]);
const progress = (tab) => tab.evaluate(() => { const film = document.getElementById('film'); return (scrollY - film.offsetTop) / (film.offsetHeight - innerHeight); });
const indexOf = (id) => chapters.findIndex((each) => each.id === id);
const inRest = (p, id) => { const i = indexOf(id); const at = (p - spans[i].from) / spans[i].size; const [a, b] = chapters[i].rest ?? [1 / 3, 2 / 3]; return at >= a - 0.01 && at <= b + 0.01; };
const alike = async (a, b) => { const [x, y] = await Promise.all([a, b].map((each) => sharp(each).removeAlpha().raw().toBuffer())); let sum = 0; for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]); return sum / x.length; };

const facts = about.download;
const jobs = {
  /** Lazy loading: what is not needed yet is not loaded, and what is needed is there in time. */
  async lazy() {
    const names = (tab) => tab.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name.split('/').pop().replace(/(-phone)?\.(webp|glb|mp4)$/, '')));
    const awake = (tab) => tab.waitForSelector('html[data-awake=yes][data-asks]', { state: 'attached' });
    const extra = [...LATER, 'devices', 'deck', 'window-deck', 'window-narrow', '', 'row']; // '' is the window of the app, /try/;
    const still = await open(site.address);
    await awake(still.tab); await still.tab.waitForTimeout(2500);
    const early = (await names(still.tab)).filter((name) => extra.includes(name) && !FIRST.includes(name));
    check('lazy: without moving, only the start is loaded', !early.length, early.join(', '));
    await still.tab.getByRole('button', { name: 'Skip to details' }).click(); await still.tab.waitForTimeout(3500);
    const skipped = await names(still.tab);
    check('lazy: who skips the film does not load its pictures', skipped.filter((name) => LATER.includes(name)).length < 4, `${skipped.filter((name) => LATER.includes(name)).join(', ')}`);
    check('lazy: the pictures of the page come when it is near', skipped.includes('deck') && skipped.includes('window-deck') && skipped.includes(''), skipped.join(', '));
    await still.browser.close();
    // From chapter to chapter, two seconds each, on a connection of 10 Mbit/s and a phone with 4G.
    for (const [name, how, down, wait] of [['PC, 10 Mbit/s', {}, 10, 40], ['phone, 4G', { width: 390, height: 844, scale: 2, touch: true }, 9, 85]]) {
      const { browser, tab, errors } = await open(site.address, how);
      await awake(tab);
      const line = await tab.context().newCDPSession(tab);
      await line.send('Network.enable'); await line.send('Network.emulateNetworkConditions', { offline: false, latency: wait, downloadThroughput: (down * 1e6) / 8, uploadThroughput: 1e6 / 8 });
      const late = [];
      for (let i = 1; i < chapters.length; i++) {
        await place(tab, spans[i].from + spans[i].size * 0.02); await tab.waitForTimeout(2000);
        const there = await names(tab);
        const own = needsOf(i);
        late.push(...own.filter((each) => each !== SIDEBOARD && !there.includes(each)).map((each) => `${each} in ${chapters[i].id}`));
        if (own.includes(SIDEBOARD) && !(await tab.evaluate(() => document.documentElement.dataset.row === 'there'))) late.push(`devices in ${chapters[i].id}`);
        if (i === 1 && how.touch !== true && !(await tab.evaluate(() => document.documentElement.dataset.row === 'there'))) late.push('sideboard at the edge of the setup');
      }
      check(`lazy: every chapter has its pictures in time, ${name}`, !late.length, late.join(', '));
      check(`lazy: no errors, ${name}`, !errors.filter((each) => !/Clock/.test(each)).length, errors.join(' | ').slice(0, 300));
      await browser.close();
    }
    const click = await open(site.address);
    await awake(click.tab);
    await click.tab.locator('header').getByRole('link', { name: 'Screens' }).click();
    const began = Date.now(); await click.tab.waitForSelector('html[data-row=there]', { state: 'attached' });
    check('lazy: a click on Screens has the devices ready on arrival', Date.now() - began < 3200, `after ${Date.now() - began} ms`);
    await click.browser.close();
  },
  /** The devices on the sideboard and the words about them, in windows of three shapes, and without 3D. */
  async row() {
    const { from, size } = spans[indexOf('anywhere')];
    await Promise.all([[1440, 900], [390, 844], [1366, 625], [1440, 901, 'pictures']].map(async ([width, height, pictures]) => {
      const { browser, tab, errors } = await open(site.address, { width, height, touch: width < 500, more: pictures ? ['--disable-gpu', '--disable-software-rasterizer', '--disable-3d-apis'] : [] });
      if (pictures) await tab.waitForTimeout(1200); else { await settled(tab); await tab.waitForSelector('html[data-row=there]', { state: 'attached' }); }
      const seen = new Map();
      for (const at of [0.27, 0.35, 0.42, 0.48, 0.54, 0.6, 0.66, 0.72, 0.78, 0.84]) {
        await place(tab, from + size * at);
        await tab.waitForTimeout(pictures ? 900 : 450);
        for (const { text, x, clear } of await tab.evaluate(() => [...document.querySelectorAll('#words li')].map((each) => { const box = each.getBoundingClientRect(); return { text: each.textContent, x: (box.left + box.width / 2) / innerWidth, clear: Number(each.style.opacity) }; }))) if (clear > 0.9 && x > 0.08 && x < 0.92) seen.set(text, at);
      }
      const name = `${width} x ${height}${pictures ? ' without 3D' : ''}`;
      check(`${name}: every device on the sideboard is seen with its words`, seen.size >= (pictures ? 5 : 8), [...seen].map(([text, at]) => `${text.slice(0, 14)} ${at}`).join(', '));
      check(`${name}: only what was tried is called tested`, [...seen.keys()].every((text) => text.includes('Tested') === /^(Nest Hub \(2nd gen\)|Chrome on Windows)/.test(text)));
      await place(tab, from - size * 0.1);
      await tab.waitForTimeout(400);
      check(`${name}: outside its chapter the words are gone`, await tab.evaluate(() => [...document.querySelectorAll('#words li')].every((each) => each.style.visibility === 'hidden')));
      const bad = errors.filter((each) => !/Clock|WebGL|3D/i.test(each));
      check(`${name}: no errors`, !bad.length, bad.join(' | ').slice(0, 300));
      await browser.close();
    }));
  },
  async mouse() {
    const { browser, tab, errors } = await open(site.address);
    await settled(tab);
    check('page can be scrolled, with a real scrollbar', await tab.evaluate(() => document.documentElement.scrollHeight > innerHeight * 15));
    for (const [name, id] of [['Panel', 'panel'], ['DashHub', 'dashhub'], ['Overview', 'tabs'], ['Screens', 'anywhere'], ['How it works', 'how'], ['Deck', 'deck'], ['Display', 'display']]) {
      await tab.locator('header a', { hasText: new RegExp(`^${name}$`) }).first().click();
      await tab.waitForTimeout(3500);
      const p = await progress(tab);
      check(`nav: ${name} ends in the resting zone`, inRest(p, id) && (await tab.locator('header [aria-current=true]').first().textContent()) === name, p.toFixed(3));
    }
    await tab.getByRole('button', { name: /^Next chapter/ }).click();
    await tab.waitForTimeout(2200);
    check('next chapter', inRest(await progress(tab), 'panel'));
    // Down and up again gives the same picture.
    const spot = restOf(indexOf('deck')) + 0.004;
    await calmAir(tab);
    await place(tab, 0); await tab.waitForTimeout(300); await place(tab, spot); await tab.waitForTimeout(1000);
    const one = await tab.screenshot();
    await place(tab, 1); await tab.waitForTimeout(500); await place(tab, spot); await tab.waitForTimeout(1000);
    const far = await alike(one, await tab.screenshot());
    check('same picture from above and from below', far < 0.4, `differs by ${far.toFixed(3)} of 255`);
    check('no errors', !errors.filter((each) => !/Clock/.test(each)).length, errors.filter((each) => !/Clock/.test(each)).join(' | '));
    await browser.close();
  },
  async page() {
    const { browser, tab, errors } = await open(site.address, { scale: 2 });
    await settled(tab);
    const page = tab.locator('#hub-page');
    // The picture and the page on it: the same, so that nobody sees the change.
    for (const id of ['tabs', 'try']) {
      await place(tab, spans[indexOf(id)].from + spans[indexOf(id)].size * 0.5); await tab.waitForTimeout(900);
      const box = await page.boundingBox();
      const clip = { x: box.x + 4, y: box.y + 4, width: box.width - 8, height: box.height - 8 };
      const hold = await tab.addStyleTag({ content: '#hub-page { transition: none !important; }' });
      const real = await tab.screenshot({ clip });
      await page.evaluate((e) => { e.style.visibility = 'hidden'; }); await tab.waitForTimeout(120);
      const picture = await tab.screenshot({ clip });
      await page.evaluate((e) => { e.style.visibility = ''; });
      const far = await alike(real, picture);
      // If the page lay one point beside the picture, how different would they be?
      const { width, height } = await sharp(real).metadata();
      const moved = await alike(await sharp(real).extract({ left: 2, top: 0, width: width - 2, height }).toBuffer(), await sharp(picture).extract({ left: 0, top: 0, width: width - 2, height }).toBuffer());
      check(`page and picture are the same (${id})`, far < 2.6 && far < moved * 0.62, `differ by ${far.toFixed(2)} of 255, moved by one point it would be ${moved.toFixed(2)}`);
      fs.mkdirSync('tests/shots', { recursive: true }); fs.writeFileSync(`tests/shots/swap-${id}-page.png`, real); fs.writeFileSync(`tests/shots/swap-${id}-picture.png`, picture);
      await hold.evaluate((e) => e.remove());
    }
    const said = () => tab.locator('#try [aria-live]').textContent();
    await page.getByRole('button', { name: 'Reload' }).click(); // the keys are there at once
    check('a key says what it sends', /Ctrl \+ R/.test(await said()), await said());
    await page.getByRole('button', { name: 'Code' }).click();
    check('an app key changes the keys', await page.getByRole('button', { name: 'Terminal' }).isVisible(), await said());
    await page.getByRole('button', { name: 'Display' }).click();
    const task = page.getByRole('button', { name: 'Put it under the monitor' });
    await task.click();
    check('a task can be ticked', (await task.getAttribute('aria-pressed')) === 'true', await said());
    const head = page.locator('.hub-window header'); const from = await head.boundingBox();
    await tab.mouse.move(from.x + 60, from.y + 10); await tab.mouse.down(); await tab.mouse.move(from.x + 160, from.y + 40, { steps: 6 }); await tab.mouse.up();
    const to = await head.boundingBox();
    check('the window can be dragged', Math.abs(to.x - from.x - 100) < 4 && Math.abs(to.y - from.y - 30) < 4, `${(to.x - from.x).toFixed(0)}, ${(to.y - from.y).toFixed(0)}`);
    await page.getByRole('button', { name: 'Panel' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); await page.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 6000 }).catch(() => {});
    check('the music can be played, and Play turns the sound on', (await page.getByRole('button', { name: 'Pause' }).isVisible()) && (await tab.getByRole('switch', { name: 'Sound' }).getAttribute('aria-checked')) === 'true', await said());
    await page.getByRole('button', { name: 'Pause' }).click();
    check('the music can be stopped', await page.getByRole('button', { name: 'Play', exact: true }).isVisible(), await said());
    await place(tab, restOf(indexOf('deck'))); await tab.waitForTimeout(700);
    check('the page is gone elsewhere', await page.evaluate((e) => e.inert && getComputedStyle(e).opacity === '0'));
    await place(tab, spans[indexOf('tabs')].from + spans[indexOf('tabs')].size * 0.5); await tab.waitForTimeout(800);
    await page.getByRole('button', { name: 'Panel' }).click(); await tab.waitForTimeout(3400);
    check('in the overview, its buttons lead to the chapters', inRest(await progress(tab), 'panel'));
    check('no errors on the page', !errors.filter((each) => !/Clock/.test(each)).length, errors.filter((each) => !/Clock/.test(each)).join(' | '));
    await browser.close();
  },
  async tour() {
    const { browser, tab } = await open(site.address);
    await settled(tab);
    const [from, to] = [restOf(indexOf('tabs')), restOf(indexOf('try'))];
    const play = (id) => tab.locator(`#${id}`).getByRole('button', { name: 'Play tour' });
    const plays = () => tab.getByRole('button', { name: 'Stop tour' }).isVisible();
    const stands = async () => { await tab.waitForTimeout(60); const a = await progress(tab); await tab.waitForTimeout(700); return Math.abs((await progress(tab)) - a) < 0.0004 && !(await plays()); };
    // From the start: it runs on from there, as fast as everywhere else.
    await play('arrival').click(); await tab.waitForTimeout(3000);
    const one = await progress(tab); await tab.waitForTimeout(3000);
    const two = await progress(tab);
    const speed = ((two - one) * chapters.reduce((sum, { length }) => sum + length, 0)) / 3;
    check('tour: from the start at its one pace', Math.abs(speed - pace) < 3 && (await plays()), `${speed.toFixed(1)} of ${pace}`);
    await tab.mouse.move(700, 450); await tab.mouse.wheel(0, 2);
    check('tour: the wheel stops it at once', await stands());
    await place(tab, from); await tab.waitForTimeout(700); await play('tabs').click(); await tab.waitForTimeout(1500);
    await tab.mouse.click(700, 300);
    check('tour: a click stops it at once', await stands());
    // With keys only: Enter starts it, and the space bar stops it without starting it again.
    await place(tab, from); await tab.waitForTimeout(700); await play('tabs').focus(); await tab.keyboard.press('Shift'); await tab.keyboard.press('Enter'); await tab.waitForTimeout(1500);
    const ran = await plays();
    await tab.keyboard.press('Space');
    check('tour: a key starts it, and a key stops it', ran && (await stands()), await tab.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent));
    // And once to its end, always forward and without jumps.
    await place(tab, from); await tab.waitForTimeout(700); await play('tabs').click();
    const way = await tab.evaluate(() => new Promise((done) => {
      const [began, high] = [performance.now(), innerHeight]; let [last, back, most, ends] = [scrollY, 0, 0, 0];
      const tick = () => { back = Math.max(back, last - scrollY); most = Math.max(most, scrollY - last); last = scrollY; const plays = [...document.querySelectorAll('button')].some((e) => e.textContent === 'Stop tour'); ends = plays ? 0 : ends + 1; if (ends > 5 || performance.now() - began > 70000) done({ seconds: (performance.now() - began) / 1000, back, most: most / high }); else requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
    }));
    const end = await progress(tab);
    check('tour: runs to the hub that can be touched', Math.abs(end - to) < 0.002 && way.back < 1 && way.most < 0.05, `${way.seconds.toFixed(0)} s, largest step ${(way.most * 100).toFixed(1)} % of a screen`);
    await browser.close();
    const phone = await open(site.address, { width: 390, height: 844, touch: true });
    await settled(phone.tab);
    await place(phone.tab, from); await phone.tab.waitForTimeout(900);
    await phone.tab.locator('#tabs').getByRole('button', { name: 'Play tour' }).tap(); await phone.tab.waitForTimeout(1800);
    const [a, on] = [await progress(phone.tab), await phone.tab.getByRole('button', { name: 'Stop tour' }).isVisible()];
    await phone.tab.touchscreen.tap(200, 300); await phone.tab.waitForTimeout(60);
    const b = await progress(phone.tab); await phone.tab.waitForTimeout(700);
    check('tour: a finger stops it at once', on && a > from && Math.abs((await progress(phone.tab)) - b) < 0.0004);
    await phone.browser.close();
  },
  async more() {
    for (const [width, height, touch] of [[1440, 900, false], [390, 844, true]]) {
      const { browser, tab } = await open(site.address, { width, height, touch });
      await settled(tab);
      const faults = [];
      for (const id of ['deck', 'display', 'panel', 'dashhub']) {
        await place(tab, restOf(indexOf(id))); await tab.waitForTimeout(900);
        const button = tab.locator(`#${id}`).getByRole('button', { name: /^Learn more/ });
        const sheet = tab.locator(`#more-${id}`);
        await button.click(); await tab.waitForTimeout(500);
        const box = await sheet.boundingBox();
        if (box.x < 0 || box.x + box.width > width + 1 || box.y < 0 || box.y + box.height > height + 1) faults.push(`${id} does not fit`);
        if (!touch && box.width > width * 0.46) faults.push(`${id} hides the hub`);
        // Only the sheet scrolls, not the page behind it.
        const y = await tab.evaluate(() => scrollY);
        const list = sheet.getByRole('region');
        if (!touch) { await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await tab.mouse.wheel(0, 300); await tab.waitForTimeout(250); if (!(await list.evaluate((e) => e.scrollTop))) faults.push(`${id} cannot be scrolled`); await tab.mouse.move(id === 'panel' ? 300 : 1100, 450); await tab.mouse.wheel(0, 600); await tab.waitForTimeout(350); }
        if (Math.abs((await tab.evaluate(() => scrollY)) - y) > 1) faults.push(`${id}: the page moves behind it`);
        const wide = await list.evaluate((e) => e.scrollWidth > e.clientWidth);
        if (wide) faults.push(`${id} is too wide`);
        if (id === 'deck') await tab.keyboard.press('Escape'); else if (id === 'display') await sheet.getByRole('button', { name: 'Close' }).click(); else await tab.mouse.click(touch ? 200 : id === 'panel' ? 300 : 1200, touch ? 40 : 450); // beside it
        await tab.waitForTimeout(450);
        if (await sheet.isVisible()) faults.push(`${id} does not close`);
        if (!(await button.evaluate((e) => e === document.activeElement))) faults.push(`${id}: the way back is lost`);
      }
      // Afterwards the page scrolls again.
      const y = await tab.evaluate(() => scrollY);
      if (!touch) { await tab.mouse.wheel(0, 300); await tab.waitForTimeout(500); if ((await tab.evaluate(() => scrollY)) < y + 100) faults.push('the page does not scroll any more'); }
      check(`Learn more at ${width} px: opens, scrolls, closes`, !faults.length, faults.join(', '));
      await browser.close();
    }
  },
  async download() {
    const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
    const kinds = [
      ['this PC', {}, /^This PC has Windows 1[01]/],
      ['Firefox', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0', plain: true }, /^For your Windows PC/],
      ['Windows 7', { userAgent: WINDOWS.replace('10.0', '6.1'), plain: true }, /too old/],
      ['Mac', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', plain: true }, /only runs on Windows 10 and 11/],
      ['iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', plain: true, touch: true, width: 390, height: 844 }, /on your Windows PC, not here/],
      ['Android', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', touch: true, width: 390, height: 844 }, /on your Windows PC, not here/],
    ];
    const said = await Promise.all(kinds.map(async ([name, { plain, ...how }, wanted]) => {
      const { browser, tab } = await open('about:blank', how);
      if (plain) await tab.addInitScript((points) => { Object.defineProperty(navigator, 'userAgentData', { value: undefined }); Object.defineProperty(navigator, 'maxTouchPoints', { value: points }); }, how.touch ? 5 : 0);
      await tab.goto(site.address); await tab.waitForTimeout(1500);
      const [text, buttons] = await tab.locator('#download').evaluate((e) => [e.querySelector('.min-h-5').textContent, [...e.querySelectorAll('button, a:not(.link)')].map((b) => b.textContent + (b.disabled ? ' (off)' : ''))]);
      await browser.close();
      const phone = how.touch === true;
      return [name, wanted.test(text) && buttons.some((b) => /Send to my PC|Copy link/.test(b)) === phone && (facts.url ? buttons.includes(facts.label) === !phone : buttons[0] === 'Coming soon (off)'), `${name}: ${text} [${buttons.join(', ')}]`];
    }));
    for (const [name, good, more] of said) check(`download: what ${name} is told`, good, more);
    if (facts.url) {
      // The three buttons of a PC give the installer itself, and on a phone they lead to the end of the film.
      const own = createHash('sha256').update(fs.readFileSync(`../dist/${facts.url.split('/').pop()}`)).digest('hex');
      const { browser, tab } = await open(site.address);
      await settled(tab);
      for (const [where, id] of [['header', 'arrival'], ['#arrival', 'arrival'], ['#download', 'download']]) {
        await place(tab, restOf(indexOf(id))); await tab.waitForTimeout(700);
        const [got] = await Promise.all([tab.waitForEvent('download'), tab.locator(`${where} a[href="${facts.url}"]`).click()]);
        const same = createHash('sha256').update(fs.readFileSync(await got.path())).digest('hex') === own;
        check(`download: the button in ${where} gives the installer`, same && got.suggestedFilename() === facts.url.split('/').pop(), got.suggestedFilename());
      }
      // Beside the download, one press leads to the display that can be used right away.
      await place(tab, 0); await tab.waitForTimeout(500);
      const tries = tab.locator('#arrival a[href="#try"]').filter({ visible: true });
      check('start: on a PC there is one main button, and a quiet one to try the display', (await tries.count()) === 1 && /button-quiet/.test(await tries.getAttribute('class')));
      await tries.click();
      await tab.waitForFunction(() => { const page = document.querySelector('#hub-page'); return page && getComputedStyle(page).visibility === 'visible' && getComputedStyle(page).opacity > 0.9; }, null, { timeout: 8000 }).catch(() => {});
      check('start: it leads to the display that can be used', inRest(await progress(tab), 'try') && (await tab.locator('#try').getByRole('heading', { name: 'Try the display right here' }).isVisible()), `${(await progress(tab)).toFixed(3)}`);
      await browser.close();
      const phone = await open(site.address, { width: 390, height: 844, touch: true });
      await settled(phone.tab);
      const seen = await phone.tab.locator('a[href="#try"], a[download]').evaluateAll((all) => all.filter((e) => e.checkVisibility() && e.closest('header, #arrival')).map((e) => e.textContent));
      check('download: a phone gets something to try instead', seen.join() === 'Try it yourself', seen.join());
      await phone.browser.close();
    }
    const { browser, tab } = await open(`${site.address}#panel`);
    await settled(tab); await tab.waitForTimeout(400);
    check('an address with #panel leads to its resting zone', inRest(await progress(tab), 'panel'));
    await place(tab, 1); await tab.waitForTimeout(700);
    await tab.getByRole('link', { name: 'What is new' }).click(); await tab.waitForTimeout(900);
    const top = await tab.locator('#notes').evaluate((e) => e.getBoundingClientRect().top);
    check('the links below the button lead to the details', top > 40 && top < 200, `${top.toFixed(0)} points from the top`);
    const links = await tab.locator('a[target=_blank]').evaluateAll((all) => all.map((e) => e.href));
    for (const width of [768, 820, 1024]) {
      const own = await open(site.address, { width, height: 900 });
      const [broken, right] = await own.tab.evaluate(() => [[...document.querySelectorAll('header nav ul span')].filter((e) => e.getBoundingClientRect().height > 30).length, innerWidth - [...document.querySelectorAll('header nav a')].at(-1).getBoundingClientRect().right]);
      check(`the header fits in one line at ${width} px`, !broken && right > 16, `${broken} broken, ${right.toFixed(0)} px to the edge`);
      await own.browser.close();
    }
    check('HubMods and its maker on GitHub are linked', ['https://github.com/Hardik0332/HubMods', 'https://github.com/Hardik0332'].every((each) => links.includes(each)));
    check('links to others are safe addresses', links.length >= 4 && links.every((each) => each.startsWith('https://')), [...new Set(links)].join(', '));
    await browser.close();
  },
  async line() {
    const { browser, tab } = await open(site.address);
    await settled(tab);
    // The desk should change as smoothly across the comparison boundary as it
    // does one scroll pixel to either side. Include the mat and the mug.
    const span = spans[indexOf('compare')];
    const length = await tab.evaluate(() => document.getElementById('film').offsetHeight - innerHeight);
    for (const [name, at] of [['entering', compare.arrives[0]], ['leaving', compare.line.at(-1)[0]]]) {
      const edge = Math.floor(length * (span.from + span.size * at));
      const frames = [];
      for (const offset of [-1, 0, 1, 2]) {
        await place(tab, (edge + offset) / length);
        await tab.waitForTimeout(350);
        frames.push(await tab.screenshot({ clip: { x: 280, y: 680, width: 840, height: 150 } }));
      }
      const [left, change, right] = await Promise.all(frames.slice(1).map((frame, i) => alike(frames[i], frame)));
      check(`desk reflections stay continuous when ${name} the comparison`, change < Math.max(5, 2 * left, 2 * right),
        [left, change, right].map((n) => n.toFixed(2)).join(' / '));
    }
    await place(tab, restOf(indexOf('compare')));
    await tab.waitForTimeout(900);
    const handle = tab.getByRole('slider');
    const x = async () => { const box = await handle.boundingBox(); return box.x + box.width / 2; };
    const start = await x();
    check('line rests in the middle', Math.abs(start - 720) < 60, start.toFixed(0));
    const box = await handle.boundingBox();
    await tab.mouse.move(box.x + 24, box.y + 24); await tab.mouse.down(); await tab.mouse.move(box.x - 276, box.y + 24, { steps: 8 }); await tab.mouse.up();
    await tab.waitForTimeout(250);
    const dragged = await x();
    check('line follows the mouse', Math.abs(start - 300 - dragged) < 12, `${start.toFixed(0)} to ${dragged.toFixed(0)}`);
    await handle.focus();
    for (let i = 0; i < 5; i++) await tab.keyboard.press('ArrowRight');
    let keyed = dragged; // while many browsers draw at once, a picture can take a while
    for (let i = 0; i < 8 && keyed - dragged < 200; i++) { await tab.waitForTimeout(250); keyed = await x(); }
    check('line follows the arrow keys', keyed - dragged > 200, `${dragged.toFixed(0)} to ${keyed.toFixed(0)}`);
    await browser.close();
    // With a finger: sideways it moves the line, up and down it scrolls the page.
    const phone = await open(site.address, { width: 390, height: 844, touch: true });
    await settled(phone.tab);
    await place(phone.tab, restOf(indexOf('compare'))); await phone.tab.waitForTimeout(900);
    const finger = await phone.tab.context().newCDPSession(phone.tab);
    const knob = phone.tab.getByRole('slider');
    const swipe = async (dx, dy) => { const b = await knob.boundingBox(); const [x0, y0] = [b.x + 24, b.y + 24]; await finger.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] }); for (let i = 1; i <= 8; i++) { await finger.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + (dx * i) / 8, y: y0 + (dy * i) / 8 }] }); await phone.tab.waitForTimeout(16); } await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await phone.tab.waitForTimeout(400); return [(await knob.boundingBox()).x - b.x]; };
    const y = await phone.tab.evaluate(() => scrollY);
    const [side] = await swipe(-90, 0);
    const kept = Math.abs((await phone.tab.evaluate(() => scrollY)) - y) < 2;
    await swipe(0, -160);
    const scrolled = (await phone.tab.evaluate(() => scrollY)) - y;
    check('line follows a finger, which can still scroll the page', Math.abs(side + 90) < 14 && kept && scrolled > 60, `${side.toFixed(0)} points to the side, then scrolled by ${scrolled.toFixed(0)}`);
    await phone.browser.close();
  },
  async keys() {
    const { browser, tab } = await open(site.address);
    await settled(tab);
    const y = () => tab.evaluate(() => scrollY);
    let before = await y();
    for (const key of ['PageDown', 'Space', 'ArrowDown', 'End', 'Home']) {
      await tab.keyboard.press(key); await tab.waitForTimeout(900);
      const now = await y();
      check(`key ${key} scrolls`, key === 'Home' ? now < 5 : now > before + 20, `${before.toFixed(0)} to ${now.toFixed(0)}`);
      before = now;
    }
    const seen = [];
    for (let i = 0; i < 14; i++) {
      await tab.keyboard.press('Tab'); await tab.waitForTimeout(260);
      seen.push(await tab.evaluate(() => { const e = document.activeElement; const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { name: (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 28), shown: r.width > 0 && r.top >= -1 && r.bottom <= innerHeight + 1, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2 }; }));
    }
    const bad = seen.filter(({ shown, ring }) => !shown || !ring);
    check('Tab: everything is visible and has a ring', !bad.length, bad.length ? JSON.stringify(bad) : seen.map(({ name }) => name).join(', '));
    await browser.close();
  },
  async contrast() {
    await Promise.all([[1440, 900, false, false], [390, 844, true, false], [844, 390, true, false], [1366, 625, false, false], [1440, 900, false, true], [390, 844, true, true], [1366, 625, false, true]].map(async ([width, height, touch, dark]) => {
      const { browser, tab } = await open(site.address, { width, height, touch, dark });
      await settled(tab);
      let worst = [99, ''];
      for (let i = 0; i < chapters.length; i++) {
        if (chapters[i].id === 'dive') continue;
        await place(tab, restOf(i)); await tab.waitForTimeout(900);
        const texts = await tab.evaluate(() => [...document.querySelectorAll('[data-read=true] .lines :is(p, h1, h2, li, span, .button-quiet)')].filter((e) => !e.querySelector('p, li, span') && e.textContent.trim() && e.checkVisibility() && (e.matches('.button-quiet') || !e.closest('button, .bg-ink, .app, .mini'))).map((e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(); const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(e).color; c.fillRect(0, 0, 1, 1); return { text: e.textContent.slice(0, 30), x: b.x, y: b.y, w: b.width, h: b.height, size: parseFloat(getComputedStyle(e).fontSize), colour: [...c.getImageData(0, 0, 1, 1).data] }; }));
        await tab.addStyleTag({ content: '.lines > * { visibility: hidden }' }).then((tag) => tag.evaluate((e) => { e.id = 'hide'; }));
        const shot = sharp(await tab.screenshot());
        await tab.evaluate(() => document.getElementById('hide').remove());
        const light = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
        for (const { text, x, y, w, h, size, colour } of texts) {
          const area = { left: Math.max(0, Math.round(x)), top: Math.max(0, Math.round(y)), width: Math.round(Math.min(w, width - x)), height: Math.round(Math.min(h, height - y)) };
          if (area.width < 4 || area.height < 4) continue;
          const { data } = await shot.clone().extract(area).removeAlpha().raw().toBuffer({ resolveWithObject: true });
          const all = [];
          for (let k = 0; k < data.length; k += 3) {
            const under = [data[k], data[k + 1], data[k + 2]];
            const alpha = colour[3] / 255;
            const over = colour.slice(0, 3).map((v, m) => (alpha < 1 ? v : v)).map((v, m) => v * alpha + under[m] * (1 - alpha));
            const [a, b] = [light(over), light(under)];
            all.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
          }
          all.sort((a, b) => a - b);
          const low = all[Math.floor(all.length * 0.02)] / (size >= 24 ? 3 / 4.5 : 1); // large text may be weaker
          if (low < worst[0]) worst = [low, `${chapters[i].id}: “${text}”`];
        }
      }
      check(`contrast of all texts at ${width} px, ${dark ? 'dark' : 'light'} (4.5 is needed)`, worst[0] >= 4.5, `lowest ${worst[0].toFixed(1)}, ${worst[1]}`);
      await browser.close();
    }));
  },
  async theme() {
    // Follows the system at first, then the visitor.
    const { browser, tab, errors } = await open(site.address, { dark: true });
    const mode = () => tab.evaluate(() => document.documentElement.dataset.theme);
    check('dark mode: follows the system', (await mode()) === 'dark');
    await settled(tab);
    // The bare wall on the right, and the strips of light on the left, far from texts: how bright they are.
    await place(tab, 0.9999); await tab.waitForTimeout(900);
    const part = async (clip, share) => { const { data } = await sharp(await tab.screenshot({ clip })).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const all = []; for (let i = 0; i < data.length; i += 3) all.push((data[i] + data[i + 1] + data[i + 2]) / 3); all.sort((a, b) => a - b); return all[Math.floor(all.length * share)]; };
    const bright = async () => [await part({ x: 1355, y: 400, width: 75, height: 140 }, 0.5), await part({ x: 10, y: 320, width: 200, height: 130 }, 0.98)];
    const evening = await bright();
    const button = tab.getByRole('switch', { name: 'Dark mode' });
    await button.click(); await tab.waitForTimeout(1900);
    const day = await bright();
    check('dark mode: lamps on and room dark, light mode: room bright', evening[0] < 70 && evening[1] > 190 && day[0] > evening[0] + 25, `evening ${evening.map(Math.round)}, day ${day.map(Math.round)} of 255, middle and brightest`);
    const paper = () => tab.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
    check('dark mode: the switch changes the page too', (await mode()) === 'light' && (await paper()) === 'rgb(245, 245, 247)' && (await button.getAttribute('aria-checked')) === 'false', await paper());
    await place(tab, 0); await tab.waitForTimeout(300);
    await tab.reload(); await tab.waitForTimeout(400);
    check('dark mode: the choice is kept', (await mode()) === 'light');
    await settled(tab);
    await calmAir(tab); await place(tab, 0.001); await tab.waitForTimeout(300); await place(tab, 0); await tab.waitForTimeout(900);
    const [there, twice] = [await tab.screenshot(), []];
    for (let i = 0; i < 2; i++) { await button.click(); await tab.waitForTimeout(2600); twice.push(await mode()); }
    const far = await alike(there, await tab.screenshot());
    check('dark mode: there and back is the same picture', far < 0.6 && twice.join() === 'dark,light', `differs by ${far.toFixed(2)} of 255`);
    // Only the picture for this mode is loaded.
    const loaded = await tab.evaluate(() => performance.getEntriesByType('resource').map(({ name }) => name).filter((name) => name.includes('/posters/')).map((name) => name.split('/').pop()));
    check('light mode: does not load the evening picture first', loaded[0] === 'start-middle.webp', loaded.join(', '));
    check('dark mode: no errors', !errors.filter((each) => !/Clock/.test(each)).length, errors.filter((each) => !/Clock/.test(each)).join(' | '));
    await browser.close();
  },
  async sizes() {
    for (const [width, height, touch] of [[390, 844, true], [844, 390, true], [667, 375, true], [1366, 625, false], [1280, 800, false], [1536, 730, false], [768, 1024, true], [1440, 900, false], [2560, 1440, false]]) {
      const { browser, tab } = await open(site.address, { width, height, touch });
      await settled(tab);
      const bad = await tab.evaluate(() => {
        const out = [];
        if (document.documentElement.scrollWidth > innerWidth) out.push(`page is ${document.documentElement.scrollWidth} wide`);
        // On a phone, anything that sticks out makes the whole page smaller.
        if (Math.abs(innerWidth - screen.width) > 1 || visualViewport.scale !== 1) out.push(`something sticks out: the page is ${innerWidth} wide on a screen of ${screen.width}`);
        for (const each of document.querySelectorAll('header a, header button')) { const r = each.getBoundingClientRect(); if (r.width && (r.right > innerWidth || r.left < 0)) out.push(`${each.textContent} is outside`); }
        for (const lines of document.querySelectorAll('.lines')) {
          const all = [...lines.children].map((e) => e.getBoundingClientRect()).filter((r) => r.width);
          const [left, right, high] = [Math.min(...all.map((r) => r.left)), Math.max(...all.map((r) => r.right)), Math.max(...all.map((r) => r.bottom)) - Math.min(...all.map((r) => r.top))];
          if (left < 0 || right > innerWidth + 1 || high > innerHeight - (innerHeight < 520 ? 56 : 100)) out.push(`${lines.querySelector('h1, h2')?.textContent} does not fit`);
        }
        return out;
      });
      // In the wide views, no text may lie on the monitor's picture: its corners, through the same camera.
      const way = wayFor(width / height, shapeOf(width, height));
      const [camera, pose] = [new THREE.PerspectiveCamera(), newPose()];
      camera.aspect = width / height;
      for (const id of ['compare', 'how', 'download']) {
        way(viewAt(restOf(indexOf(id))), pose); aim(camera, pose);
        const points = [[-0.4, 0.515], [0.4, 0.515], [-0.4, 0.17], [0.4, 0.17]].map(([x, y]) => { const v = new THREE.Vector3(x, y, -0.09 + (x * x) / 3.8).project(camera); return [((v.x + 1) / 2) * width, ((1 - v.y) / 2) * height]; });
        const [left, right, top, low] = [Math.min(points[0][0], points[2][0]), Math.max(points[1][0], points[3][0]), Math.min(points[0][1], points[1][1]), Math.max(points[2][1], points[3][1])];
        await place(tab, restOf(indexOf(id))); await tab.waitForTimeout(500);
        const over = await tab.evaluate(([id, left, right, top, low]) => [...document.querySelectorAll(`#${id} .lines :is(h1, h2, p, li, button, a)`)].filter((e) => e.checkVisibility() && !e.closest('.sr-only')).filter((e) => { const range = document.createRange(); range.selectNodeContents(e); return [...range.getClientRects()].some((r) => r.width && r.right > left + 2 && r.left < right - 2 && r.bottom > top + 2 && r.top < low - 2); }).map((e) => e.textContent.slice(0, 24)), [id, left, right, top, low]);
        if (over.length) bad.push(`${id}: “${over[0]}” lies on the monitor`);
      }
      check(`fits at ${width} x ${height}`, !bad.length, bad.join(', '));
      await browser.close();
    }
  },
  async without() {
    // No 3D: every moment has its own picture, by day and in the evening, wide and tall.
    for (const [width, height, touch, dark] of [[1440, 900, false, false], [390, 844, true, true]]) {
      const { browser, tab, errors } = await open(site.address, { width, height, touch, dark, more: ['--disable-3d-apis'] });
      await tab.waitForTimeout(1200);
      const seen = [];
      for (const { key, index, progress } of stills) {
        await place(tab, progress); await tab.waitForTimeout(450);
        seen.push(await tab.evaluate(([key, id]) => { const all = [...document.querySelectorAll('.still:last-child img, #film .absolute > div:not(.still):only-child img')].filter((e) => e.checkVisibility() && e.complete && e.naturalWidth); const read = document.querySelector(`#${id} [data-read=true]`); return { key, picture: all.at(-1)?.currentSrc.split('/').pop() ?? '', text: Boolean(read) || id === 'dive' }; }, [key, chapters[index].id]));
      }
      const bad = seen.filter(({ picture, text }) => !picture || !text);
      check(`without 3D at ${width} px${dark ? ', dark' : ''}: a picture and text for each of ${stills.length} moments`, !bad.length && new Set(seen.map(({ picture }) => picture)).size >= stills.length - 2, bad.length ? JSON.stringify(bad) : seen[4].picture);
      if (!touch) {
        const { from, size } = spans[indexOf('compare')];
        await place(tab, from + size * 0.54); await tab.waitForTimeout(700);
        const line = tab.getByRole('slider');
        const box = await line.boundingBox();
        await tab.mouse.move(box.x + 24, box.y + 24); await tab.mouse.down(); await tab.mouse.move(box.x + 224, box.y + 24, { steps: 5 }); await tab.mouse.up(); await tab.waitForTimeout(200);
        const old = await tab.evaluate(() => { const e = [...document.querySelectorAll('[style*="--old"]')][0]; return parseFloat(getComputedStyle(e).getPropertyValue('--old')); });
        check('without 3D: the line of Before and after can be moved', Math.abs((await line.boundingBox()).x - box.x - 200) < 3 && Math.abs(old - (box.x + 224) / 14.4) < 0.5, `${old.toFixed(1)} % of the width`);
        await place(tab, restOf(indexOf('try'))); await tab.waitForTimeout(700);
        const page = tab.locator('#hub-page');
        const real = await tab.screenshot(); await page.evaluate((e) => { e.style.visibility = 'hidden'; }); await tab.waitForTimeout(100);
        const far = await alike(real, await tab.screenshot()); await page.evaluate((e) => { e.style.visibility = ''; });
        await page.getByRole('button', { name: 'Reload' }).click();
        check('without 3D: the hub lies on its picture and can be touched', far < 2.5 && /Ctrl \+ R/.test(await tab.locator('#try [aria-live]').textContent()), `differs by ${far.toFixed(2)} of 255`);
      }
      check(`without 3D at ${width} px: no errors`, !errors.filter((each) => !/Clock|WebGL/.test(each)).length, errors.filter((each) => !/Clock|WebGL/.test(each)).slice(0, 2).join(' | '));
      await browser.close();
    }
  },
  async calm() {
    // Less motion: the camera stands still for each beat, and each beat has its own moment.
    const { browser, tab } = await open(site.address, { reducedMotion: 'reduce' });
    await settled(tab);
    const shots = {};
    for (const [id, spots] of [['deck', [0.1, 0.28, 0.4, 0.7]], ['display', [0.2, 0.5, 0.8]], ['panel', [0.2, 0.5, 0.8]]]) {
      const { from, size } = spans[indexOf(id)];
      shots[id] = [];
      for (const at of spots) { await place(tab, from + size * at); await tab.waitForTimeout(650); shots[id].push(await tab.screenshot({ clip: { x: 640, y: 60, width: 800, height: 740 } })); }
    }
    const still = await alike(shots.deck[0], shots.deck[1]);
    const next = [await alike(shots.deck[1], shots.deck[2]), await alike(shots.deck[2], shots.deck[3]), await alike(shots.display[0], shots.display[1]), await alike(shots.display[1], shots.display[2]), await alike(shots.panel[0], shots.panel[1]), await alike(shots.panel[1], shots.panel[2])];
    check('less motion: nothing moves within a beat, and every beat shows its own moment', still < 0.05 && next.every((each) => each > 0.1), `within ${still.toFixed(2)}, between ${next.map((each) => each.toFixed(1)).join(', ')} of 255`);
    check('less motion: no tour that plays by itself', !(await tab.getByRole('button', { name: 'Play tour' }).first().isVisible()));
    const { from, size } = spans[indexOf('panel')];
    await place(tab, from + size * 0.5); await tab.waitForTimeout(700);
    const clip = { x: 0, y: 60, width: 640, height: 700 }; const one = await tab.screenshot({ clip }); await tab.waitForTimeout(500);
    check('less motion: the fans do not turn', (await alike(one, await tab.screenshot({ clip }))) < 0.02);
    await browser.close();
  },
  async sharp() {
    // A phone that saves power shows 30 pictures a second, whatever the page does: it stays sharp.
    const { browser, tab } = await open('about:blank', { width: 390, height: 844, scale: 3, touch: true });
    await tab.addInitScript(() => { let next = 0; window.requestAnimationFrame = (act) => { const now = performance.now(); next = Math.max(next, now); const at = Math.ceil(next / 33.3) * 33.3; return setTimeout(() => act(performance.now()), Math.max(1, at - now + (at - now < 2 ? 33.3 : 0))); }; window.cancelAnimationFrame = clearTimeout; });
    await tab.goto(site.address); await settled(tab);
    // The points of the canvas for each one of the page, and the step of sharpness.
    const now = () => tab.evaluate(() => [+(document.querySelector('#film canvas').width / innerWidth).toFixed(2), parseInt(document.documentElement.dataset.step, 10)]);
    const [first, seen] = [(await now())[1], []];
    for (let i = 0; i < 260; i++) { await tab.evaluate((i) => scrollBy(0, i % 200 < 100 ? 12 : -12), i); await tab.waitForTimeout(40); if (i % 10 === 0) seen.push(await now()); }
    const end = await now();
    check('a browser with few pictures: does not get coarser when that does not help', end[1] <= first, `began on step ${first}, saw ${[...new Set(seen.map(([, step]) => step))].join(', ')}, ends on ${end[1]}`);
    check('a slow phone: the canvas has every point of the screen, in every step', seen.every(([ratio]) => ratio === 3), `least ${Math.min(...seen.map(([ratio]) => ratio))}`);
    await browser.close();
    // The slowest step, standing still, against the first: what is behind the hub is as clear.
    const clear = async (step) => {
      const { browser, tab } = await open(site.address, { width: 390, height: 844, scale: 3, touch: true });
      await settled(tab); await calmAir(tab);
      await tab.evaluate((detail) => dispatchEvent(new CustomEvent('hubmods-step', { detail })), step);
      await place(tab, restOf(indexOf('setup'))); await tab.waitForTimeout(1600);
      const clip = { x: 150, y: 330, width: 220, height: 200 };
      const edges = async () => { const { data, info } = await sharp(await tab.screenshot({ clip })).greyscale().raw().toBuffer({ resolveWithObject: true }); let sum = 0; for (let i = 1; i < data.length; i++) if (i % info.width) sum += Math.abs(data[i] - data[i - 1]); return sum / data.length; };
      const still = await edges();
      await tab.evaluate(() => { let k = 0; window.shake = setInterval(() => scrollBy(0, k++ % 2 ? 2 : -2), 8); }); await tab.waitForTimeout(400); // on the move
      const moving = await edges();
      await browser.close();
      return { still, moving };
    };
    const [slow, fast] = [await clear(-1), await clear(0)];
    check('a slow phone: standing still, the monitor is as clear as on a fast one', slow.still > fast.still * 0.95, `${slow.still.toFixed(2)} and ${fast.still.toFixed(2)}`);
    check('a slow phone: on the move, it stays clear too', slow.moving > fast.still * 0.7, `${slow.moving.toFixed(2)} of ${fast.still.toFixed(2)}`);
    const own = await open(site.address, { width: 412, height: 860, scale: 2.625, touch: true });
    await own.tab.waitForSelector('html[data-awake=yes]', { state: 'attached' });
    const wide = await own.tab.evaluate(() => document.querySelector('#film canvas').width);
    check('a phone starts with every point its screen has', Math.abs(wide - 412 * 2.625) < 2, `${wide} of ${412 * 2.625}`);
    await own.browser.close();
  },
  async lost() {
    // The graphics card takes everything back: the film goes on as pictures, and the 3D returns.
    const { browser, tab } = await open(site.address);
    await settled(tab);
    await place(tab, restOf(indexOf('panel'))); await tab.waitForTimeout(800);
    await tab.evaluate(() => document.querySelector('#film canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await tab.waitForTimeout(700);
    const picture = await tab.evaluate(() => [...document.querySelectorAll('#film img')].filter((e) => e.checkVisibility()).map((e) => e.currentSrc.split('/').pop()));
    const gone = await tab.locator('#film canvas').count();
    await tab.waitForTimeout(6500);
    const back = await tab.evaluate(() => { const e = document.querySelector('#film canvas'); return Boolean(e) && !e.getContext('webgl2').isContextLost() && getComputedStyle(e.closest('.transition-opacity')).opacity === '1'; });
    check('3D lost: goes on as pictures, and comes back', picture.some((each) => /^panel/.test(each)) && !gone && back, `${picture.join(', ')}; back: ${back}`);
    await browser.close();
    const wrong = await open(`${site.address}not-there`);
    check('a wrong address has a page of its own', (await wrong.tab.getByRole('heading', { level: 1 }).textContent()) === 'There is no page here' && (await wrong.tab.getByRole('link', { name: 'Go to the start' }).getAttribute('href')) === '/');
    await wrong.browser.close();
  },
};
const wanted = process.argv.slice(2);
const run = ([name, job]) => job().catch((error) => check(name, false, String(error).slice(0, 300)));
const all = Object.entries(jobs).filter(([name]) => !wanted.length || wanted.includes(name));
// These count seconds, so little or nothing else may draw meanwhile. The others run five at a time.
const TIMED = [['lazy'], ['tour', 'keys'], ['page', 'more'], ['sharp']];
const rest = all.filter(([name]) => !TIMED.flat().includes(name));
await Promise.all(Array.from({ length: 5 }, async () => { for (let each = rest.shift(); each; each = rest.shift()) await run(each); }));
for (const group of TIMED) await Promise.all(all.filter(([name]) => group.includes(name)).map(run));
site.close();
for (const row of rows) console.log(row.join('  '));
const faults = rows.filter(([state]) => state === 'FAULT').length;
console.log(faults, 'faults of', rows.length);
process.exit(faults ? 1 : 0); // also closes what a fault left open
