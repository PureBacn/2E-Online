// Local preview only. Serves site/ under /2E-Online/, the same path GitHub Pages uses.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep } from 'node:path';

const ROOT = join(import.meta.dirname, 'site'), BASE = '/2E-Online/';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const port = Number(process.env.PORT ?? 3000);
http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!path.startsWith(BASE)) return res.writeHead(302, { Location: BASE }).end();
    const file = normalize(join(ROOT, path.slice(BASE.length) || 'index.html'));
    if (!file.startsWith(ROOT + sep)) throw 0;
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(buf);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, () => console.log(`http://localhost:${port}${BASE}`));
