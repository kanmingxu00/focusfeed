// Lab 13: what the final pipeline still gets wrong (per phrase, at the fixed threshold).
import { evalTier } from './pipe.mjs';
import { FINAL_P, FINAL_ST } from './cmp.mjs';
import { devData, f1, prf } from './evalkit.mjs';
import { combine } from './core.mjs';
import { partsFor } from './pipe.mjs';
const data = devData();
for (const tier of ['card', 'card+channel', 'watch', 'watch+transcript']) {
  const r = await evalTier(tier, FINAL_ST, FINAL_P);
  console.log(`\n== ${tier}: per phrase at tau ${FINAL_P.tau}  (P R F1 fp fn)`);
  for (const t of r.tasks) { const m = prf(t.scores, t.labels, FINAL_P.tau); console.log(`  ${t.topic.padEnd(18)} ${t.phrase.padEnd(28)} ${f1(m.precision)} ${f1(m.recall)} ${f1(m.f1)}  fp ${String(m.fp).padStart(2)} fn ${String(m.fn).padStart(2)}`); }
}
if (process.argv.includes('--cases')) {
  const tier = 'watch+transcript';
  const parts = await partsFor(tier, FINAL_ST);
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue;
    const c = combine(parts(v, phrase), FINAL_P);
    const shown = c.score >= FINAL_P.tau;
    if (shown !== (lab === 'yes')) console.log(`${shown ? 'FP' : 'FN'} [${phrase}] ${c.score.toFixed(2)} card ${c.card.toFixed(2)} base ${c.base.toFixed(2)} ${c.field}${c.via ? ` via ${c.via}` : ''}${c.transcript !== undefined ? ` tr ${c.transcript.toFixed(2)}` : ''} :: ${v.title.slice(0, 70)} — ${v.channel}`);
  }
}
