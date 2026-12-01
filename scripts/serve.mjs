// Minimal static server for local checks: node serve.mjs <root> <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(process.argv[2] || '.'), port = +process.argv[3] || 8000;
const types = {'.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.css': 'text/css'};
http.createServer((req, res) => {
  let p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  fs.readFile(p, (e, b) => e ? res.writeHead(404).end() : res.writeHead(200, {'Content-Type': types[path.extname(p)] || 'application/octet-stream'}).end(b));
}).listen(port, () => console.log('serving', root, 'on', port));
