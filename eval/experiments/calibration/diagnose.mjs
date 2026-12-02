// Diagnostic (labels used for MEASURING only): where do positives and negatives sit per topic phrase in raw cosine,
// and which label-free statistics of the anchor track the threshold a topic needs?
import { dot } from '../../lib/embed.mjs';
import { anchorScorer, buildContext, quantile, topStats } from './common.mjs';
import { data, makeArgs } from './evalkit.mjs';

const tier = process.argv[2] ?? 'card';
const ctx = await buildContext(makeArgs(tier));
const raw = anchorScorer(ctx, (s) => s);
const f = (x) => x.toFixed(2).padStart(5);
console.log(`tier ${tier}; raw cosine with baseline anchors.  pos = labelled yes, neg = labelled no`);
console.log('phrase                      terms | pos q25  med | neg q95  q99  max | mid  | ref mu   sd | kbx mu   sd  q99 q99.9 | rT10  rT3 | rN10(kb names) | allvid mu   sd');
const rows = [];
for (const topic of data.topics) for (const phrase of topic.phrasings) {
  const model = ctx.model(phrase), a = model.anchors[0].a;
  const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
  const pos = usable.filter((v) => v.labels?.[topic.key] === 'yes').map((v) => raw(v, phrase)).sort((x, y) => x - y);
  const neg = usable.filter((v) => v.labels?.[topic.key] !== 'yes').map((v) => raw(v, phrase)).sort((x, y) => x - y);
  const all = ctx.allTexts().map((t) => dot(t.vec, a.vec));
  const mu = all.reduce((x, y) => x + y, 0) / all.length, sd = Math.sqrt(all.reduce((x, y) => x + (y - mu) ** 2, 0) / all.length);
  const mid = (quantile(pos, 0.25) + quantile(neg, 0.99)) / 2;
  const r = { phrase, mid, refMu: a.ref.mu, refSd: a.ref.sd, kbxMu: a.kbx.mu, kbxSd: a.kbx.sd, q99: quantile(a.kbxSorted, 0.99), q999: quantile(a.kbxSorted, 0.999), rT10: topStats(a.kbxSims, 10, 0).mu, rT3: topStats(a.kbxSims, 3, 0).mu, rN10: topStats(a.kbn, 10, 0).mu, onMu: mu, onSd: sd };
  rows.push(r);
  console.log(`${phrase.padEnd(28)} ${String(model.anchors.length - 1).padStart(4)} | ${f(quantile(pos, 0.25))} ${f(quantile(pos, 0.5))} | ${f(quantile(neg, 0.95))} ${f(quantile(neg, 0.99))} ${f(neg.at(-1))} | ${f(mid)} | ${f(r.refMu)} ${f(r.refSd)} | ${f(r.kbxMu)} ${f(r.kbxSd)} ${f(r.q99)} ${f(r.q999)} | ${f(r.rT10)} ${f(r.rT3)} | ${f(r.rN10)}          | ${f(mu)} ${f(sd)}`);
}
// correlation of the "needed threshold" (mid) with each label-free statistic
const corr = (xs, ys) => { const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length; let sxy = 0, sxx = 0, syy = 0; xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; }); return { r: sxy / Math.sqrt(sxx * syy), slope: sxy / sxx }; };
for (const k of ['refMu', 'refSd', 'kbxMu', 'kbxSd', 'q99', 'q999', 'rT10', 'rT3', 'rN10', 'onMu', 'onSd']) { const c = corr(rows.map((r) => r[k]), rows.map((r) => r.mid)); console.log(`needed threshold vs ${k.padEnd(6)}  r = ${c.r.toFixed(2)}  slope = ${c.slope.toFixed(2)}`); }
