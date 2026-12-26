// Looks for accessibility faults with axe-core, in every chapter and mode: node tests/audit.mjs
import fs from 'node:fs';
import { chapters, open, place, restOf, serve, settled } from './site.mjs';
const site = await serve();
const axe = fs.readFileSync('node_modules/axe-core/axe.min.js', 'utf8');
const found = new Map();
await Promise.all([[1440, 900, false, false], [1440, 900, false, true], [390, 844, true, false], [390, 844, true, true]].map(async ([width, height, touch, dark]) => {
  const { browser, tab } = await open(site.address, { width, height, touch, dark });
  await settled(tab);
  await tab.evaluate(axe);
  const look = async (where) => {
    // Contrast on the film is measured on real pictures in use.mjs, which axe cannot do.
    const { violations } = await tab.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }));
    for (const { id, impact, help, nodes } of violations) { const row = found.get(id) ?? { impact, help, where: new Set(), what: new Set() }; row.where.add(`${where} ${width}${dark ? ' dark' : ''}`); nodes.slice(0, 3).forEach((each) => row.what.add(`${each.html.slice(0, 130)} ${each.any[0]?.message?.slice(0, 120) ?? ''}`)); found.set(id, row); }
  };
  for (const id of ['arrival', 'compare', 'tabs', 'deck', 'try', 'how', 'download']) { await place(tab, restOf(chapters.findIndex((c) => c.id === id))); await tab.waitForTimeout(700); await look(id); }
  await place(tab, restOf(chapters.findIndex((c) => c.id === 'deck'))); await tab.waitForTimeout(700);
  await tab.locator('#deck').getByRole('button', { name: /^Learn more/ }).click(); await tab.waitForTimeout(500); await look('Learn more');
  await tab.keyboard.press('Escape');
  await tab.evaluate(() => document.getElementById('details').scrollIntoView()); await tab.waitForTimeout(700); await look('details');
  if (touch) { await tab.evaluate(() => scrollTo(0, 0)); await tab.waitForTimeout(500); await tab.getByRole('button', { name: 'Menu' }).click(); await tab.waitForTimeout(300); await look('menu'); }
  await tab.goto(`${site.address}terms`); await tab.evaluate(axe); await look('terms');
  await browser.close();
}));
site.close();
for (const [id, { impact, help, where, what }] of found) console.log(`${impact} ${id}: ${help}\n  in ${[...where].slice(0, 6).join(', ')}${where.size > 6 ? ` and ${where.size - 6} more` : ''}\n  ${[...what].slice(0, 5).join('\n  ')}`);
console.log(found.size, 'kinds of faults');
process.exitCode = found.size ? 1 : 0;
