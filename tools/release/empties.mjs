// Does the site send empty files? GitHub's servers did on 13 Dec 2026: "200 OK" with nothing in it, and only to who asks
// the way a browser does, for compressed files. So this asks that way (Node's fetch hides it). An update heals itself
// since 4.3.2, so an empty file here says: wait a few minutes before the rider updates. Only reads.
//   node tools/release/empties.mjs [commit]    (default: HEAD)
import http from 'node:http';
import https from 'node:https';
import { gunzipSync } from 'node:zlib';
import { SITE, each, insist, published, say, shownAll } from './site.mjs';

const commit = process.argv[2] ?? 'HEAD';
const { version, files } = published(commit);
const net = SITE.startsWith('https:') ? https : http;
const agent = new net.Agent({ keepAlive: true, maxSockets: 8 });
const get = (url) => new Promise((done, fail) => {
  const ask = net.get(url, { agent, headers: { 'accept-encoding': 'gzip', 'cache-control': 'no-cache' }, timeout: 15000 }, (r) => {
    const parts = [];
    r.on('data', (d) => parts.push(d));
    r.on('end', () => done({ status: r.statusCode, headers: r.headers, body: Buffer.concat(parts) }));
    r.on('error', fail);
  });
  ask.on('timeout', () => ask.destroy(new Error('no answer')));
  ask.on('error', fail);
});

const commits = shownAll(commit, files);
const bad = [];
let fresh = 0, again = 0;
await each(files, 8, async (f) => {
  try {
    const { status, headers, body: raw } = await insist(() => get(`${SITE}${f}?v=${version}`), () => { again += 1; });   // a dropped line is no empty file
    const body = headers['content-encoding'] === 'gzip' && raw.length ? gunzipSync(raw) : raw;
    if (status === 200 && body.equals(commits.get(f))) return;
    if (status === 200 && !body.length && headers['x-cache'] === 'MISS') fresh += 1;   // straight from the origin, no old copy on the way
    bad.push(`${f}: ${status !== 200 ? `HTTP ${status}` : body.length ? `other content, ${body.length} bytes` : `EMPTY, age ${headers.age ?? '?'} s`}`);
  } catch (err) { bad.push(`${f}: ${err.code ?? err.message}`); }
});
agent.destroy();
say(bad.length ? `${bad.length} of ${files.length} files come empty or wrong, ${fresh} of them fresh from GitHub` : `${files.length} files, none empty${again ? `, ${again} asked for again` : ''}`);
for (const b of bad.slice(0, 10)) console.log('  ', b);
process.exitCode = bad.length ? 1 : 0;
