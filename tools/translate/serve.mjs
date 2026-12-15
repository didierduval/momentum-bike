// The translation page on this computer, with saving (tools/translate/): serves the project like tools/serve.mjs and
// also takes the page's changes and writes them into js/i18n/*.js (save.mjs). Node, no dependencies, localhost only.
//   node tools/translate/serve.mjs [port]   then open http://localhost:<port>/tools/translate/
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { ROOT, reportText, saveChanges } from './save.mjs';

const port = Number(process.argv[2] || process.env.PORT || 8742);
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
};
const json = (res, code, body) => res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  .end(JSON.stringify(body));

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((ok, no) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { no(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks).toString('utf8')));
    req.on('error', no);
  });
}

createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/__translate/ping') return json(res, 200, { ok: true, save: true });
    if (pathname === '/__translate/save') {
      if (req.method !== 'POST') return json(res, 405, { error: 'POST only' });
      // Only the page itself may save: a request from another site carries its own Origin.
      const origin = req.headers.origin;
      if (origin && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return json(res, 403, { error: 'not from this computer' });
      const set = JSON.parse(await readBody(req));
      const report = saveChanges(set, { force: Boolean(set?.force) });
      console.log(reportText(report));
      return json(res, 200, { ok: true, report, text: reportText(report) });
    }
    let file = normalize(join(ROOT, decodeURIComponent(pathname)));
    if (file !== ROOT && !file.startsWith(ROOT + sep)) return res.writeHead(403).end('Forbidden');
    let info = await stat(file).catch(() => null);
    if (info?.isDirectory()) { file = join(file, 'index.html'); info = await stat(file).catch(() => null); }
    if (!info) return res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    res.writeHead(200, { 'content-type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFile(file));
  } catch (err) {
    json(res, 500, { error: String(err?.message ?? err) });
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Translation page: http://localhost:${port}/tools/translate/   (the app: http://localhost:${port}/?translate=1)`);
});
