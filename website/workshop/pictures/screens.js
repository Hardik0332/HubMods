// Draws what the monitor shows. The pictures of the hub are photographs of the website's own page:
// ../../tests/pictures.mjs

const load = async (name) => (await fetch(`/workshop/node_modules/lucide-static/icons/${name}.svg`)).text();
const cache = new Map();
async function icons(names) { await Promise.all([...new Set(names)].map(async (name) => cache.set(name, (await load(name)).match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1]))); }
const icon = (name, size, stroke = 1.75) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" style="stroke-width:${stroke}">${cache.get(name)}</svg>`;
const ART = '<img src="/public/textures/cover.webp" style="display:block;width:100%;height:100%">';
/** The wallpaper of the monitor and of the hub. */
const PAPER = '<img class="paper" src="/workshop/out/photos/wallpaper.jpg" style="object-fit:cover">';
const win = (x, y, w, h, title, body, { dark = false, full = false } = {}) => `<div class="win${dark ? ' dark' : ''}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px${full ? ';border-radius:0;box-shadow:none' : ''}"><div class="head">${title}<span class="ways">${icon('chevron-down', 20)}${icon('square', 16)}${icon('x', 20)}</span></div><div class="body">${body}</div></div>`;
const TASKS = [['folder', '#d8923c'], ['globe', '#3a6ea5'], ['square-terminal', '#33353a'], ['file-text', '#3d7f6b'], ['music', '#b4553f'], ['settings', '#777a80']];
const task = (scale = 1) => `<div class="task" style="${scale !== 1 ? `zoom:${scale}` : ''}">${TASKS.map(([name, colour]) => `<i style="background:${colour}">${icon(name, 25)}</i>`).join('')}<time>10:24</time></div>`;
const code = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/(\/\/[^\n]*|\/\*[^\n]*\*\/)|('[^'\n]*'|`[^`\n]*`|^[^|\n']+\|[^|\n]+\|[^|\n]*\|[a-z]+)|\b(import|from|export|const|return|function|async|await|new|for|of|if|type|let)\b|\b(\d[\d_.]*)\b|\b([a-zA-Z]+)(?=\()/gm, (all, c, s, k, n, f) => (c ? `<span class="c">${c}</span>` : s ? `<span class="s">${s}</span>` : k ? `<span class="k">${k}</span>` : n ? `<span class="n">${n}</span>` : `<span class="f">${f}</span>`));
/** A part of a real file of this website, from the line that begins like this on. */
const part = async (file, from, count) => { const all = (await (await fetch(`/interface/${file}`)).text()).replace(/\r/g, '').split('\n'); const at = all.findIndex((line) => line.startsWith(from)); return all.slice(at, at + count).join('\n'); };
const [KEYS, READINGS] = await Promise.all([part('data.ts', 'export const DECKS', 39), part('readings.ts', 'export type Readings', 39)]);
const lines = (text) => `<div class="code" style="position:absolute;left:0;top:22px;width:74px;text-align:right;color:#5d5f66">${text.split('\n').map((_, i) => i + 1).join('\n')}</div><div class="code" style="position:absolute;left:106px;top:22px">${code(text)}</div>`;
const editor = (two) => `<div style="display:flex;height:100%"><div class="side">${['interface', '  Hub.tsx', '  data.ts', '  hub.css', '  icons.ts', '  readings.ts', 'package.json'].map((name, i) => `<div class="${i === 2 ? 'on' : ''}" style="padding-left:${name.startsWith(' ') ? 52 : 28}px">${name.trim()}</div>`).join('')}</div><div style="flex:1.35;position:relative">${lines(KEYS)}</div>${two ? `<div style="flex:1;position:relative;border-left:1px solid #34363b">${lines(READINGS)}</div>` : ''}</div>`;
/** Photographs, cut out by ../photos.py. */
const photo = (name) => `<img src="/workshop/out/photos/${name}.jpg" style="display:block;width:100%;height:100%;object-fit:cover">`;
/** HubMods' own window (../../tests/window.mjs), this many points wide. */
const app = (x, y, w) => `<img src="/workshop/out/app.png" style="position:absolute;left:${x}px;top:${y}px;width:${w}px;border-radius:12px;box-shadow:0 0 0 1px #0006,0 40px 110px #000a">`;
/** A browser with this website in it (../site.mjs). */
const site = `<div style="height:62px;background:#292a2e;display:flex;align-items:center;padding:0 26px;color:#c9c8c5"><span style="flex:1;max-width:1100px;margin:auto;background:#1b1c1f;border-radius:22px;padding:9px 22px;font-size:18px">HubMods: which screens work</span></div><img src="/workshop/out/site.png" style="display:block;width:100%">`;
/** A viewer with one photograph. */
const viewer = `<div style="height:100%;background:#1b1c1f">${photo('hero')}</div>`;
/** The beginning of docs/SCREENS.md. */
const say = (text) => `<p style="font-size:25px;line-height:1.55;margin:0 0 20px;color:#2c2d30">${text}</p>`;
const page = `<div style="background:#cfccc5;height:100%;padding-top:52px"><div style="width:1080px;margin:auto;background:#fbfaf7;height:1500px;padding:84px 112px;box-shadow:0 4px 30px #0002"><h1 style="font-size:50px;letter-spacing:-0.025em;margin-bottom:26px">Which screens can show the deck</h1>
  ${say('Of the smart displays, only the Nest Hub (2nd gen) was tested on the real device, because it is the only one at hand. Everything else is based on research and on trying the page at the device’s screen size in a desktop browser.')}
  ${say('There are two ways to show the deck:')}
  ${say('<b>1. Google Cast.</b> HubMods opens the page on the display, keeps it there and brings it back. The user only chooses the display.')}
  ${say('<b>2. The browser of the screen.</b> The user opens the address that HubMods shows, compares a number and allows the screen once. HubMods cannot open the page by itself or bring it back.')}
  <h2 style="font-size:32px;margin:40px 0 18px">Size of the keys</h2>
  <div style="display:grid;grid-template-columns:1.6fr repeat(5,1fr);font-size:21px;line-height:2.1;color:#2c2d30">${[['Screen', '8 × 4', '5 × 3', 'Info bar', 'Dials', 'Dials XL'], ['Nest Hub, 7″', '17 mm', '28 mm', '31 mm', '22 mm', '15 mm'], ['Nest Hub Max, 10″', '25 mm', '41 mm', '43 mm', '33 mm', '21 mm'], ['Echo Show 8', '20 mm', '33 mm', '35 mm', '26 mm', '17 mm']].map((row, i) => row.map((each) => `<span style="border-bottom:1px solid #0002;font-weight:${i ? 400 : 650}">${each}</span>`).join('')).join('')}</div></div></div>`;
const list = (rows) => `<div style="padding:14px 26px;font-size:21px">${rows.map(([done, what]) => `<div style="display:flex;gap:16px;align-items:center;padding:13px 0;border-bottom:1px solid #00000012;color:${done ? '#8b8a86' : '#1f2023'}"><span style="color:${done ? '#3d9a68' : '#b9b7b2'}">${icon(done ? 'circle-check' : 'circle', 27, 2)}</span>${what}</div>`).join('')}</div>`;
export const TASKLIST = [[1, 'Run the installer'], [1, 'Choose the screen'], [0, 'Pick the keys'], [0, 'Put it under the monitor']];
const graph = (label, value, colour, s) => `<div style="padding:15px 22px"><div style="display:flex;justify-content:space-between;font-size:19px;font-weight:600"><span style="color:${colour}">${label}</span><span>${value}</span></div><svg width="100%" height="58" viewBox="0 0 300 58" preserveAspectRatio="none"><polyline fill="none" stroke="${colour}" stroke-width="2.5" points="${Array.from({ length: 40 }, (_, i) => `${i * 7.7},${30 - 14 * Math.sin(i * 0.5 + s) - 9 * Math.sin(i * 1.7 + s * 2)}`).join(' ')}"/></svg></div>`;
/** Nobody's words: only how they lie there. */
const chat = `<div style="padding:22px">${[[[58], 0], [[44], 1], [[74, 40], 0], [[62], 1], [[50], 0]].map(([rows, me]) => `<div style="margin:13px 0;display:flex;justify-content:${me ? 'end' : 'start'}"><span style="width:${rows[0]}%;padding:15px 18px;border-radius:18px;background:${me ? '#3a6ea5' : '#e9e6e0'}">${rows.map((wide, i) => `<i style="display:block;height:10px;border-radius:9px;margin:4px 0;background:${me ? '#fff8' : '#0003'};width:${i ? wide : 100}%"></i>`).join('')}</span></div>`).join('')}</div>`;
const mixer = `<div style="padding:18px 26px;font-size:19px">${[['Browser', 70], ['Music', 42], ['Chat', 88], ['System', 30]].map(([what, how]) => `<div style="margin:16px 0">${what}<div class="bar" style="background:#0002;margin-top:10px"><i style="width:${how}%;background:#b4553f"></i></div></div>`).join('')}</div>`;
const player = `<div style="display:flex;gap:22px;padding:22px"><div style="width:150px;height:150px;border-radius:12px;overflow:hidden">${ART}</div><div style="padding-top:20px"><b style="font-size:25px">Gymnopédie No. 1</b><div style="opacity:.6;font-size:19px;margin:6px 0 20px">Erik Satie</div><div style="display:flex;gap:24px">${'__'}</div></div></div>`;
const ALL = ['chevron-down', 'square', 'x', 'circle', 'circle-check', 'skip-back', 'pause', 'skip-forward', ...TASKS.map(([name]) => name)];
const big = (inside, bar = true) => async () => { await icons(ALL); return `<div class="desktop" style="width:3440px;height:1440px">${PAPER}${inside().replace('__', icon('skip-back', 26) + icon('pause', 26) + icon('skip-forward', 26))}${bar ? task() : ''}</div>`; };

export const SCREENS = {
  'monitor-desktop': big(() => ''),
  'monitor-app': big(() => app(1330, 58, 1860)),
  'monitor-browser': big(() => win(0, 0, 3440, 1376, 'HubMods', site, { dark: true, full: true })),
  'monitor-code': big(() => win(0, 0, 3440, 1376, 'data.ts', editor(true), { dark: true, full: true })),
  'monitor-document': big(() => win(0, 0, 3440, 1376, 'Which screens can show the deck', page, { full: true })),
  'monitor-before': big(() => [
    win(90, 70, 1500, 1000, 'data.ts', editor(false), { dark: true }), win(1180, 40, 1420, 1010, 'IMG_2041.jpg', viewer, { dark: true }),
    win(2120, 330, 1000, 900, 'Which screens can show the deck', page), win(700, 640, 620, 560, 'Chat', chat), win(1500, 760, 640, 470, 'To do', list(TASKLIST)),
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
