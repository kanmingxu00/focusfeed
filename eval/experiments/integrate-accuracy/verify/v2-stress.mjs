// Fixed-constant numbers with the verifier's implementation and metrics; per phrasing, per persona half; each constant perturbed.
import { build, decide, C } from './vimpl.mjs';
import { ctx, tasksOf, f1At, cv, personas, memo, p1, data } from './vkit.mjs';

const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const caches = new Map(); // crowd cache per kCrowd
const cacheFor = (k) => { if (!caches.has(k)) caches.set(k, new Map()); return caches.get(k); };
async function measure(tier, over = {}, tau = C.tau) {
  const c = { ...C, ...over };
  const score = memo(await build(ctx(tier), over, { crowdCache: cacheFor(c.kCrowd) }));
  const tasks = tasksOf(score);
  const cvr = cv(tasks);
  const per = personas(score, decide, { tau: over.tau ?? tau });
  return { f1: f1At(tasks, over.tau ?? tau), ...cvr, per, tasks, score };
}
const line = (name, m, ref) => `${name.padEnd(34)} mAP ${p1(m.mAP)} cvAll ${p1(m.cvAll)} F1@tau ${p1(m.f1)} best ${m.bestTau.toFixed(2)}/${p1(m.bestF1)} loo ${p1(m.loo)} | acc ${p1(m.per.acc)} shown ${p1(m.per.shown)} hidden ${p1(m.per.hidden)} errs ${String(m.per.errs).padStart(4)}${ref ? ` | d cvAll ${p1(m.cvAll - ref.cvAll, 5)} dF1 ${p1(m.f1 - ref.f1, 5)} dacc ${p1(m.per.acc - ref.per.acc, 5)} derrs ${String(m.per.errs - ref.per.errs).padStart(4)}` : ''}`;

console.log('== A. fixed constants, verifier implementation + verifier metrics ==');
const ref = {};
for (const tier of TIERS) {
  const m = (ref[tier] = await measure(tier));
  console.log(line(tier, m));
  console.log(`   tau chosen over 924 halvings p10/p50/p90 ${m.tauP10.toFixed(2)}/${m.tauP50.toFixed(2)}/${m.tauP90.toFixed(2)}; leave-one-topic-out taus ${m.looTau.map((t) => t.toFixed(2)).join(' ')}`);
  console.log(`   half A ${p1(m.per.half.A.acc)}/${p1(m.per.half.A.shown)}/${p1(m.per.half.A.hidden)}  half B ${p1(m.per.half.B.acc)}/${p1(m.per.half.B.shown)}/${p1(m.per.half.B.hidden)} | phrasing acc ${[0, 1, 2].map((i) => p1(m.per.phr[i].acc)).join(' ')} shown/hidden ${[0, 1, 2].map((i) => `${p1(m.per.phr[i].shown, 4)}/${p1(m.per.phr[i].hidden, 4)}`).join(' ')} | F1@tau per phrasing ${[0, 1, 2].map((i) => p1(f1At(m.tasks.filter((t) => t.idx === i), C.tau))).join(' ')}`);
}

console.log('\n== B. threshold moved (bands follow tau, as the spec says) ==');
for (const d of [-1.05, -0.5, -0.25, -0.1, 0.1, 0.25, 0.5, 1.05]) {
  console.log(`tau ${(C.tau + d).toFixed(2)}: ` + (await Promise.all(TIERS.map(async (tier) => { const m = await measure(tier, { tau: C.tau + d }); return `${tier} F1 ${p1(m.f1)} acc ${p1(m.per.acc)} sh ${p1(m.per.shown, 4)} hid ${p1(m.per.hidden, 4)} errs ${m.per.errs}`; }))).join(' | '));
}

console.log('\n== C. one constant perturbed by about 30% each way (threshold fixed at 3.5) ==');
const P = [
  ['W', [0.35, 0.65], TIERS], ['kCeil', [2, 4], TIERS], ['kCrowd', [7, 13], TIERS], ['hint', [0.42, 0.78], TIERS],
  ['lexMin', [0.8, 0.9], ['card', 'watch']], ['kbTerms', [8, 11], ['card', 'watch']], ['kbPenalty', [0, 0.02, 0.04, 0.06], TIERS],
  ['handicap', [0.2, 0.4], ['watch', 'watch+transcript']], ['descChars', [420, 780], ['watch']], ['maxTags', [28, 52], ['watch']],
  ['uploads', [10], ['card+channel']], ['top', [2, 4], ['card+channel']], ['chWeight', [0.35, 0.65], ['card+channel']], ['chOffset', [0.35, 0.65], ['card+channel']], ['chBand', [0.875, 1.625], ['card+channel']],
  ['trChars', [840, 1560], ['watch+transcript']], ['trChunk', [420, 780], ['watch+transcript']], ['trMinWords', [35, 65], ['watch+transcript']], ['trWeight', [0.35, 0.65], ['watch+transcript']], ['trNeutral', [2.24, 2.9, 3.5, 4.16], ['watch+transcript']], ['trBand', [0.35, 0.65], ['watch+transcript']],
];
const worst = [];
for (const [name, values, tiers] of P) for (const value of values) for (const tier of tiers) {
  const m = await measure(tier, { [name]: value });
  console.log(line(`${name}=${value} · ${tier}`, m, ref[tier]));
  worst.push({ what: `${name}=${value} ${tier}`, dF1: m.f1 - ref[tier].f1, dAcc: m.per.acc - ref[tier].per.acc, dErr: m.per.errs - ref[tier].per.errs, dCv: m.cvAll - ref[tier].cvAll });
}
worst.sort((a, b) => a.dAcc - b.dAcc);
console.log('\nworst ten by persona accuracy at the fixed threshold:'); for (const w of worst.slice(0, 10)) console.log(`  ${w.what.padEnd(34)} dacc ${p1(w.dAcc)} derrs ${w.dErr} dF1@tau ${p1(w.dF1)} dcvAll ${p1(w.dCv)}`);
