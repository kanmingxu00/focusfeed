// Splits the raw collection into shuffled, source-blind batches for labelling.
// Usage: node eval/make-label-batches.mjs [--size 14]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/embed.mjs';

const size = process.argv.includes('--size') ? Number(process.argv[process.argv.indexOf('--size') + 1]) : 14;
const corpus = join(ROOT, 'eval/corpus');
const videos = readFileSync(join(corpus, 'videos.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const order = (id) => createHash('sha1').update(`shuffle:${id}`).digest('hex');
videos.sort((a, b) => order(a.videoId).localeCompare(order(b.videoId)));

const dir = join(corpus, 'label-batches');
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
mkdirSync(join(corpus, 'label-out'), { recursive: true });
let n = 0;
for (let i = 0; i < videos.length; i += size) {
  const batch = videos.slice(i, i + size).map((v) => ({
    videoId: v.videoId,
    title: v.title,
    channel: v.channel,
    youtubeCategory: v.category,
    minutes: Math.round(v.lengthSeconds / 60),
    tags: v.tags.slice(0, 15),
    description: v.description.replace(/\s+/g, ' ').slice(0, 700),
    chapters: v.chapters.slice(0, 12),
    gameOrMusicBox: v.richMetadata,
    hashtags: v.hashtags,
  }));
  writeFileSync(join(dir, `batch-${String(n).padStart(2, '0')}.json`), JSON.stringify(batch, null, 1));
  n++;
}
console.log(`${videos.length} videos → ${n} batches of up to ${size} in eval/corpus/label-batches`);
