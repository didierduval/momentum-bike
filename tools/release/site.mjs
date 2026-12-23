// What the checks of a published version share: the site's address (the only place it stands here), the version it
// shows, and the files a commit publishes.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** Ends with a slash. MOMENTUM_SITE: another copy, e.g. http://localhost:5173/ to try these scripts. */
export const SITE = process.env.MOMENTUM_SITE || 'https://didierduval.github.io/momentum-bike/';
/**
 * What the browser opens. On this computer the app works offline only when asked to, and by the bare name `localhost` an
 * update downloads everything (sw.js LOCAL); by this one, the same server, it updates as on the site (4.17.1).
 */
export const PAGE = SITE.replace(/^http:\/\/localhost(?=[:/])/, 'http://momentum.localhost') + (/^http:\/\/localhost[:/]/.test(SITE) ? '?sw=1' : '');
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const say = (...a) => console.log(new Date().toLocaleTimeString('sv'), ...a);

/** A file as it is in a commit. */
export const shown = (commit, file) => execFileSync('git', ['show', `${commit}:${file}`], { cwd: ROOT, maxBuffer: 64 << 20 });

/** The version a commit publishes and the files of its offline copy (sw.js). */
export function published(commit = 'HEAD') {
  const sw = shown(commit, 'sw.js').toString('utf8');
  const version = /const VERSION = '([^']+)'/.exec(sw)[1];
  const list = /const PRECACHE = \[([\s\S]*?)\n\];/.exec(sw)[1].replace(/\/\/.*$/gm, '');
  return { version, files: [...new Set([...list.matchAll(/'([^']+)'/g)].map((m) => m[1].replace(/^\.\//, '') || 'index.html'))] };
}

/** The people who show the exercises (4.22.0): clips and pictures the app keeps on first use, in no offline copy. None before 4.22.0. */
export const people = (commit = 'HEAD') => execFileSync('git', ['ls-tree', '-r', '--name-only', commit, 'assets/mo/'], { cwd: ROOT }).toString('utf8').split('\n').filter(Boolean);

/** Many files of a commit at once: name → bytes. */
export function shownAll(commit, files) {
  const out = execFileSync('git', ['cat-file', '--batch'], { cwd: ROOT, maxBuffer: 256 << 20, input: files.map((f) => `${commit}:${f}\n`).join('') });
  const all = new Map();
  let at = 0;
  for (const f of files) {   // "<hash> blob <size>\n<bytes>\n", or "<name> missing\n"
    const line = out.indexOf(10, at), size = Number(/ blob (\d+)$/.exec(out.toString('latin1', at, line))?.[1] ?? NaN);
    if (Number.isNaN(size)) throw new Error(`${f} is not in ${commit}`);
    all.set(f, out.subarray(line + 1, line + 1 + size));
    at = line + size + 2;
  }
  return all;
}

/** The version the site shows now, or why it does not answer. */
export async function liveVersion() {
  const text = await fetch(`${SITE}sw.js?u=${Math.random()}`, { cache: 'no-store' }).then((r) => r.text()).catch((e) => e.cause?.code ?? e.message);
  return /const VERSION = '([^']+)'/.exec(text)?.[1] ?? 'no answer';
}

/** Six tries while the line drops or the server is busy (HTTP 5xx); any other answer counts. `ask` gives { status, … }; `again` hears of each new try. */
export async function insist(ask, again = () => {}) {
  for (let n = 1; ; n += 1) {
    try {
      const r = await ask();
      if (r.status < 500 || n === 6) return r;
    } catch (err) { if (n === 6) throw err; }
    again();
    await sleep(400 * n);
  }
}

/** `work` for every item, `n` at a time. */
export async function each(items, n, work) {
  const todo = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (todo.length) await work(todo.shift()); }));
}
