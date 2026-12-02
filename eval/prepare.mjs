/**
 * Turns the raw collection into the files experiments read.
 *
 *   eval/corpus/videos.jsonl + labels.json  →  eval/corpus/dev.jsonl, channels.dev.json
 *                                             <holdout dir>/all.jsonl, channels.json
 *
 * The development file only contains development-split videos and only their labels for
 * development topics. Everything else goes to the holdout directory, outside the project.
 *
 * Usage: node eval/prepare.mjs --holdout-dir <dir> [--weak-labels]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/embed.mjs';

const arg = (name) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : undefined; };
const holdoutDir = arg('--holdout-dir');
if (!holdoutDir) throw new Error('--holdout-dir is required');
const weak = process.argv.includes('--weak-labels');

const corpus = join(ROOT, 'eval/corpus');
const { topics } = JSON.parse(readFileSync(join(ROOT, 'eval/topics.json'), 'utf8'));
const devKeys = new Set(topics.filter((t) => t.split === 'dev').map((t) => t.key));
const videos = readFileSync(join(corpus, 'videos.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const channels = JSON.parse(readFileSync(join(corpus, 'channels.json'), 'utf8'));

let labels;
if (weak) {
  // Stand-in until real labels exist: a video belongs to the topic it was searched for.
  labels = Object.fromEntries(videos.map((v) => [v.videoId, v.sourceTopic ? { [v.sourceTopic]: 'yes' } : {}]));
} else {
  if (!existsSync(join(corpus, 'labels.json'))) throw new Error('eval/corpus/labels.json not found (use --weak-labels for a dry run)');
  labels = JSON.parse(readFileSync(join(corpus, 'labels.json'), 'utf8'));
}

const strip = ({ sourceTopic, sourceKind, sourceQuery, ...rest }) => ({ ...rest, sourceKind });
const all = videos.map((v) => ({ ...strip(v), labels: labels[v.videoId] ?? {} }));
const dev = all.filter((v) => v.split === 'dev').map((v) => ({ ...v, labels: Object.fromEntries(Object.entries(v.labels).filter(([k]) => devKeys.has(k))) }));
const devChannels = Object.fromEntries(dev.map((v) => [v.channelId, channels[v.channelId]]).filter(([, c]) => c));

mkdirSync(holdoutDir, { recursive: true });
writeFileSync(join(corpus, 'dev.jsonl'), dev.map((v) => JSON.stringify(v)).join('\n') + '\n');
writeFileSync(join(corpus, 'channels.dev.json'), JSON.stringify(devChannels));
writeFileSync(join(holdoutDir, 'all.jsonl'), all.map((v) => JSON.stringify(v)).join('\n') + '\n');
writeFileSync(join(holdoutDir, 'channels.json'), JSON.stringify(channels));

const count = (rows, key) => rows.filter((v) => v.labels[key] === 'yes').length;
console.log(`dev: ${dev.length} videos, holdout+dev: ${all.length} videos${weak ? ' (WEAK LABELS)' : ''}`);
for (const t of topics) console.log(`  ${t.split.padEnd(8)} ${t.key.padEnd(20)} yes: ${String(count(all, t.key)).padStart(3)}  borderline: ${all.filter((v) => v.labels[t.key] === 'borderline').length}`);
