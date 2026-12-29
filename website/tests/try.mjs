// Uses everything in the window of the app below the film, as a visitor would: node tests/try.mjs [pc|phone]
// With `pictures`, it only makes the two pictures that are seen until the window is loaded (public/app/window-*.webp).
import sharp from 'sharp';
import { open, serve } from './site.mjs';

const site = await serve();
const only = process.argv[2];
let bad = 0;
let all = 0;

async function begin(phone, more = {}) {
  const { browser, tab, errors } = await open(site.address, { ...(phone ? { width: 390, height: 844, touch: true, scale: 2 } : { width: 1440, height: 900 }), reducedMotion: 'reduce', ...more });
  // The film gets its full length a moment after the start.
  for (let i = 0; i < 40 && !(await tab.locator('.try-window iframe').count()); i++) { await tab.evaluate(() => document.getElementById('app').scrollIntoView()); await tab.waitForTimeout(250); }
  await tab.evaluate(() => document.getElementById('app').scrollIntoView());
  const app = tab.frameLocator('iframe[title="HubMods, to try"]');
  const hub = app.frameLocator('#preview');
  await hub.locator('.hub').first().waitFor();
  await tab.waitForTimeout(900);
  return { browser, tab, errors, app, hub };
}

if (only === 'pictures') {
  await Promise.all([[false, 'deck', { width: 1440, height: 900, scale: 2 }], [true, 'narrow', { scale: 3 }]].map(async ([phone, name, more]) => {
    const { browser, tab } = await begin(phone, more);
    await tab.addStyleTag({ content: '.try-window p, header { display: none !important; }' });
    await tab.mouse.move(2, 2);
    const { width } = await tab.locator('.try-inside').boundingBox();
    const picture = sharp(await tab.locator('.try-inside').screenshot({ animations: 'disabled' }));
    const { size, height } = await picture.resize(phone ? 1050 : 2160).webp({ quality: 84 }).toFile(`public/app/window-${name}.webp`);
    console.log(name, width, 'wide,', height, 'high,', Math.round(size / 1024), 'KB');
    await browser.close();
  }));
  site.close();
  process.exit();
}

async function round(phone) {
  const { browser, tab, errors, app, hub } = await begin(phone);
  const where = phone ? 'phone' : 'PC';
  const check = (what, yes, more = '') => { all++; if (!yes) bad++; console.log(yes ? 'ok   ' : 'FAULT', `${where}: ${what}`, yes ? '' : more); };
  /** In the middle of the screen: the page's own header lies over the top of it. */
  const press = async (it) => { await it.evaluate((element) => element.scrollIntoView({ block: 'center' })); await (phone ? it.tap() : it.click()); };
  const text = (it) => it.innerText();
  const said = () => tab.locator('.try-window [role=status]').innerText();
  const soon = async (what, look, long = 4000) => { const end = Date.now() + long; let last; do { try { last = await look(); if (last) return check(what, true); } catch (error) { last = error.message.slice(0, 200); } await tab.waitForTimeout(80); } while (Date.now() < end); check(what, false, String(last)); };
  const set = (it, value) => it.evaluate((element, to) => { element.value = to; element.dispatchEvent(new Event('input', { bubbles: true })); element.dispatchEvent(new Event('change', { bubbles: true })); }, value);
  const tabTo = (name) => press(app.locator(`#tab-${name}`));
  const mode = () => hub.locator('[data-mode]').getAttribute('data-mode');
  const keys = () => hub.locator('.hub-key').count();

  // ---- Deck
  for (const [layout, count] of [['mk2', 15], ['neo', 8], ['plus', 8], ['plusxl', 36], ['custom', 18], ['xl', 32]]) {
    await press(app.locator(`#layouts label:has([value=${layout}])`));
    await soon(`layout ${layout} has ${count} keys`, async () => (await keys()) === count);
    const out = await hub.locator('.board').evaluate((board) => [...board.querySelectorAll('.hub-key, .hub-turn, .board-strip, .board-point')].filter((each) => { const a = each.getBoundingClientRect(); return a.left < -0.5 || a.top < -0.5 || a.right > 1024.5 || a.bottom > 600.5; }).length);
    check(`layout ${layout}: everything is on the glass`, !out, `${out} outside`);
    if (layout === 'custom') {
      await press(app.locator('#picker button[aria-label="4 columns, 2 rows"]'));
      await soon('custom: 4 x 2 has 8 keys', async () => (await keys()) === 8);
    }
    if (layout === 'neo') {
      const before = await hub.locator('.hub-key').first().innerText();
      await press(hub.getByRole('button', { name: 'Next page' }));
      await soon('info bar: the next page has other keys', async () => (await hub.locator('.hub-key').first().innerText()) !== before);
      await press(hub.getByRole('button', { name: 'Page before' }));
    }
    if (layout === 'plus') {
      const dial = hub.getByRole('slider', { name: 'Volume' });
      const before = await dial.getAttribute('aria-valuetext');
      await dial.evaluate((element) => element.scrollIntoView({ block: 'center' }));
      const { x, y, width, height } = await dial.boundingBox();
      await tab.mouse.move(x + width / 2, y + 4); await tab.mouse.down(); await tab.mouse.move(x + width - 4, y + height / 2, { steps: 8 }); await tab.mouse.up();
      await soon('dials: turning changes the volume', async () => (await dial.getAttribute('aria-valuetext')) !== before);
      await press(hub.getByRole('slider', { name: 'Scroll' }));
      await soon('dials: pressing does something', async () => /press the dial/.test(await said()));
    }
  }
  await press(hub.getByRole('button', { name: 'Commands' }));
  await soon('a key says what the PC gets', async () => { const now = await said(); return /Ctrl \+ Shift \+ P/.test(now) || Promise.reject(new Error(`it says: ${now}`)); });
  await press(hub.getByRole('button', { name: 'Browser' }));
  await soon('a key opens another app, and the keys follow', async () => (await hub.getByRole('button', { name: 'New tab' }).count()) === 1);
  await press(app.locator('summary', { hasText: 'Look' }));
  await set(app.locator('#gap'), 30);
  await soon('gap', async () => (await hub.locator('.board-keys').evaluate((each) => getComputedStyle(each).columnGap)) === '30px');
  await set(app.locator('#radius'), 50);
  await soon('corners', async () => (await hub.locator('.hub-key').first().evaluate((each) => each.style.borderRadius)) === '50%');
  await set(app.locator('#background'), '#204060');
  await soon('background', async () => (await hub.locator('.board').evaluate((each) => getComputedStyle(each).backgroundColor)) === 'rgb(32, 64, 96)');
  await press(app.locator('summary', { hasText: 'Dim clock' }));
  await app.locator('#clock-when').selectOption('always');
  await soon('dim clock is seen after it was chosen', async () => (await hub.locator('.hub-night').count()) === 1);
  await press(hub.locator('.hub-night'));
  await soon('the first touch brings the keys back', async () => (await hub.locator('.hub-night').count()) === 0);
  check('the text beside it follows', (await text(app.locator('#clock-now'))) === 'After 5 min');
  await press(app.locator('#choose-apps'));
  await app.locator('#apps label', { hasText: 'Word' }).waitFor();
  await press(app.locator('#apps label', { hasText: 'Word' }));
  await press(app.locator('#choose-apps'));
  await soon('keys for Word are added, and the display shows them', async () => (await hub.getByRole('button', { name: 'Heading 1' }).count()) === 1 && /^Done/.test(await text(app.locator('#apps-text'))));

  // ---- Stop and Show
  await press(app.locator('#now-button'));
  await soon('Stop: the display has its own clock again', async () => (await text(app.locator('#now-button'))) === 'Show on my screen' && /own clock/.test(await text(app.locator('#screen-link span'))));
  await press(app.locator('#now-button'));
  await soon('Show: connects, opens, is there', async () => /On your screen now/.test(await text(app.locator('#now-text'))), 5000);

  // ---- Display
  await tabTo('display');
  check('another tab says what the screen shows', /Your screen shows the deck/.test(await text(app.locator('#elsewhere'))));
  await press(app.locator('#now-button'));
  await soon('Display is on the screen', async () => (await mode()) === 'display');
  await press(hub.getByRole('button', { name: 'Calculator', exact: true }));
  for (const name of ['7', 'times', '6', 'equals']) await press(hub.getByRole('button', { name, exact: true }));
  await soon('the calculator counts', async () => (await text(hub.locator('.hub-sum output'))) === '42');
  const header = hub.locator('.hub-window', { hasText: 'Calculator' }).locator('header');
  await header.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const from = await header.boundingBox();
  await tab.mouse.move(from.x + 20, from.y + from.height / 2); await tab.mouse.down(); await tab.mouse.move(from.x + 90, from.y + 20, { steps: 6 }); await tab.mouse.up();
  await soon('a window can be moved', async () => Math.abs((await header.boundingBox()).x - from.x) > 40);
  await press(app.locator('#monitors label', { hasText: 'Copy of screen 1' }));
  await soon('a copy of the main screen', async () => (await hub.locator('img[alt^="A copy"]').count()) === 1);
  await press(app.locator('#monitors label', { hasText: 'Extra monitor' }));
  await soon('the extra monitor again', async () => (await hub.locator('.hub-task').count()) === 1);
  await press(app.locator('label', { hasText: 'Touches control Windows' }));
  await press(hub.getByRole('button', { name: 'The display. Touch is off' }));
  await soon('touch off', async () => /Touch is off/.test(await said()));
  await press(app.locator('#touch-on'));
  await soon('touch on', async () => (await hub.getByRole('button', { name: 'The display. Touch is off' }).count()) === 0);
  await app.locator('#quality').selectOption('50');
  await soon('quality', async () => /Videos/.test(await said()));
  await press(app.locator('#arrange')); await soon('place it in Windows', async () => /display settings/.test(await said()));
  await press(app.locator('#remove-extra'));
  await soon('removing the extra monitor brings the deck back', async () => (await mode()) === 'deck' && (await app.locator('#add-extra').count()) === 1);
  await press(app.locator('#add-extra'));
  await soon('adding it again', async () => (await app.locator('#extra-tools').isVisible()), 6000);
  await press(app.locator('#now-button'));
  await soon('and showing it', async () => (await mode()) === 'display');

  // ---- Panel, reached with the small button on the display
  await press(hub.locator('.hub-ways').getByRole('button', { name: 'Panel' }));
  await soon('a small button switches the display and the tab', async () => (await mode()) === 'panel' && (await app.locator('#tab-panel').getAttribute('aria-selected')) === 'true');
  await press(app.locator('label', { hasText: '12-hour' }));
  await soon('12-hour clock', async () => /\d(AM|PM)/.test(await text(hub.locator('.hub-panel'))));
  await press(hub.getByRole('button', { name: 'Clock with 24 hours' }));
  await soon('changed on the panel, the window follows', async () => app.locator('[name=hours][value="24"]').isChecked());
  for (const [name, wide] of [['Small', 1024], ['Large', 1229], ['Huge', 1434], ['Medium', 1024]]) {
    await press(app.locator('#panel-zoom label', { hasText: name }));
    await soon(`size ${name}`, async () => Math.abs((await hub.locator('.hub-room').evaluate((room) => room.scrollWidth)) - wide) < 3);
  }
  await press(hub.getByRole('button', { name: 'Play', exact: true }));
  await soon('Play: the song is heard, and the switch of the page follows', async () => (await hub.getByRole('button', { name: 'Pause', exact: true }).count()) === 1, 8000);
  await press(hub.getByRole('button', { name: 'Next song' }));
  await soon('the next song', async () => /Clair de lune/.test(await text(hub.locator('.hub-panel'))));
  await press(hub.getByRole('button', { name: 'More about Processor' }));
  await soon('more about the processor', async () => /seconds/.test(await text(hub.locator('.hub-more'))));
  await press(app.locator('label', { hasText: 'My screen draws' })); await soon('smoothness', async () => /sends pictures/.test(await said()));
  await press(app.locator('#set-up-panel')); await soon('choose what it shows', async () => /PhoneBox opens/.test(await said()));

  // ---- DashHub
  await tabTo('dashhub');
  await press(app.locator('#now-button'));
  await soon('DashHub is on the screen, and the song goes on', async () => (await mode()) === 'dashhub' && (await hub.getByRole('button', { name: 'Pause', exact: true }).count()) === 1, 6000);
  for (const [name, wanted] of [['Lights', 'Shelf'], ['Voice chat', 'Juno'], ['Music', 'Prelude in C'], ['First page', 'Desk lamp']]) { await press(hub.getByRole('button', { name, exact: true })); await soon(`DashHub: ${name}`, async () => (await text(hub.locator('.hub-dash'))).includes(wanted)); }
  await press(app.locator('#set-up-dashhub')); await soon('DashHub: choose what it shows', async () => /DashHub opens/.test(await said()));
  await press(app.locator('#copy-smooth')); await soon('copies the lines', async () => (await text(app.locator('#copy-smooth'))) === 'Copied');

  // ---- Settings
  await tabTo('settings');
  await press(app.locator('#search'));
  await app.locator('#hubs button', { hasText: 'Kitchen display' }).waitFor();
  await press(app.locator('#hubs button', { hasText: 'Kitchen display' }));
  await tabTo('dashhub');
  await soon('another display was found and chosen', async () => /Kitchen display/.test(await text(app.locator('#screen-link'))) && /Connected/.test(await text(app.locator('#screen-link'))), 6000);
  await tabTo('settings');
  await press(app.locator('label:has(#switch-panel)'));
  await soon('a small button less on the display', async () => (await hub.locator('.hub-ways button').count()) === 2);
  await press(app.locator('label:has(#autostart)')); await soon('start with Windows', async () => /when you open it/.test(await said()));
  await press(app.locator('#log')); await soon('the log', async () => /log opens/.test(await said()));
  await soon('what HubMods uses', async () => (await app.locator('#usage > div').count()) === 2);
  await press(app.locator('#look-now'));
  await soon('looks for updates and finds one', async () => /PhoneBox 0.13.8/.test(await text(app.locator('#updates'))), 5000);
  await press(app.locator('#updates button', { hasText: 'Update' }));
  await soon('installs it', async () => /0.13.8, the newest/.test(await text(app.locator('#versions'))), 12000);
  await press(tab.getByRole('button', { name: 'A tablet joins' }));
  await press(app.locator('#joining button', { hasText: 'Allow' }));
  await soon('a tablet is allowed', async () => /Android tablet/.test(await text(app.locator('#screens'))));
  await press(app.locator('#screens button'));
  await soon('and removed', async () => (await app.locator('#screens > div').count()) === 0);

  // ---- the frame of the window
  if (await app.locator('#tab-panel').count()) await tabTo('panel');
  await press(tab.getByRole('button', { name: 'Make the window as large as possible' }));
  await soon('the window fills the screen', async () => { const box = await tab.locator('.try-window').boundingBox(); const view = tab.viewportSize(); return box.width === view.width && box.height === view.height; });
  const fits = await app.locator('body').evaluate((body) => body.scrollWidth - body.ownerDocument.documentElement.clientWidth);
  check('nothing is wider than the window', fits <= 0, fits);
  await tab.screenshot({ path: `tests/shots/try-${phone ? 'phone' : 'pc'}-large.png` });
  await tab.keyboard.press('Escape');
  await soon('Escape brings it back', async () => (await tab.locator('.try-window').evaluate((each) => getComputedStyle(each).position)) === 'relative');
  await press(tab.getByRole('button', { name: 'Close the window' }));
  await press(tab.getByRole('button', { name: /next to the clock/ }));
  await soon('closed and opened again', async () => (await app.locator('#tab-panel').getAttribute('aria-selected')) === 'true');
  await tabTo('settings');
  await press(app.locator('#quit'));
  await soon('quit', async () => /has ended/.test(await said()));
  await press(tab.locator('.try-window').getByRole('button', { name: 'HubMods', exact: true }));

  // ---- the first start
  await press(tab.getByRole('button', { name: 'The first start' }));
  await app.locator('#welcome-hubs button', { hasText: 'Desk display' }).waitFor();
  await tab.locator('.try-window').screenshot({ path: `tests/shots/try-${phone ? 'phone' : 'pc'}-first.png` });
  await press(app.locator('#welcome-start'));
  await soon('first start: says what is missing', async () => /Choose your screen/.test(await text(app.locator('#welcome-missing'))));
  await press(app.locator('#welcome-hubs button', { hasText: 'Desk display' }));
  await press(app.locator('.cards label', { hasText: 'Deck' }));
  await press(app.locator('#welcome-start'));
  await soon('first start: three steps', async () => app.locator('#guide').isVisible());
  await press(app.locator('#get-app'));
  await soon('first start: the Stream Deck app', async () => app.locator('#install-wsl').isVisible(), 5000);
  await press(app.locator('#install-wsl'));
  await soon('first start: the last step', async () => app.locator('#step-copy').isVisible(), 6000);
  await soon('first start: the deck is empty until then', async () => (await hub.locator('.board-waits').count()) === 1);
  await soon('first start: it is connected', async () => (await text(app.locator('#finish'))) === 'Finish', 12000);
  await press(app.locator('#finish'));
  await soon('first start: done, with keys', async () => !(await app.locator('#guide').isVisible()) && (await hub.getByRole('button', { name: 'Commands' }).count()) === 1);
  await tabTo('panel');
  await press(app.locator('#phonebox-button'));
  await soon('PhoneBox is downloaded', async () => /Downloading/.test(await text(app.locator('#phonebox-button'))));
  await soon('and runs', async () => !(await app.locator('#phonebox-guide').isVisible()), 12000);
  await press(app.locator('#now-button'));
  await soon('and is on the screen', async () => (await mode()) === 'panel' && (await hub.locator('.hub-room').count()) === 1);
  await press(tab.getByRole('button', { name: 'Start over' }));
  await soon('start over', async () => (await mode()) === 'deck' && (await keys()) === 32 && (await app.locator('#app').isVisible()));
  const width = await tab.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check('the page is not wider than the screen', width <= 0, width);
  const real = errors.filter((each) => !/THREE.Clock/.test(each));
  check('no error anywhere', !real.length, real.join(' | '));
  await browser.close();
}
await Promise.all([[false, 'pc'], [true, 'phone']].filter(([, name]) => !only || only === name).map(([phone, name]) => round(phone).catch((error) => { bad++; console.log('FAULT', name, error.message.slice(0, 600)); })));
console.log(`${bad} faults of ${all}`);
site.close();
process.exit(bad ? 1 : 0);
