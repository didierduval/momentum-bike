# The texts page (tools/translate/)

A tool for the rider and a reviewer to check and fix the app's English, German and French texts. It is not part of
the app: no menu links to it, and the offline copy (sw.js) does not hold it.

## On the rider's computer (with saving)

1. `node tools/translate/serve.mjs` and open http://localhost:8742/tools/translate/
   (`?view=en,de` shows English and German only, `?view=en,fr` English and French).
2. Click a text and type; Enter keeps it and opens the next one. Under a text, the check's suggestions:
   Accept, Edit, Reject. The panel on the right says where the app uses the text and what stands next to it.
   `?` shows all the keys.
3. "Save to the files" writes into `js/i18n/*.js` (and `docs/UX_SPEC.md`, which quotes the English). Then `npm test`.

Changes wait in the browser until they are saved, even when the page is closed.

## For a reviewer on another computer

- `node tools/translate/bundle.mjs --view en,de` makes one file, `tools/translate/out/momentum-texts-review.html`
  (about 2 MB, never committed). Send it. The reviewer opens it in a browser, works, clicks "Download changes" and
  sends that small `.json` file back.
- Once this is published, the same page is also at https://didierduval.github.io/momentum-bike/tools/translate/?view=en,de
- Back here: "Load changes" in the page, then "Save to the files". Or:
  `node tools/translate/apply.mjs momentum-texts-….json --dry-run`, then without `--dry-run`.

Saving refuses unknown keys, a text that changed in the files since the reviewer's copy, and a German or French text
that lost a `{placeholder}` or a `[ ]` / `**` mark. French and German typography is set right on the way
(spaces before `; ! ? : %`, `« »`, `„…“`).

## Translate mode in the app

Add `?translate=1` to the app's address (localhost or the live site). A bar shows at the bottom left: "Pick", then tap
any text to see its key and its three languages and change them. The screen shows the change at once, and the texts
page of the same site has it too. Alt+click works without "Pick". "Stop" or `?translate=0` ends it. The code is
`dev/translate-mode.js`; `js/ui/strings.js` loads it only behind that flag.

## Files

- `dict-file.mjs`: reads and writes the dictionaries line by line (used by the page and by Node).
- `typography.mjs`: French and German typography.
- `save.mjs`, `apply.mjs`, `serve.mjs`: saving.
- `build-context.mjs` → `context.json`: where each key is used (file, line, function, page). Run it again after
  bigger code changes.
- `merge-findings.mjs` → `suggestions.json`: the language check's suggestions and its open glossary questions.
- `bundle.mjs`: the one-file copy for a reviewer.

## Not covered

The page covers `js/i18n/*.js` only. The Android texts, the plan texts (`config/plans.json`) and the food names were
checked by hand: see `other-texts.md` (spacing fixed, 31 changes, all applied in 4.16.0). Search words (`js/core/search-words.js`) are
never shown; the website (`tools/site/texts.mjs`) is separate.
