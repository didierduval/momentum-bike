# tools/release: is the published version good?

GitHub Pages publishes what is pushed to `main`. These scripts look at the result from outside, as a made-up person in an
empty Chrome. They only read, and they sign in nowhere. Needs Chrome, Node 22 and git; `gh` only to say why a build hangs.

## The order

0. When the version is set and nothing changes any more: `node tools/release/hashes.mjs`, and commit `sw.js`. An update downloads
   only the files whose hash in that list changed; `npm test` fails and names the command while the list does not fit.
1. Before the push: `npm test` and `node tools/look/check.mjs`.
2. Still before it, in a second window, and leave it running until it says "the update is good":

       node tools/release/update-user.mjs

   It installs the version that is live now, notes a drink, a weigh-in and a weekly goal, and says READY. Push then.
3. After the push, one command (about 3 minutes once GitHub has published):

       node tools/release/after-push.mjs

   It ends with "… is published and good", or names what is not.

## What each one does

| Script | What it looks at |
|---|---|
| `hashes.mjs [--check]` | writes the list of hashes in `sw.js` (`--check`: only says whether it fits) |
| `wait-live.mjs [version]` | waits until the site shows the version three times in a row, 14 minutes at most |
| `verify-live.mjs [commit]` | every file of the app and every clip and picture of the exercises, byte for byte against the commit |
| `empties.mjs [commit]` | no file comes empty when it is asked for compressed, as a browser does (GitHub sent some on 13 Dec 2026) |
| `first-start.mjs [version] [--pics folder]` | the whole setup, Today, the offline copy, then a start without a network |
| `update-user.mjs [--to version] [--minutes 40] [--pics folder]` | the update with the app's own button; the entries are still there |

Without arguments they take the commit and version of this folder. Each ends with 1 when something is wrong.

- "files are not the commit's" right after a push: GitHub's servers do not all change at once. Run it again after a minute.
- "come empty": wait some minutes before you update a phone. The app asks again for a lost file, but it takes longer.

The site's address stands in `site.mjs`, only there. To try the scripts without the site: `node tools/serve.mjs 5173`, then
the same commands with `MOMENTUM_SITE=http://localhost:5173/` in the environment. Their browser then opens
`http://momentum.localhost:5173/?sw=1`, the same server: there an update copies and compares as on the site. By the bare name
`localhost` it downloads everything, because files change there without a new list.
