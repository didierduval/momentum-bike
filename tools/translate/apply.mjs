// Apply a changes file from the translation page (tools/translate/) to js/i18n/*.js: the file the page downloads
// ("Download changes"), for example one a reviewer sent back. Checks each change first (see save.mjs) and says what
// it did. Node, no dependencies.
//   node tools/translate/apply.mjs <changes.json>            write the changes
//   node tools/translate/apply.mjs <changes.json> --dry-run  only say what would change
//   node tools/translate/apply.mjs <changes.json> --force    also over texts that changed since the edit
import { readFileSync } from 'node:fs';
import { reportText, saveChanges } from './save.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('Usage: node tools/translate/apply.mjs <changes.json> [--dry-run] [--force]');
  process.exit(2);
}
const set = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, ''));
if (set?.kind !== 'momentum-texts') {
  console.error(`${file} is not a changes file of the translation page (kind: momentum-texts).`);
  process.exit(2);
}
const dryRun = args.includes('--dry-run');
const report = saveChanges(set, { force: args.includes('--force'), dryRun });
console.log((dryRun ? '[dry run] ' : '') + reportText(report));
console.log('Then run: npm test');
process.exit(report.conflicts.length || report.refused.length ? 1 : 0);
