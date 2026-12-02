/**
 * Fixed-threshold comparison: every variant is cut at the REFERENCE variant's best global threshold of the same fold,
 * i.e. the user's strictness slider does not move when the adaptive layer is switched on.
 */
import { loadSplit } from '../../lib/run.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';
import { folds, mean, sd } from './protocol.mjs';

export async function fixedThreshold(variants, { tiers = ['card', 'watch'], seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], scenario = (a) => a, title = '', perTopic = false } = {}) {
  const data = loadSplit('dev');
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const out = [];
  for (const tier of tiers) {
    const acc = variants.map(() => ({ f1: [], p: [], r: [], cv: [], ap: [], byTopic: new Map() }));
    for (const fold of folds(data.videos, seeds)) {
      const feed = scenario(fold.adapt, { topics: data.topics, seed: fold.seed });
      let tau = null;
      for (let i = 0; i < variants.length; i++) {
        const score = await variants[i].build(feed)({ videos: fold.test, phrases, tier, channels: data.channels });
        const e = evaluateScorer(score, { videos: fold.test, topics: data.topics });
        if (i === 0) tau = e.tau;
        const rows = [];
        for (const topic of data.topics) {
          const usable = fold.test.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
          const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
          if (!labels.some(Boolean)) continue;
          for (const phrase of topic.phrasings) rows.push({ topic: topic.key, ...prf(usable.map((v) => score(v, phrase)), labels, tau) });
        }
        acc[i].f1.push(mean(rows.map((r) => r.f1))); acc[i].p.push(mean(rows.map((r) => r.precision))); acc[i].r.push(mean(rows.map((r) => r.recall)));
        acc[i].cv.push(e.cvMacroF1); acc[i].ap.push(e.mAP);
        for (const r of rows) { if (!acc[i].byTopic.has(r.topic)) acc[i].byTopic.set(r.topic, []); acc[i].byTopic.get(r.topic).push(r.f1); }
      }
    }
    const f = (x, w = 6) => (x * 100).toFixed(1).padStart(w);
    const sg = (x) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`.padStart(5);
    console.log(`\n=== ${title} (${tier}) — 20 split-half folds ===`);
    console.log(`${'variant'.padEnd(34)}   mAP   Δ    | cvMacroF1  Δ ± se     win | F1@fixed τ  Δ ± se     win  precision recall${perTopic ? ' | ' + [...acc[0].byTopic.keys()].map((k) => k.slice(0, 8).padStart(8)).join(' ') : ''}`);
    variants.forEach((variant, i) => {
      const d = (k) => acc[i][k].map((x, j) => x - acc[0][k][j]);
      const dc = d('cv'), df = d('f1');
      const row = { tier, name: variant.name, mAP: mean(acc[i].ap), dMap: mean(d('ap')), cv: mean(acc[i].cv), dCv: mean(dc), seCv: sd(dc) / Math.sqrt(dc.length), winCv: dc.filter((x) => x > 0).length / dc.length, fixed: mean(acc[i].f1), dFixed: mean(df), seFixed: sd(df) / Math.sqrt(df.length), winFixed: df.filter((x) => x > 0).length / df.length, precision: mean(acc[i].p), recall: mean(acc[i].r) };
      out.push(row);
      console.log(`${variant.name.padEnd(34)} ${f(row.mAP)} ${sg(row.dMap)} | ${f(row.cv, 8)} ${sg(row.dCv)} ± ${(row.seCv * 100).toFixed(1)} ${(row.winCv * 100).toFixed(0).padStart(4)}% | ${f(row.fixed, 9)} ${sg(row.dFixed)} ± ${(row.seFixed * 100).toFixed(1)} ${(row.winFixed * 100).toFixed(0).padStart(4)}%  ${f(row.precision, 8)} ${f(row.recall)}${perTopic ? ' | ' + [...acc[i].byTopic.values()].map((v) => f(mean(v), 8)).join(' ') : ''}`);
    });
  }
  return out;
}
