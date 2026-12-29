// Puts the real window of the app into the website, so that visitors can use it before the download: ../ui goes to
// public/try/, with a made-up PC behind it (pc.js) and a few rules for narrow windows (try.css). next.config.ts
// calls this, so each build has the window as the app has it now. Nothing in ../ui is changed.
import fs from 'node:fs';
import path from 'node:path';

const here = import.meta.dirname;
const ui = path.resolve(here, '../../ui');
const to = path.resolve(here, '../public/try');
/** Changes exactly one place, and stops the build if the app no longer has it. */
const change = (text, from, into) => { if (text.split(from).length !== 2) throw new Error(`try/make.mjs: "${from}" is not there exactly once in ../ui any more`); return text.replace(from, () => into); };
/** Other programs may read these files at the same moment, so only what is new is written. */
const write = (name, data) => { const file = path.join(to, name); const now = Buffer.from(data); if (!fs.existsSync(file) || !fs.readFileSync(file).equals(now)) fs.writeFileSync(file, now); };

export function makeTry() {
  const read = (name) => fs.readFileSync(path.join(ui, name), 'utf8');
  const version = fs.readFileSync(path.resolve(here, '../../rust/Cargo.toml'), 'utf8').match(/^version = "([^"]+)"/m)[1];
  fs.mkdirSync(to, { recursive: true });
  let page = read('index.html');
  page = change(page, '<link rel="stylesheet" href="app.css">', '<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n<link rel="stylesheet" href="app.css">\n<link rel="stylesheet" href="try.css">');
  page = change(page, '<script src="app.js"></script>', '<script src="pc.js"></script>\n<script src="app.js"></script>');
  page = change(page, ' tabindex="-1"></iframe>', '></iframe>'); // the preview can be used here, also with the keyboard
  write('index.html', page);
  write('app.js', change(read('app.js'), "'http://127.0.0.1:8765/?view'", "'/try/screen'"));
  write('app.css', read('app.css'));
  write('pc.js', change(fs.readFileSync(path.join(here, 'pc.js'), 'utf8'), "'VERSION'", `'${version}'`));
  write('try.css', fs.readFileSync(path.join(here, 'try.css')));
  write('icon.ico', fs.readFileSync(path.join(ui, 'icon.ico')));
}
