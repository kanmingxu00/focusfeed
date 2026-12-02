// Reproduction through the harness + per phrasing + per persona half + fixed-threshold persona accuracy.
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { evaluateTier } from '../../../lib/run.mjs';
import { evaluateScorer, evaluatePersonas } from '../../../lib/metrics.mjs';
import { makeScorer } from '../best.mjs';
import { data, prepare, rule, tasks, fixBreak, resolve, pc } from './kit.mjs';

const base = await evaluateTier(makeBaselineScorer, 'watch', data);
const best = await evaluateTier(makeScorer, 'watch+comments', data);
const line = (n, r) => console.log(`${n.padEnd(28)} mAP ${pc(r.scorer.mAP)} macroF1 ${pc(r.scorer.macroF1)} cv ${pc(r.scorer.cvMacroF1)} tau ${r.scorer.tau.toFixed(2)} | acc ${pc(r.personas.accuracy)} shown ${pc(r.personas.wronglyShown)} hidden ${pc(r.personas.wronglyHidden)}  folds ${JSON.stringify(r.personas.folds.map((f) => [f.testedOn, +f.params.tau.toFixed(2), +f.params.tauBlock.toFixed(2), f.params.margin]))}`);
line('baseline watch', base); line('best.mjs watch+comments', best);

// my re-implementation must agree with theirs
const ctx = await prepare();
const mine = rule(ctx);
let maxDiff = 0; for (const v of data.videos) for (const t of data.topics) for (const p of t.phrasings) maxDiff = Math.max(maxDiff, Math.abs(mine(v, p) - best.score(v, p)));
console.log('max |my rule - best.mjs| =', maxDiff);

console.log('\nper phrasing index (scorer metrics)');
for (const pi of [0, 1, 2]) {
  const b = evaluateScorer(ctx.W, { videos: data.videos, topics: data.topics, phrasings: [pi] });
  const r = evaluateScorer(mine, { videos: data.videos, topics: data.topics, phrasings: [pi] });
  console.log(`  phrasing ${pi}: baseline mAP ${pc(b.mAP)} F1 ${pc(b.macroF1)} cv ${pc(b.cvMacroF1)} (tau ${b.tau.toFixed(2)})  |  rule mAP ${pc(r.mAP)} F1 ${pc(r.macroF1)} cv ${pc(r.cvMacroF1)} (tau ${r.tau.toFixed(2)})  | dF1 ${(100 * (r.macroF1 - b.macroF1)).toFixed(1)} dcv ${(100 * (r.cvMacroF1 - b.cvMacroF1)).toFixed(1)}`);
}
console.log('\npersona (harness cross-validated) by half and by phrasing');
const grp = (r, f) => { const m = new Map(); for (const p of r.personas.perPersona) { const k = f(p); (m.get(k) ?? m.set(k, []).get(k)).push(p); } return m; };
const avg = (rows, f) => { const xs = rows.map(f); return xs.reduce((a, b) => a + b, 0) / xs.length; };
for (const [name, f] of [['half', (p) => p.half], ['phrasing', (p) => p.phrasing]]) {
  const gb = grp(base, f), gr = grp(best, f);
  for (const k of [...gb.keys()].sort()) console.log(`  ${name} ${k}: acc ${pc(avg(gb.get(k), (p) => p.accuracy))} -> ${pc(avg(gr.get(k), (p) => p.accuracy))}   shown ${pc(avg(gb.get(k), (p) => p.wronglyShown))} -> ${pc(avg(gr.get(k), (p) => p.wronglyShown))}   hidden ${pc(avg(gb.get(k).filter((p) => p.shouldShow > 0), (p) => p.wronglyHidden))} -> ${pc(avg(gr.get(k).filter((p) => p.shouldShow > 0), (p) => p.wronglyHidden))}`);
}
console.log('\npersona accuracy at FIXED strictness (tauBlock = tau, margin 0), all 48 variants, and by half');
for (const tau of [1.5, 2.0, 2.5, 2.8, 3.0, 3.25, 3.5]) {
  const dec = (s) => (video, persona) => resolve({ allow: persona.allowPhrases.map((p) => s(video, p)), block: persona.blockPhrases.map((p) => s(video, p)) }, { tau });
  const out = [];
  for (const subset of [data.personas, data.personas.filter((p) => p.half === 'A'), data.personas.filter((p) => p.half === 'B')]) {
    const b = evaluatePersonas(dec(ctx.W), { videos: data.videos, topics: data.topics, personas: subset });
    const r = evaluatePersonas(dec(mine), { videos: data.videos, topics: data.topics, personas: subset });
    out.push(`acc ${pc(b.accuracy)}->${pc(r.accuracy)} shown ${pc(b.wronglyShown)}->${pc(r.wronglyShown)} hidden ${pc(b.wronglyHidden)}->${pc(r.wronglyHidden)}`);
  }
  console.log(`  tau ${tau}: ALL ${out[0]} | A ${out[1]} | B ${out[2]}`);
}
console.log('\nfix/break at fixed tau, by phrasing index: fix/break (distinct video-topic)');
for (const tau of [2.5, 3.0, 3.5]) {
  const all = fixBreak(ctx.W, mine, tasks(), tau);
  const per = [0, 1, 2].map((pi) => { const x = fixBreak(ctx.W, mine, tasks([pi]), tau); return `p${pi} ${x.fix}/${x.brk}`; }).join('  ');
  const perTopic = data.topics.map((t) => { const x = fixBreak(ctx.W, mine, tasks().filter((k) => k.topic === t.key), tau); return x.fix || x.brk ? `${t.key} ${x.fix}/${x.brk}` : null; }).filter(Boolean).join(', ');
  console.log(`  tau ${tau}: ${all.fix}/${all.brk} (${all.dfix}/${all.dbrk})  ${per}\n      ${perTopic}`);
}
// fetch rate and lazy equivalence
for (const tau of [2.5, 3.0, 3.5]) {
  let n = 0, fetch = 0, mismatch = 0;
  for (const t of tasks()) for (const v of t.usable) {
    n++; const w = ctx.W(v, t.phrase); if (w >= 2 && w < tau) fetch++;
    const cs = ctx.CS(v, t.phrase).slice(0, 12); let c = null; if (cs.length >= 3) { const r = [...cs].sort((a, b) => b - a).slice(0, 3); c = (r[0] + r[1] + r[2]) / 3; }
    const lazy = w >= tau || (w >= 2 && w < tau && c !== null && c >= Math.max(tau, 3.5));
    if (lazy !== (mine(v, t.phrase) >= tau)) mismatch++;
  }
  console.log(`  tau ${tau}: fetch rate ${pc(fetch / n)}% of video-topic decisions; lazy-rule mismatches ${mismatch}`);
}
