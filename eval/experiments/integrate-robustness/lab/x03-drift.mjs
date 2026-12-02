// Terms-versus-bare-name scale gap: label-free size, candidate corrections, and what they do on dev (known / mixed / unknown).
import { makeScorerWith, matchedEntries } from './engine.mjs';
import { build, data, tasksOf, summarize, personas, p1, phrases, f1At, meanOf } from './kit.mjs';
import { nullCtx, nullPhrases, quantile, sortNum } from './null.mjs';

const off = { channel: false, transcript: false };
const NP = nullPhrases(300, 7);
const QS = [0.5, 0.9, 0.95, 0.98, 0.99, 0.995, 0.999];
const CORR = [['none', {}], ['drift 0.5', { drift: 0.5 }], ['drift 1', { drift: 1 }], ['drift 1.5', { drift: 1.5 }], ['const 0.2', { termOffset: 0.2 }], ['const 0.4', { termOffset: 0.4 }]];

// dev phrases: which representation each gets
const probe = await build(makeScorerWith({ ...off, drift: 1 }), 'card');
console.log('dev phrase sources and per-topic drift (cosine units ×10):');
for (const t of data.topics) console.log('  ' + t.phrasings.map((p) => { const m = probe.models.get(p); return `${p} [${m.source}, ${m.anchors.length - 1} terms, drift ${(m.drift * 10).toFixed(2)}]`; }).join(' | '));

console.log('\nNULL cohort, card: quantile gap (terms − name only) for the same 300 topics');
const nameOnly = await makeScorerWith({ ...off, kb: false, lexicon: false })(nullCtx('card', NP));
const base = sortNum(data.videos.flatMap((v) => NP.map((p) => nameOnly(v, p))));
for (const [name, cfg] of CORR) {
  const sc = await makeScorerWith({ ...off, ...cfg })(nullCtx('card', NP));
  const s = sortNum(data.videos.flatMap((v) => NP.map((p) => sc(v, p))));
  const drifts = NP.map((p) => sc.models.get(p).drift * 10);
  console.log(`  ${name.padEnd(10)} ${QS.map((q) => `p${(q * 100).toFixed(1)} ${(quantile(s, q) - quantile(base, q)).toFixed(2)}`).join('  ')}   mean drift ${meanOf(drifts).toFixed(2)}`);
}

const parity = (k) => data.topics.filter((_, i) => i % 2 === k).flatMap((t) => t.phrasings);
const REGIMES = [['known', null], ['even topics unknown', (ps, kb) => matchedEntries(parity(0), kb)], ['odd topics unknown', (ps, kb) => matchedEntries(parity(1), kb)], ['all unknown', (ps, kb) => matchedEntries(ps, kb)]];
for (const tier of ['card', 'watch']) {
  console.log(`\n== ${tier} (handicap 0.3)`);
  for (const [rname, remove] of REGIMES) {
    for (const [name, cfg] of CORR) {
      const sc = await build(makeScorerWith({ ...off, handicap: 0.3, ...cfg, remove }), tier);
      const tasks = tasksOf(sc);
      const s = summarize(tasks);
      const hasTerms = (t) => sc.models.get(t.phrase).anchors.length > 1;
      const g1 = tasks.filter(hasTerms), g0 = tasks.filter((t) => !hasTerms(t));
      const s1 = g1.length ? summarize(g1) : null, s0 = g0.length ? summarize(g0) : null;
      const taus = [3.2, 3.4, 3.6, 3.8];
      console.log(`${rname.padEnd(20)} ${name.padEnd(10)} mAP ${p1(s.mAP)} F1* ${p1(s.macroF1)}@${s.tau.toFixed(2)} cvAll ${p1(s.splitF1)} loto ${p1(s.loto)} | terms(${g1.length}) tau* ${s1 ? s1.tau.toFixed(2) : ' n/a'} F1 ${s1 ? p1(s1.macroF1) : ' n/a'}  name-only(${g0.length}) tau* ${s0 ? s0.tau.toFixed(2) : ' n/a'} F1 ${s0 ? p1(s0.macroF1) : ' n/a'} | F1@${taus.join('/')}: ${taus.map((t) => p1(f1At(tasks, t))).join(' ')}`);
    }
  }
}
