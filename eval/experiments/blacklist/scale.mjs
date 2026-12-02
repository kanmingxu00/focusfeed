// Does the margin transfer across score scales? Expresses the margin as a fraction of the scorer's own threshold
// and counts useful/false vetoes (pooled over carve-out persona variants) for three scorers with different scales:
// the baseline (z-like, tau ~2.7), baseline + KB anchors (tau ~3.4) and raw cosine (tau ~0.35, poorly calibrated).
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll } from '../../lib/embed.mjs';
import { makeScorer as makeKb } from './scorer.mjs';
import { scoreTier, kindOf, expected, withPhrasings } from './common.mjs';

async function makeRaw({ videos, phrases, tier, channels }) {
  const text = (v) => { const f = fieldsFor(v, tier, channels); return `${f.title} — ${f.channel}`; };
  await embedAll([...phrases, ...videos.map(text)]);
  return (video, phrase) => dot(E(text(video)), E(phrase));
}
const F = [-0.1, 0, 0.05, 0.1, 0.15, 0.2, 0.3];
for (const [which, mk] of [['baseline', makeBaselineScorer], ['kb anchors', makeKb], ['raw cosine', makeRaw]]) for (const tier of ['card', 'watch']) {
  const T = await scoreTier(mk, tier);
  const tau = T.scorer.tau;
  const rows = [];
  for (const p of withPhrasings(T.personas, T.topics).filter((x) => kindOf(x) === 'carve')) for (const v of T.videos) {
    const want = expected(v, p); if (want === 'borderline') continue;
    const a = Math.max(...p.allowPhrases.map((x) => T.score(v, x))), b = Math.max(...p.blockPhrases.map((x) => T.score(v, x)));
    if (a >= tau) rows.push({ a, b, hide: want === 'hide' });
  }
  const count = (pred) => { const u = rows.filter((r) => r.hide && pred(r)).length, f = rows.filter((r) => !r.hide && pred(r)).length; return `${u}-${f}=${u - f}`.padStart(10); };
  console.log(`${which.padEnd(11)} ${tier.padEnd(5)} tau=${tau.toFixed(2)} pass: ${rows.filter((r) => !r.hide).length} show / ${rows.filter((r) => r.hide).length} hide | veto@tau ${count((r) => r.b >= tau)} | margin as fraction of tau: ${F.map((f) => `${f}:${count((r) => r.b >= r.a - f * tau)}`).join(' ')}`);
}
