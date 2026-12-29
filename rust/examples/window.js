// Clicks every control of the window and asks the engine whether it arrived. For the example window.rs:
// (0, eval)(await (await fetch('/try.js')).text()) in the browser gives how many were right, and the others.
// It needs settings with a display, such as {"hub": {"host": "127.0.0.1", "name": "test display", "id": ""}}.
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const eng = async () => (await api.state()).settings;
  const bad = []; let good = 0;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const check = async (what, read, wanted) => {
    await wait(260); const got = read(await eng());
    if (same(got, wanted)) good++; else bad.push([what, got, wanted]);
  };
  const pick = (id, value) => { const e = $(id); e.value = value; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); };
  const see = (id) => { const e = $(id); return e.getClientRects().length ? e.textContent.trim() : '-'; };
  const is = (what, got, wanted) => { if (same(got, wanted)) good++; else bad.push([what, got, wanted]); };
  // ---- deck
  await change({ show: false }); $('tab-deck').click();
  $('now-button').click(); await check('deck on', (s) => [s.mode, s.show], ['deck', true]);
  is('deck text', [see('now-text'), see('now-button'), see('elsewhere')], ['On your screen now', 'Stop', '-']);
  $('now-button').click(); await check('deck off', (s) => [s.mode, s.show], ['deck', false]);
  is('off text', see('now-button'), 'Show on my screen');
  $('now-button').click(); await check('deck on again', (s) => s.show, true);
  for (const layout of ['mk2', 'neo', 'plus', 'plusxl', 'custom', 'xl', 'custom']) {
    document.querySelector(`[name=layout][value=${layout}]`).click(); await check(`layout ${layout}`, (s) => s.layout, layout);
    is(`hint ${layout}`, see('layout-hint').length > 3, layout !== 'xl');
  }
  $('picker').children[8 * 1 + 4].click(); await check('custom size', (s) => s.custom, [5, 2]);
  is('custom label', see('custom-size'), '5 × 2');
  document.querySelector('[name=layout][value=xl]').click(); is('picker hidden', see('custom'), '-');
  for (const d of document.querySelectorAll('.options details')) d.open = true;
  pick('gap', 25); await check('gap', (s) => s.gap, 25);
  pick('radius', 40); await check('radius', (s) => s.radius, 40);
  pick('background', '#102030'); await check('background', (s) => s.background, '#102030');
  pick('clock-when', 'night'); await check('clock night', (s) => s.clock.when, 'night');
  is('clock text', [see('clock-now'), $('clock-from').getClientRects().length > 0], ['23:00 to 07:00', true]);
  pick('clock-after', 10); await check('clock after', (s) => s.clock.after, 10);
  pick('clock-from', '22:30'); await check('clock from', (s) => s.clock.from, '22:30');
  pick('clock-to', '06:15'); await check('clock to', (s) => s.clock.to, '06:15');
  pick('clock-when', 'always'); await check('clock always', (s) => s.clock.when, 'always');
  is('clock always text', [see('clock-now'), $('clock-from').getClientRects().length], ['After 10 min', 0]);
  pick('clock-when', 'never'); await check('clock never', (s) => s.clock.when, 'never');
  // ---- display: only the choices, the desktop itself is not shown here
  $('tab-display').click(); await wait(500);
  const radios = () => [...document.getElementsByName('monitor')];
  is('monitors', radios().length >= 2, true);
  for (const r of [...radios()].map((r) => r.value)) { radios().find((x) => x.value === r).click(); await check(`monitor ${r}`, (s) => s.display.monitor, r); }
  is('one chosen', radios().filter((r) => r.checked).length, 1);
  pick('quality', 85); await check('quality', (s) => s.display.quality, 85);
  $('touch').click(); await check('touch off', (s) => s.display.touch, false);
  is('touch line', see('touch-link').startsWith('Touch'), true);
  $('touch-on').click(); await check('touch on', (s) => s.display.touch, true); is('touch line gone', see('touch-link'), '-');
  is('elsewhere', see('elsewhere'), 'Your screen shows the deck');
  // ---- panel
  $('tab-panel').click(); await wait(400);
  $('now-button').click(); await check('panel on', (s) => [s.mode, s.show], ['panel', true]);
  for (const on of [false, true]) { $('direct').click(); await check(`draws itself ${on}`, (s) => [s.panel.direct, s.panel.zoom], [on, 125]); }
  for (const z of [100, 150, 175, 125]) { document.querySelector(`[name=zoom][value="${z}"]`).click(); await check(`zoom ${z}`, (s) => s.panel.zoom, z); }
  $('set-up-panel').click();
  if ($('panel-clock').getClientRects().length) { // only while PhoneBox runs. It is not really changed here
    const hours = () => document.querySelector('[name=hours]:checked')?.value; const real = hours();
    is('hours', ['12', '24'].includes(real), true);
    document.querySelector(`[name=hours][value="${real === '12' ? 24 : 12}"]`).click(); await wait(1500); is('hours as before', hours(), real);
  }
  $('now-button').click(); await check('panel off', (s) => [s.mode, s.show], ['panel', false]);
  // ---- a display that is on, but lets nobody connect
  { const kept = status; status = { ...kept, hub: 'stuck', screens: { ...kept.screens, known: [] } }; renderStatus();
    is('stuck', [$('screen-link').className, see('screen-link').includes('Unplug it for ten seconds')], ['bad', true]);
    status = kept; renderStatus(); }
  // ---- dashhub: whatever its state is here
  $('tab-dashhub').click(); await wait(1500);
  is('dashhub', [see('dashhub-guide'), see('dashhub-content')].filter((each) => each !== '-').length, 1);
  $('now-button').click(); await check('dashhub on', (s) => [s.mode, s.show], ['dashhub', true]); is('dashhub text', see('now-button'), 'Stop');
  { const clipboard = navigator.clipboard.writeText; let copied = ''; navigator.clipboard.writeText = async (text) => { copied = text; };
    $('copy-smooth').click(); await wait(100); is('lines copied', [see('copy-smooth'), copied.split('{').length], ['Copied', 4]); navigator.clipboard.writeText = clipboard; }
  if (see('dashhub-guide') !== '-') { $('dashhub-button').click(); await wait(1300); is('dashhub button', [see('dashhub-problem'), $('dashhub-button').disabled], ['-', false]); }
  // ---- settings
  $('tab-settings').click(); await wait(200);
  $('switch-display').click(); await check('button display', (s) => s.display.button, true);
  $('switch-panel').click(); await check('button panel', (s) => [s.panel.button, s.panel.zoom], [true, 125]);
  const other = !$('switch-dashhub').checked;
  for (const on of [other, !other]) { $('switch-dashhub').click(); await check(`button dashhub ${on}`, (s) => s.dashhub.button, on); }
  $('switch-display').click(); await check('button display off', (s) => s.display.button, false);
  $('autostart').click(); $('log').click(); $('quit').click(); await wait(200);
  for (const on of [false, true]) { $('look-for-updates').click(); await check(`updates ${on}`, (s) => s.look_for_updates, on); }
  $('look-now').click(); await wait(100); is('looking', $('look-now').disabled, true);
  for (let n = 0; n < 80 && $('look-now').disabled; n += 1) await wait(250); // asks the real GitHub
  { const all = await api.updates(); const news = all.filter((each) => each.newest);
    is('known', all.length > 0 && all.every((each) => each.known), true); is('own version', all[0].installed, see('version'));
    is('versions', [...$('versions').children].map((row) => row.textContent.includes('the newest')), all.map((each) => !each.newest));
    is('look text', see('look-text').startsWith(news.length ? 'There is' : 'You have'), true);
    is('news', [see('updates') !== '-', $('updates').children.length], [news.length > 0, news.length]);
    if (news.length) { const row = $('updates').children[0]; is('row', row.textContent.startsWith(`${news[0].name} ${news[0].newest} is available. You have ${news[0].installed}.`), true);
      row.querySelectorAll('button')[1].click(); row.querySelectorAll('button')[0].click(); await wait(1500); is('updated', [$('updates').children[0].querySelector('button').textContent, $('updates').children[0].querySelectorAll('.hint').length], ['Update', 0]);
      for (const each of news) { $('updates').children[0].querySelectorAll('button')[2].click(); } is('later', see('updates'), '-'); } }
  is('version', /^\d+\.\d+\.\d+$/.test(see('version')), true);
  await wait(3500); is('usage', [...document.querySelectorAll('#usage > div')].map((card) => card.querySelector('h3').textContent).includes('This PC'), true);
  is('memory here', /^\d+(\.\d)? [MG]B/.test([...document.querySelectorAll('#usage dd')].at(-($('usage').innerText.includes('PhoneBox') ? 4 : 3)).textContent), true);
  is('address', /^\d+\.\d+\.\d+\.\d+:\d+$/.test(document.querySelector('.settings .address').textContent), true);
  $('search').click(); await wait(5500);
  is('found', [...$('hubs').children].length >= 1 || see('search-text').length > 5, true);
  // ---- keys
  $('tab-deck').focus(); $('tab-deck').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); is('arrow', [tab, document.activeElement.id], ['display', 'tab-display']);
  $('tab-deck').click();
  $('finish').click(); await check('guide hidden', (s) => s.setup_done, true); await wait(1200); is('guide gone', see('guide'), '-');
  return { good, bad };
})()
