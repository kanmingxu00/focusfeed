// Fourth round: the cold→warm transition of the online ceiling.
//  (1) static vs feed ceilings per phrase;  (2) mixed feeds: some topics present in the feed, others absent;
//  (3) a constant "real titles score higher than KB example titles" allowance on the static part.
// Labels are used ONLY to build the simulated feeds.
import { dot } from '../../lib/embed.mjs';
import { buildContext, combine, topStats } from './common.mjs';
import { HEADER, data, evaluate, makeArgs, paired, row } from './evalkit.mjs';
import { VARIANTS } from './variants.mjs';

const memo = (obj, key, make) => (obj[key] ??= make());
const rV = (t) => memo(t, 'rV:10', () => topStats(t.kbn, 10, 0).mu);
const topMean = (xs, K) => { const s = Float32Array.from(xs).sort(); let sum = 0; const n = Math.min(K, s.length); for (let i = 0; i < n; i++) sum += s[s.length - 1 - i]; return sum / n; };
const topicOfPhrase = new Map(data.topics.flatMap((t) => t.phrasings.map((p) => [p, t.key])));
const topicIndex = new Map(data.topics.map((t, i) => [t.key, i]));

for (const tier of ['card', 'watch']) {
  const ctx = await buildContext(makeArgs(tier));
  const feedSims = (a) => memo(a, 'feed', () => ctx.videos.map((v) => Math.max(...ctx.texts(v).map((t) => dot(t.vec, a.vec)))));
  const staticRT = (a) => memo(a, 'st', () => topMean(a.kb1Sims, 10));

  if (tier === 'card') {
    console.log('phrase                       static  feed-top10  feed-without-positives   (name anchor)');
    for (const topic of data.topics) for (const phrase of topic.phrasings) {
      const a = ctx.model(phrase).anchors[0].a, sims = feedSims(a);
      const neg = sims.filter((_, i) => ctx.videos[i].labels?.[topic.key] !== 'yes');
      console.log(`${phrase.padEnd(28)} ${staticRT(a).toFixed(2)}   ${topMean(sims, 10).toFixed(2)}        ${topMean(neg, 10).toFixed(2)}`);
    }
  }

  // which topics are "present" in the feed: a predicate on the topic index
  const sim = (present, delta = 0) => (video, phrase) => {
    const key = topicOfPhrase.get(phrase), model = ctx.model(phrase);
    const r = (a) => memo(a, `mix:${key}:${present}:${delta}`, () => {
      const sims = feedSims(a).filter((_, i) => present(topicIndex.get(key)) || ctx.videos[i].labels?.[key] !== 'yes');
      return topMean([...sims, ...Array.from(a.kb1Sims, (x) => x + delta)], 10);
    });
    let best = -Infinity;
    for (const t of ctx.texts(video)) best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * r(a) - 0.5 * rV(t)));
    return best;
  };
  const stat = (delta) => (video, phrase) => { const model = ctx.model(phrase); let best = -Infinity; for (const t of ctx.texts(video)) best = Math.max(best, combine(model, (a) => dot(t.vec, a.vec) - 0.5 * (staticRT(a) + delta) - 0.5 * rV(t))); return best; };
  const all = () => true, none = () => false, even = (i) => i % 2 === 0, odd = (i) => i % 2 === 1, firstHalf = (i) => i < 6, secondHalf = (i) => i >= 6, third = (i) => i % 3 === 0;
  const V = {
    'baseline (z ref + contrast)': VARIANTS['B2 z ref123 + contrast 0.5 (= baseline)'](ctx),
    'static': stat(0),
    'online, every topic present in the feed': sim(all),
    'online, no topic present (hard negatives only)': sim(none),
    'online MIXED: even topics present, odd absent': sim(even),
    'online MIXED: odd topics present, even absent': sim(odd),
    'online MIXED: topics 1-6 present, 7-12 absent': sim(firstHalf),
    'online MIXED: topics 7-12 present, 1-6 absent': sim(secondHalf),
    'online MIXED: every third topic present': sim(third),
    'online MIXED even, static titles +0.05': sim(even, 0.05),
    'online MIXED odd, static titles +0.05': sim(odd, 0.05),
    'online all present, static titles +0.05': sim(all, 0.05),
    'online MIXED even, static titles +0.10': sim(even, 0.1),
    'online MIXED odd, static titles +0.10': sim(odd, 0.1),
    'online all present, static titles +0.10': sim(all, 0.1),
    'online none present, static titles +0.10': sim(none, 0.1),
  };
  console.log(`\n--- ${tier} ---\n${HEADER}   | vs baseline: Δsplit  win%   tau`);
  let base = null;
  for (const [name, scorer] of Object.entries(V)) {
    const r = evaluate(scorer);
    base ??= r;
    const p = paired(r, base);
    console.log(`${row(name.slice(0, 50), r)}   |  ${(p.diff * 100).toFixed(1).padStart(5)}  ${(p.winShare * 100).toFixed(0).padStart(3)}%  ${r.tau.toFixed(3)}`);
  }
}
