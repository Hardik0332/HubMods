// Draws what the monitor shows. The pictures of the hub are photographs of the website's own page:
// ../../tests/pictures.mjs

const load = async (name) => (await fetch(`/workshop/node_modules/lucide-static/icons/${name}.svg`)).text();
const cache = new Map();
async function icons(names) { await Promise.all([...new Set(names)].map(async (name) => cache.set(name, (await load(name)).match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1]))); }
const icon = (name, size, stroke = 1.75) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" style="stroke-width:${stroke}">${cache.get(name)}</svg>`;
const ART = `<svg viewBox="0 0 100 100" width="100%" height="100%"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#f2c48c"/><stop offset=".62" stop-color="#d9824f"/><stop offset="1" stop-color="#7c3b2c"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="50" cy="47" r="21" fill="#fbe9cf"/><path d="M0 60q25-13 50-3t50-5v48H0z" fill="#a9523a"/><path d="M0 72q30-12 56-2t44-4v34H0z" fill="#6b2f27"/><path d="M0 85q28-9 52-2t48-3v20H0z" fill="#3a1c1c"/></svg>`;
/** The wallpaper of the monitor and of the hub. */
const PAPER = '<img class="paper" src="/workshop/out/photos/wallpaper.jpg" style="object-fit:cover">';
const win = (x, y, w, h, title, body, { dark = false, full = false } = {}) => `<div class="win${dark ? ' dark' : ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px${full ? ';border-radius:0;box-shadow:none' : ''}"><div class="head">${title}<span class="ways">${icon('chevron-down', 20)}${icon('square', 16)}${icon('x', 20)}</span></div><div class="body">${body}</div></div>`;
const TASKS = [['folder', '#d8923c'], ['globe', '#3a6ea5'], ['square-terminal', '#33353a'], ['file-text', '#3d7f6b'], ['music', '#b4553f'], ['settings', '#777a80']];
const task = (scale = 1) => `<div class="task" style="${scale !== 1 ? `zoom:${scale}` : ''}">${TASKS.map(([name, colour]) => `<i style="background:${colour}">${icon(name, 25)}</i>`).join('')}<time>10:24</time></div>`;
const code = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/(\/\/[^\n]*)|('[^'\n]*'|`[^`\n]*`)|\b(import|from|export|const|return|function|async|await|new|for|of|if|type|let)\b|\b(\d[\d_.]*)\b|\b([a-zA-Z]+)(?=\()/g, (all, c, s, k, n, f) => (c ? `<span class="c">${c}</span>` : s ? `<span class="s">${s}</span>` : k ? `<span class="k">${k}</span>` : n ? `<span class="n">${n}</span>` : `<span class="f">${f}</span>`));
const SOURCE = `import { forecast, type Day } from './weather';
import { chart } from './chart';

// One bar for each day, the warmest in the accent colour.
export async function week(place: string) {
  const days = await forecast(place, 7);
  const warmest = Math.max(...days.map((day) => day.high));

  return days.map((day: Day) => ({
    label: day.name.slice(0, 3),
    height: day.high / warmest,
    accent: day.high === warmest,
  }));
}

export function draw(canvas: HTMLCanvasElement, bars: Bar[]) {
  const pen = canvas.getContext('2d');
  const wide = canvas.width / bars.length;

  for (const [at, bar] of bars.entries()) {
    const high = bar.height * canvas.height;
    pen.fillStyle = bar.accent ? '#e39b62' : '#4a4d54';
    pen.fillRect(at * wide + 6, canvas.height - high, wide - 12, high);
  }
}

const canvas = document.querySelector('canvas');
const bars = await week('Lisbon');
draw(canvas, bars);`;
const TESTS = `import { week } from './week';

test('marks the warmest day', async () => {
  const bars = await week('Lisbon');
  const marked = bars.filter((bar) => bar.accent);
  expect(marked.length).toBe(1);
});

test('shortens the names', async () => {
  const bars = await week('Oslo');
  expect(bars[0].label.length).toBe(3);
});`;
const lines = (text) => `<div class="code" style="position:absolute;left:0;top:22px;width:74px;text-align:right;color:#5d5f66">${text.split('\n').map((_, i) => i + 1).join('\n')}</div><div class="code" style="position:absolute;left:106px;top:22px">${code(text)}</div>`;
const editor = (two) => `<div style="display:flex;height:100%"><div class="side">${['weather', '  chart.ts', '  page.ts', '  week.ts', '  week.test.ts', '  weather.ts', 'package.json', 'readme.md'].map((name, i) => `<div class="${i === 3 ? 'on' : ''}" style="padding-left:${name.startsWith(' ') ? 52 : 28}px">${name.trim()}</div>`).join('')}</div><div style="flex:1.35;position:relative">${lines(SOURCE)}</div>${two ? `<div style="flex:1;position:relative;border-left:1px solid #34363b">${lines(TESTS)}</div>` : ''}</div>`;
const text = (n, wide = 100) => Array.from({ length: n }, (_, i) => `<i style="display:block;height:11px;border-radius:9px;background:#0000001c;margin:15px 0;width:${wide - ((i * 37) % 23) - (i === n - 1 ? 30 : 0)}%"></i>`).join('');
/** Photographs, cut out by ../photos.py. */
const photo = (name) => `<img src="/workshop/out/photos/${name}.jpg" style="display:block;width:100%;height:100%;object-fit:cover">`;
const DAYS = [['Day one', 'Along the cliffs', 'one'], ['The night', 'A room by the water', 'night'], ['Day two', 'Down to the sea', 'two'], ['Way back', 'The evening boat', 'back']];
/** A website: over the whole monitor, or in a window with less room. */
const article = (all) => {
  const [side, high, size] = all ? [300, 800, 104] : [70, 520, 62];
  return `<div style="height:62px;background:#f6f4f0;display:flex;align-items:center;padding:0 26px;color:#6b6a66"><span style="flex:1;max-width:1100px;margin:auto;background:#fff;border-radius:22px;padding:9px 22px;font-size:18px">trails.example/coast-path</span></div>
    <div style="position:relative;height:${high}px">${photo('hero')}<div style="position:absolute;left:${side}px;top:${all ? 74 : 54}px;color:#14283a"><div style="font-size:${all ? 32 : 20}px;font-weight:600">Weekend walks</div><h1 style="font-size:${size}px;letter-spacing:-0.035em;line-height:1.04;margin:${all ? 18 : 8}px 0 0">The coast path<br>in two days</h1></div></div>
    <div style="display:grid;grid-template-columns:repeat(${all ? 4 : 3},1fr);gap:${all ? 44 : 26}px;padding:${all ? 56 : 32}px ${side}px">${DAYS.slice(0, all ? 4 : 3).map(([when, what, part]) => `<div><div style="height:${all ? 250 : 190}px;border-radius:20px;overflow:hidden">${photo(part)}</div><div style="font-size:${all ? 23 : 18}px;font-weight:600;color:#9c4a2c;margin-top:${all ? 20 : 14}px">${when}</div><div style="font-size:${all ? 34 : 25}px;font-weight:600;letter-spacing:-0.02em;margin-top:4px">${what}</div></div>`).join('')}</div>`;
};
const page = `<div style="background:#e4e1db;height:100%;padding-top:52px"><div style="width:1080px;margin:auto;background:#fff;height:1500px;padding:96px 112px;box-shadow:0 4px 30px #0002"><h1 style="font-size:54px;letter-spacing:-0.025em;margin-bottom:26px">Garden plan for spring</h1>${text(5)}<h2 style="font-size:32px;margin:44px 0 18px">What to plant first</h2>${text(6)}<h2 style="font-size:32px;margin:44px 0 18px">Watering</h2>${text(7)}</div></div>`;
const list = (rows) => `<div style="padding:14px 26px;font-size:21px">${rows.map(([done, what]) => `<div style="display:flex;gap:16px;align-items:center;padding:13px 0;border-bottom:1px solid #00000012;color:${done ? '#8b8a86' : '#1f2023'}"><span style="color:${done ? '#3d9a68' : '#b9b7b2'}">${icon(done ? 'circle-check' : 'circle', 27, 2)}</span>${what}</div>`).join('')}</div>`;
export const TASKLIST = [[1, 'Write the tests'], [1, 'Check the colours'], [0, 'Update the readme'], [0, 'Send it to Mira']];
const graph = (label, value, colour, s) => `<div style="padding:15px 22px"><div style="display:flex;justify-content:space-between;font-size:19px;font-weight:600"><span style="color:${colour}">${label}</span><span>${value}</span></div><svg width="100%" height="58" viewBox="0 0 300 58" preserveAspectRatio="none"><polyline fill="none" stroke="${colour}" stroke-width="2.5" points="${Array.from({ length: 40 }, (_, i) => `${i * 7.7},${30 - 14 * Math.sin(i * 0.5 + s) - 9 * Math.sin(i * 1.7 + s * 2)}`).join(' ')}"/></svg></div>`;
const chat = `<div style="padding:22px;font-size:20px;line-height:1.45">${[['Are we still on for four?', 0], ['Yes, give me ten minutes', 1], ['Did you see the new draft?', 0], ['Looking for the window…', 1], ['It is under the other one', 0]].map(([say, me]) => `<div style="margin:12px 0;text-align:${me ? 'right' : 'left'}"><span style="display:inline-block;padding:11px 18px;border-radius:18px;background:${me ? '#3a6ea5' : '#e9e6e0'};color:${me ? '#fff' : '#222'}">${say}</span></div>`).join('')}</div>`;
const mixer = `<div style="padding:18px 26px;font-size:19px">${[['Browser', 70], ['Music', 42], ['Chat', 88], ['System', 30]].map(([what, how]) => `<div style="margin:16px 0">${what}<div class="bar" style="background:#0002;margin-top:10px"><i style="width:${how}%;background:#b4553f"></i></div></div>`).join('')}</div>`;
const player = `<div style="display:flex;gap:22px;padding:22px"><div style="width:150px;height:150px;border-radius:12px;overflow:hidden">${ART}</div><div style="padding-top:20px"><b style="font-size:25px">First Light</b><div style="opacity:.6;font-size:19px;margin:6px 0 20px">Demo artist</div><div style="display:flex;gap:24px">${'__'}</div></div></div>`;
const ALL = ['chevron-down', 'square', 'x', 'circle', 'circle-check', 'skip-back', 'pause', 'skip-forward', ...TASKS.map(([name]) => name)];
const big = (inside, bar = true) => async () => { await icons(ALL); return `<div class="desktop" style="width:3440px;height:1440px">${PAPER}${inside().replace('__', icon('skip-back', 26) + icon('pause', 26) + icon('skip-forward', 26))}${bar ? task() : ''}</div>`; };

export const SCREENS = {
  'monitor-desktop': big(() => ''),
  'monitor-browser': big(() => win(0, 0, 3440, 1376, 'The coast path in two days', article(true), { full: true })),
  'monitor-code': big(() => win(0, 0, 3440, 1376, 'week.ts', editor(true), { dark: true, full: true })),
  'monitor-document': big(() => win(0, 0, 3440, 1376, 'Garden plan for spring', page, { full: true })),
  'monitor-before': big(() => [
    win(90, 70, 1500, 1000, 'week.ts', editor(false), { dark: true }), win(1180, 40, 1420, 1010, 'The coast path in two days', article(false)),
    win(2120, 330, 1000, 900, 'Garden plan for spring', page), win(700, 640, 620, 560, 'Chat', chat), win(1500, 760, 640, 470, 'Today', list(TASKLIST)),
    win(140, 900, 540, 400, 'Volume', mixer), win(2560, 90, 560, 250, 'Music', player, { dark: true }),
    win(3010, 40, 400, 420, 'Processor', graph('CPU', '61 %', '#3fc9b5', 1) + graph('GPU', '34 %', '#9ccc4e', 2) + graph('RAM', '72 %', '#c7a6f2', 3), { dark: true }),
    win(3030, 520, 380, 300, 'Network', graph('Down', '4.2 MB/s', '#f0a948', 4) + graph('Up', '0.3 MB/s', '#7fb2d9', 5), { dark: true }), win(1830, 1010, 470, 260, 'Sensors', graph('CPU', '71 °C', '#e07a5f', 2) + graph('GPU', '58 °C', '#f0a948', 6), { dark: true }),
  ].join('')),
};

window.draw = async (name) => {
  const place = document.getElementById('screen');
  place.innerHTML = await SCREENS[name]();
  await document.fonts.ready;
  await Promise.all([...place.querySelectorAll('img')].map((each) => each.decode()));
  const { width, height } = place.firstElementChild.getBoundingClientRect();
  Object.assign(place.style, { width: `${width}px`, height: `${height}px` });
  return [Math.round(width), Math.round(height)];
};
window.names = Object.keys(SCREENS);
window.ready = true;
