// Does each piece earn its keep on the combined pipeline, in every phrasing and both persona halves? (final.mjs switches, fixed constants)
import { makeScorer, makeScorerWith, resolve, PARAMS } from '../final.mjs';
import { ctx, tasksOf, f1At, perTopicAt, cv, personas, memo, p1, data } from './vkit.mjs';

const M = async (make, tier) => { const s = memo(await make(ctx(tier))); const tasks = tasksOf(s); return { s, tasks, c: cv(tasks), per: personas(s, resolve, PARAMS) }; };
const ref = {}; for (const t of ['card', 'card+channel', 'watch', 'watch+transcript']) ref[t] = await M(makeScorer, t);
const show = async (name, make, tiers) => {
  for (const tier of tiers) {
    const m = await M(make, tier), r = ref[tier];
    const fP = [0, 1, 2].map((i) => f1At(r.tasks.filter((t) => t.idx === i), 3.5) - f1At(m.tasks.filter((t) => t.idx === i), 3.5));
    const eP = [0, 1, 2].map((i) => m.per.phr[i].errs - r.per.phr[i].errs), eH = ['A', 'B'].map((h) => m.per.half[h].errs - r.per.half[h].errs);
    const a = perTopicAt(r.tasks, 3.5), b = perTopicAt(m.tasks, 3.5); const tp = Object.keys(a).map((k) => [k, a[k].f1 - b[k].f1]).sort((x, y) => y[1] - x[1]);
    const pos = tp.filter((x) => x[1] > 0.015).length, neg = tp.filter((x) => x[1] < -0.015).length;
    console.log(`${(name + ' · ' + tier).padEnd(52)} worth: cvAll ${p1(r.c.cvAll - m.c.cvAll)} loo ${p1(r.c.loo - m.c.loo)} F1@3.5 ${p1(f1At(r.tasks, 3.5) - f1At(m.tasks, 3.5))} [per phrasing ${fP.map((x) => p1(x)).join(' ')}] | errors saved ${String(m.per.errs - r.per.errs).padStart(4)} [phrasing ${eP.join('/')}; half A/B ${eH.join('/')}] | topics helped ${pos}, hurt ${neg}; top: ${tp.slice(0, 2).map((x) => `${x[0]} ${p1(x[1], 4)}`).join(', ')}; worst: ${tp.slice(-1).map((x) => `${x[0]} ${p1(x[1], 4)}`)}`);
  }
};
console.log('"worth" = final minus the variant without the piece (positive = the piece helps)\n');
const ALL = ['card', 'card+channel', 'watch', 'watch+transcript'];
await show('transcript second opinion', makeScorerWith({}, { noTranscript: true }), ['watch+transcript']);
await show('channel lift', makeScorerWith({}, { noChannel: true }), ['card+channel']);
await show('KB term penalty 0.03 (vs 0)', makeScorerWith({ KB_TERM_PENALTY: 0 }), ALL);
await show('KB terms', makeScorerWith({}, { noKb: true }), ALL);
await show('lexicon', makeScorerWith({}, { noLexicon: true }), ALL);
await show('contextualised KB terms (vs plain)', makeScorerWith({}, { plainTerms: true }), ALL);
await show('tags text', makeScorerWith({}, { drop: ['tags'] }), ['watch', 'watch+transcript']);
await show('description text', makeScorerWith({}, { drop: ['description'] }), ['watch', 'watch+transcript']);
await show('category text', makeScorerWith({}, { drop: ['category'] }), ['watch', 'watch+transcript']);
await show('watch handicap 0.3 (vs 0)', makeScorerWith({ WATCH_HANDICAP: 0 }), ['watch', 'watch+transcript']);
await show('channel profile offset 0.5 (vs 0)', makeScorerWith({ CHANNEL_OFFSET: 0 }), ['card+channel']);
await show('crowd term', makeScorerWith({ tau: 3.5 }, { noCrowd: true }), []);

// The watch handicap exists only to share one threshold: is 3.5 still a good watch threshold without it?
console.log('\nthreshold fit per tier (best tau on all dev labels / F1 there / F1 at 3.5):');
for (const t of Object.keys(ref)) console.log(`   ${t.padEnd(18)} ${ref[t].c.bestTau.toFixed(2)} / ${p1(ref[t].c.bestF1)} / ${p1(f1At(ref[t].tasks, 3.5))}`);

// Score-scale gap between kinds of topic at the fixed threshold (the reason for the KB term penalty)
console.log('\nby topic source at tau 3.5 (phrasings pooled): n phrasings, mean F1, precision, recall, best own tau');
for (const tier of ['card', 'watch']) for (const pen of [0.03, 0]) {
  const s = await makeScorerWith({ KB_TERM_PENALTY: pen })(ctx(tier)); const tasks = tasksOf(memo(s));
  const group = (t) => { const src = s.models.get(t.phrase).source; return src === 'lexicon' ? 'lexicon' : src === 'name' ? 'name only' : 'kb'; };
  const out = [];
  for (const g of ['lexicon', 'kb', 'name only']) { const ts = tasks.filter((t) => group(t) === g); const rows = ts.map((t) => { let tp = 0, fp = 0, fn = 0; t.scores.forEach((x, i) => { const sh = x >= 3.5; if (sh && t.labels[i]) tp++; else if (sh) fp++; else if (t.labels[i]) fn++; }); const p = tp + fp ? tp / (tp + fp) : 1, r = tp + fn ? tp / (tp + fn) : 1; return { p, r, f: p + r ? 2 * p * r / (p + r) : 0 }; });
    let best = { f: -1 }; for (let tau = 2; tau <= 5; tau += 0.02) { const f = ts.map((t) => { let tp = 0, fp = 0, fn = 0; t.scores.forEach((x, i) => { const sh = x >= tau; if (sh && t.labels[i]) tp++; else if (sh) fp++; else if (t.labels[i]) fn++; }); const p = tp + fp ? tp / (tp + fp) : 1, r = tp + fn ? tp / (tp + fn) : 1; return p + r ? 2 * p * r / (p + r) : 0; }).reduce((a, b) => a + b, 0) / ts.length; if (f > best.f) best = { f, tau }; }
    const m = (k) => rows.reduce((a, r) => a + r[k], 0) / rows.length; out.push(`${g}: n ${ts.length} F1 ${p1(m('f'))} P ${p1(m('p'))} R ${p1(m('r'))} best tau ${best.tau.toFixed(2)}`); }
  console.log(`   ${tier} penalty ${pen}: ${out.join(' | ')}`);
}
