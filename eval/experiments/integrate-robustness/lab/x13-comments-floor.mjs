// Label-free floor for the (not shipped) comments rescue: tail of the comment evidence on the null cohort.
import { E } from '../../../lib/embed.mjs';
import { makeScorerWith } from '../final.mjs';
import { data, KB } from './kit.mjs';
import { nullPhrases, quantile, sortNum } from './null.mjs';

const NP = nullPhrases(300, 7);
const sc = await makeScorerWith({ comments: { take: 12, floor: Infinity, band: 0 } })({ videos: data.videos, phrases: NP, tier: 'watch+comments', channels: data.channels, kb: KB });
const C = [], page = [];
for (const v of data.videos) {
  const rec = sc.records.get(v.videoId);
  if (!rec.comments || rec.comments.length < 3) continue;
  for (const p of NP) { const m = sc.models.get(p); const best = rec.comments.map((t) => sc.S(E(t), m).score).sort((a, b) => b - a).slice(0, 3); C.push((best[0] + best[1] + best[2]) / 3); page.push(sc.explain(v, p).base); }
}
const s = sortNum(C), sp = sortNum(page);
console.log('comment evidence (mean of best 3 of first 12) on the null cohort: ' + [0.5, 0.9, 0.99, 0.995, 0.999].map((q) => `p${q * 100} ${quantile(s, q).toFixed(2)}`).join('  '));
console.log('page score on the same pairs:                                    ' + [0.5, 0.9, 0.99, 0.995, 0.999].map((q) => `p${q * 100} ${quantile(sp, q).toFixed(2)}`).join('  '));
