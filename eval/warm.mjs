// Pre-computes embeddings for every text experiments commonly need, so they start from a warm cache.
// Usage: node eval/warm.mjs [--split all]   (holdout needs FOCUSFEED_HOLDOUT_DIR)
import { LEXICON } from '../src/engine/lexicon.ts';
import { REFERENCE_CORPUS } from '../src/engine/reference-corpus.ts';
import { baselineTexts } from './lib/baseline.mjs';
import { fieldsFor, loadChannels, loadTopics, loadVideos } from './lib/data.mjs';
import { embedAll } from './lib/embed.mjs';
import { loadKB } from './lib/run.mjs';

const split = process.argv.includes('--split') ? process.argv[process.argv.indexOf('--split') + 1] : 'dev';
const videos = loadVideos(split === 'dev' ? 'dev' : 'all');
const channels = loadChannels(split === 'dev' ? 'dev' : 'all');
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const texts = new Set();
const add = (...list) => list.flat().forEach((t) => { const c = typeof t === 'string' ? t : ''; if (c.trim()) texts.add(c); });

for (const v of videos) {
  const f = fieldsFor(v, 'watch+all', channels);
  const self = fieldsFor(v, 'card+channel', channels).channelSelf;
  const d = clean(f.description);
  add(f.title, clean(f.title), `${clean(f.title)} — ${clean(f.channel)}`, f.channel, baselineTexts(f), baselineTexts(fieldsFor(v, 'card', channels)));
  add(d.slice(0, 300), d.slice(0, 600), d.slice(0, 1000), f.tags, f.tags.slice(0, 12).join(', '), f.category, f.chapters, f.chapters.join('. '), f.hashtags, f.rich);
  add(fieldsFor(v, 'card+snippet', channels).snippet);
  add(f.comments.map((c) => c.text));
  const tr = clean(f.transcript);
  add(tr.slice(0, 500), tr.slice(0, 1000));
  for (let i = 0; i < Math.min(tr.length, 3000); i += 600) add(tr.slice(i, i + 600));
  add(f.channelRecent.flatMap((r) => [r.title, r.description]));
  if (self) add(self.title, self.description);
}
for (const e of loadKB()) add(e.name, e.aliases, e.terms, e.examples);
add(REFERENCE_CORPUS, LEXICON.flatMap((e) => [...e.names, ...e.terms]), loadTopics(split === 'dev' ? 'dev' : 'all').flatMap((t) => t.phrasings));

const t0 = Date.now();
await embedAll([...texts]);
console.log(`${texts.size} texts ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
