// Everything to check after a push to main, in order: the new version is there, every file is the commit's, none comes
// empty, a first start works (also without a network).
//   node tools/release/after-push.mjs [commit]    (default: HEAD; about 3 minutes after GitHub has published it)
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { published, say } from './site.mjs';

const commit = process.argv[2] ?? 'HEAD';
const { version } = published(commit);
const run = (name, arg) => {
  say(`--- ${name} ${arg}`);
  return spawnSync(process.execPath, [fileURLToPath(new URL(`${name}.mjs`, import.meta.url)), arg], { stdio: 'inherit' }).status === 0;
};
const wrong = [];
if (!run('wait-live', version)) wrong.push('wait-live');   // the old version is still there: nothing else to look at
else for (const [name, arg] of [['verify-live', commit], ['empties', commit], ['first-start', version]]) if (!run(name, arg)) wrong.push(name);
say(wrong.length ? `NOT GOOD: ${wrong.join(', ')}` : `${version} is published and good`);
process.exitCode = wrong.length ? 1 : 0;
