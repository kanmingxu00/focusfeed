// Step 11: final choices for the rescue rule — how many comments, how wide the band, and whether it should
// apply to "Show me" topics, "Never show me" topics, or both. Also the share of watch pages that would
// trigger the extra request (on this topic-heavy corpus).
// Run: node eval/experiments/comments/11-final-checks.mjs
import { AGG, prepare, select } from './common.mjs';
import { data, pct } from './evalkit.mjs';
import { evaluateAt } from './taukit.mjs';

const { videos, topics, channels } = data;
const phrases = [...new Set(topics.flatMap((t) => t.phrasings))];
const ctx = await prepare({ videos, phrases, tier: 'watch+comments', channels });
const bm = new Map(), cm = new Map();
const base = (v, p) => { const k = v.videoId + p; if (!bm.has(k)) bm.set(k, ctx.base(v, p)); return bm.get(k); };
const C = (take) => (v, p) => { const k = take + v.videoId + p; if (!cm.has(k)) { const cs = select(ctx.comments(v), { take }); cm.set(k, cs.length >= 3 ? AGG.top3(ctx, cs, p) : null); } return cm.get(k); };
const rescue = ({ take = 12, floor = 3.5, cap = 1 }) => {
  const c = C(take);
  return {
    scoreAt: (v, p) => { const s = base(v, p), x = c(v, p); return x !== null && x >= floor ? Math.max(s, Math.min(x, s + cap)) : s; },
    fetched: (v, p, tau) => { const s = base(v, p); return s < tau && tau - s <= cap; },
  };
};
const baseAt = (v, p) => base(v, p);
const B = evaluateAt(baseAt);
const halves = (r) => r.personas.folds.map((f) => `${f.half} ${pct(f.result.accuracy)} (shown ${pct(f.result.wronglyShown)}, hidden ${pct(f.result.wronglyHidden)})`).join('  ');
const line = (name, r) => `${name.padEnd(40)} ${pct(r.macroF1).padStart(6)} @${r.tau.toFixed(2)} ${pct(r.cvMacroF1).padStart(6)} | ${pct(r.personas.accuracy).padStart(6)} ${pct(r.personas.wronglyShown).padStart(6)} ${pct(r.personas.wronglyHidden).padStart(6)} | fetch ${pct(r.personas.fetchRate).padStart(6)} | ${halves(r)}`
  + (r === B ? '' : ` | persona errors fixed ${[...B.personas.errors].filter((e) => !r.personas.errors.has(e)).length} new ${[...r.personas.errors].filter((e) => !B.personas.errors.has(e)).length}`);
console.log(`${'variant'.padEnd(40)} ${'macroF1 @τ'.padStart(12)} ${'cvF1'.padStart(6)} | ${'pAcc'.padStart(6)} ${'wShow'.padStart(6)} ${'wHide'.padStart(6)} |`);
console.log(line('baseline watch', B));
for (const take of [12, 20]) for (const cap of [1, 1.5]) {
  const f = rescue({ take, cap });
  console.log(line(`rescue first ${take}, cap ${cap} (both lists)`, evaluateAt(f.scoreAt, { fetched: f.fetched })));
}
const f = rescue({ take: 12, cap: 1 });
console.log(line('  … "Show me" topics only', evaluateAt(f.scoreAt, { blockScoreAt: baseAt, fetched: (v, p, tau, role) => role === 'allow' && f.fetched(v, p, tau) })));
console.log(line('  … "Never show me" topics only', evaluateAt(baseAt, { blockScoreAt: f.scoreAt, fetched: (v, p, tau, role) => role === 'block' && f.fetched(v, p, tau) })));
