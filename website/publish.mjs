// Makes the finished website for Cloudflare Pages: node publish.mjs
// Uploads it too, and only then: node publish.mjs upload
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { site } from './content/site.ts';

process.chdir(import.meta.dirname);
const stop = (why) => { console.error(`Stopped: ${why}`); process.exit(1); };
const { version, size, url } = site.download;

// The page, the app and the installer have to be the same version, and visitors have to get this installer.
const app = fs.readFileSync('../rust/Cargo.toml', 'utf8').match(/^version = "([^"]+)"/m)[1];
if (app !== version) stop(`the app is version ${app}, the page says ${version} (content/site.ts)`);
const name = `HubMods-Setup-${version}.exe`;
const installer = `../dist/${name}`;
const release = `https://github.com/Hardik0332/HubMods/releases/download/v${version}/${name}`;
if (url !== release) stop(`download.url is ${url}, not ${release}`);
const print = (data) => createHash('sha256').update(data).digest('hex');
const answer = await fetch(release).catch((error) => stop(`GitHub does not answer: ${error.message}`));
if (!answer.ok) stop(`${release} answers ${answer.status}. Is the release there, and the repository public?`);
const online = Buffer.from(await answer.arrayBuffer());
const megabytes = `${(online.length / 1e6).toFixed(1)} MB`;
if (megabytes !== size) stop(`the installer has ${megabytes}, the page says ${size}`);
// GitHub's own computers build the website too (.github/workflows/website.yml). They do not have dist/.
if (!process.env.CI) {
  if (!fs.existsSync(installer)) stop(`${installer} is not there. Build it first: python installer\\build.py`);
  if (print(online) !== print(fs.readFileSync(installer))) stop(`the installer on GitHub is not the same as ${installer}`);
}

const run = (line) => { if (spawnSync(line, { stdio: 'inherit', shell: true }).status) stop(`"${line}" failed`); };
run('npx next build');

// What Cloudflare Pages allows, and what must not be in it.
const files = fs.readdirSync('out', { recursive: true, withFileTypes: true }).filter((each) => each.isFile()).map((each) => path.join(each.parentPath, each.name));
if (files.length > 20000) stop(`${files.length} files, 20,000 are allowed`);
const large = files.find((file) => fs.statSync(file).size > 25 * 1024 * 1024);
if (large) stop(`${large} is larger than 25 MB`);
for (const wanted of ['index.html', '404.html', 'terms.html', '_headers']) if (!fs.existsSync(`out/${wanted}`)) stop(`${wanted} is missing in out/`);
const private_ = files.filter((file) => /\.(html|js|css|txt|json)$/.test(file)).find((file) => /[A-Z]:\\\\?Users|StudioProjects|@gmail\.com/i.test(fs.readFileSync(file, 'utf8').replaceAll(site.contact ?? '-', '')));
if (private_) stop(`${private_} has a private path or address in it`);
const all = files.reduce((sum, file) => sum + fs.statSync(file).size, 0);
console.log(`\nReady in out/: ${files.length} files, ${(all / 1e6).toFixed(1)} MB. The buttons lead to ${name} on GitHub.`);

if (process.argv.includes('upload')) run('npx wrangler pages deploy out --project-name hubmods --branch main');
else console.log('Nothing was uploaded. To do that: node publish.mjs upload');
