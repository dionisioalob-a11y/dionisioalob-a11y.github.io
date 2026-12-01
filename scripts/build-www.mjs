// Bundles the web app into www/ for the Capacitor iOS app (Apple 4.2: no remote code).
// Copies the app files and downloads the pinned Firebase SDK so nothing loads from gstatic.
// Usage: node scripts/build-www.mjs   (Node 18+, no dependencies)
import {mkdir, copyFile, readFile, writeFile, rm} from 'node:fs/promises';

const OUT = 'www';
const FILES = ['index.html', 'manifest.json', 'privacy.html', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
const SDK = /https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/([\w-]+\.js)/g;

await rm(OUT, {recursive: true, force: true});
await mkdir(`${OUT}/firebasejs`, {recursive: true});
for (const f of FILES) await copyFile(f, `${OUT}/${f}`);

let html = await readFile('index.html', 'utf8');
const urls = [...new Set([...html.matchAll(SDK)].map(m => m[0]))];
if (urls.length !== 4) throw new Error(`Expected 4 Firebase SDK scripts in index.html, found ${urls.length}`);
for (const url of urls){
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  const name = url.split('/').pop();
  await writeFile(`${OUT}/firebasejs/${name}`, Buffer.from(await res.arrayBuffer()));
  html = html.replaceAll(url, `firebasejs/${name}`);
}
if (html.includes('gstatic.com/firebasejs')) throw new Error('A gstatic.com/firebasejs reference is still in www/index.html');
await writeFile(`${OUT}/index.html`, html);
console.log(`www/ built with ${urls.length} local SDK files`);
