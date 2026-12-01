// Collect the files the app needs into _site/ (used by Firebase Hosting and CI). Everything else stays private.
import fs from 'node:fs';
import path from 'node:path';
const out = '_site';
const files = ['index.html', 'sw.js', 'manifest.json', 'privacy.html', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', '.well-known/assetlinks.json'];
fs.rmSync(out, {recursive: true, force: true});
for (const f of files){
  if (!fs.existsSync(f)) throw new Error('missing app file: ' + f);
  fs.mkdirSync(path.join(out, path.dirname(f)), {recursive: true});
  fs.copyFileSync(f, path.join(out, f));
}
console.log(`built ${out}/ with ${files.length} files`);
