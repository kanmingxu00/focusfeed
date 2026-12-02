// Merges collected transcripts into the dev and holdout corpus files.
// Usage: node eval/add-transcripts.mjs --holdout-dir <dir>
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/embed.mjs';

const dir = process.argv[process.argv.indexOf('--holdout-dir') + 1];
const transcripts = JSON.parse(readFileSync(join(dir, 'transcripts.json'), 'utf8'));
for (const path of [join(ROOT, 'eval/corpus/dev.jsonl'), join(dir, 'all.jsonl')]) {
  const rows = readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  for (const row of rows) row.transcript = transcripts[row.videoId] ?? '';
  writeFileSync(path, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  console.log(`${path.split('/').slice(-2).join('/')}: ${rows.filter((r) => r.transcript).length}/${rows.length} with transcript`);
}
