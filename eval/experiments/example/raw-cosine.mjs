// Minimal experiment: raw cosine between the topic phrase and "title — channel".
// Run from the project root:  node eval/experiments/example/raw-cosine.mjs
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { report } from '../../lib/run.mjs';

async function makeScorer({ videos, phrases, tier, channels }) {
  const text = (v) => { const f = fieldsFor(v, tier, channels); return `${f.title} — ${f.channel}`; };
  await embedAll([...phrases, ...videos.map(text)]);
  return (video, phrase) => dot(E(text(video)), E(phrase));
}

await report('raw cosine, title — channel', makeScorer, { tiers: ['card', 'watch'] });
