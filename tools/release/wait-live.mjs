// Waits until the site shows a version three times in a row (GitHub's servers do not all change at once), 14 minutes at
// most. Then says how GitHub's own build stands, when `gh` is there.
//   node tools/release/wait-live.mjs [version]    (default: the version of HEAD)
import { execFileSync } from 'node:child_process';
import { SITE, liveVersion, published, say, sleep } from './site.mjs';

const want = process.argv[2] ?? published().version;
let row = 0, last = '';
for (const end = Date.now() + 14 * 60_000; Date.now() < end && row < 3;) {
  const now = await liveVersion();
  if (now !== last) say('live:', now);
  last = now;
  row = now === want ? row + 1 : 0;
  if (row < 3) await sleep(5000);
}
if (row === 3) say(`${want} is there`);
else {
  say(`${want} did not come`);
  const [, owner, repo] = /^https:\/\/([^.]+)\.github\.io\/([^/]+)\//.exec(SITE) ?? [];
  try {
    say(execFileSync('gh', ['api', `repos/${owner}/${repo}/pages/builds`, '--jq', '.[0:2][] | [.status, .commit[0:7], .created_at, (.error.message // "")] | @tsv'], { encoding: 'utf8' }).trim());
  } catch { say('(gh, which could say why, is not there)'); }
  process.exitCode = 1;
}
