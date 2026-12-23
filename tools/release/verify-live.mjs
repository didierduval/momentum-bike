// Every file of the published app, byte for byte against the commit it should be. Only reads.
//   node tools/release/verify-live.mjs [commit]    (default: HEAD)
import { SITE, each, insist, people, published, say, shownAll } from './site.mjs';

const commit = process.argv[2] ?? 'HEAD';
const { version, files } = published(commit);
// the offline copy's files as the app asks for them, the three a browser asks for by itself, and the clips and pictures of the exercises
const asked = [...files.map((f) => [f, `${f}?v=${version}`]), ['sw.js', 'sw.js'], ['index.html', ''], ['manifest.webmanifest', 'manifest.webmanifest'],
  ...people(commit).map((f) => [f, f])];
const commits = shownAll(commit, [...new Set(asked.map(([f]) => f))]);
const bad = [];
let same = 0, again = 0;

const get = (url) => insist(async () => {
  const r = await fetch(SITE + url, { cache: 'no-store' });
  return { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
}, () => { again += 1; });

await each(asked, 6, async ([file, url]) => {
  try {
    const want = commits.get(file);
    const { status, body } = await get(url);
    if (status === 200 && body.equals(want)) same += 1;
    else bad.push(`${url || '/'}: HTTP ${status}, ${body.length} bytes instead of ${want.length}`);
  } catch (err) { bad.push(`${url || '/'}: ${err.cause?.code ?? err.message}`); }
});
say(`${version}: ${same} of ${asked.length} files are the commit's${again ? `, ${again} asked for again` : ''}`);
for (const b of bad) console.log('  ', b);
process.exitCode = bad.length ? 1 : 0;
