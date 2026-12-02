// Merges the independent labellers' votes into eval/corpus/labels.json by majority.
//   yes         at least two labellers said yes
//   no          at least two said no and nobody said yes
//   borderline  everything else (excluded from accuracy)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/embed.mjs';

const corpus = join(ROOT, 'eval/corpus');
const { topics } = JSON.parse(readFileSync(join(ROOT, 'eval/topics.json'), 'utf8'));
const keys = new Set(topics.map((t) => t.key));
const votes = new Map(); // videoId -> topic -> [votes]
const voters = new Map(); // videoId -> number of labellers that covered it
const problems = [];

for (const file of readdirSync(join(corpus, 'label-out')).filter((f) => f.endsWith('.json'))) {
  let rows;
  try { rows = JSON.parse(readFileSync(join(corpus, 'label-out', file), 'utf8')); } catch (e) { problems.push(`${file}: invalid JSON`); continue; }
  if (!Array.isArray(rows)) { problems.push(`${file}: not an array`); continue; }
  for (const row of rows) {
    if (!row?.videoId) continue;
    voters.set(row.videoId, (voters.get(row.videoId) ?? 0) + 1);
    const cell = votes.get(row.videoId) ?? new Map();
    votes.set(row.videoId, cell);
    for (const [kind, list] of [['yes', row.yes ?? []], ['borderline', row.borderline ?? []]]) {
      for (const key of list) {
        if (!keys.has(key)) { problems.push(`${file}: unknown topic "${key}"`); continue; }
        cell.set(key, [...(cell.get(key) ?? []), kind]);
      }
    }
  }
}

const labels = {};
let agree = 0, cells = 0, yes = 0, borderline = 0;
for (const [videoId, cell] of votes) {
  const n = voters.get(videoId);
  labels[videoId] = {};
  for (const [key, list] of cell) {
    const y = list.filter((v) => v === 'yes').length;
    const b = list.filter((v) => v === 'borderline').length;
    const no = n - y - b;
    cells++;
    if (y === n || no === n) agree++;
    if (y >= 2) { labels[videoId][key] = 'yes'; yes++; }
    else if (no >= 2 && y === 0) { /* no */ }
    else { labels[videoId][key] = 'borderline'; borderline++; }
  }
}
writeFileSync(join(corpus, 'labels.json'), JSON.stringify(labels, null, 0));
const coverage = [...voters.values()];
console.log(`labelled videos: ${votes.size}; labellers per video: min ${Math.min(...coverage)}, max ${Math.max(...coverage)}`);
console.log(`cells with any non-"no" vote: ${cells}; unanimous: ${agree}; final yes: ${yes}; final borderline: ${borderline}`);
if (problems.length) console.log(`problems (${problems.length}):\n  ${[...new Set(problems)].slice(0, 20).join('\n  ')}`);
