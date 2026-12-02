// How does the best fixed threshold move when unrelated videos are k times as common (each negative counted k times)?
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorerWith } from '../final.mjs';
const data = loadSplit('dev'), kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const taus = [3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 4.0];
for (const unknown of [false, true]) for (const k of [1, 2, 4]) {
  const row = [];
  for (const tau of taus) {
    const per = [];
    for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) {
      const score = await makeScorerWith({ tau, unknown })({ videos: data.videos, phrases, tier, channels: data.channels, kb });
      const fs = [];
      for (const topic of data.topics) { const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline'); for (const ph of topic.phrasings) { let tp = 0, fp = 0, fn = 0; for (const v of usable) { const yes = v.labels?.[topic.key] === 'yes', shown = score(v, ph) >= tau; if (shown && yes) tp++; else if (shown) fp += k; else if (yes) fn++; } fs.push(2 * tp / Math.max(1, 2 * tp + fp + fn)); } }
      per.push(mean(fs));
    }
    row.push(mean(per));
  }
  console.log(`${unknown ? 'unknown' : 'known  '} negatives x${k}: mean F1 over 4 tiers at tau ${taus.join('/')}: ${row.map((x) => (100 * x).toFixed(1)).join('  ')}`);
}
