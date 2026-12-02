// Experiment 12 — real titles behind the two rejected mechanisms (baseline threshold, card tier).
//  (a) prototype refinement: new false positives and the earlier "confident match" that caused them
//  (b) online feed statistics when one topic is 40% of the feed: on-topic videos that become hidden
import { evaluateScorer } from '../../lib/metrics.mjs';
import { loadSplit } from '../../lib/run.mjs';
import { adaptive } from './lib.mjs';
import { folds, shuffled } from './protocol.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const ctx = (videos) => ({ videos, phrases, tier: 'card', channels: data.channels });
const base = await adaptive([], {})(ctx(data.videos));
const tau = evaluateScorer(base, { videos: data.videos, topics: data.topics }).tau;

const proto = await adaptive(data.videos, { proto: { k: 5, conf: 3.7, minCount: 2, weight: 0.5, combine: 'max', mode: 'anchors', select: 'recent' } })(ctx(data.videos));
let newFP = 0, fixedFN = 0; const rows = [];
for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
  const label = v.labels?.[topic.key] ?? 'no';
  if (label === 'borderline') continue;
  const before = base(v, phrase) >= tau, after = proto(v, phrase) >= tau;
  if (before || !after) continue;
  if (label === 'yes') fixedFN++; else { newFP++; rows.push(`[${phrase}] "${v.title}" — ${v.channel}: ${base(v, phrase).toFixed(2)} → ${proto(v, phrase).toFixed(2)}, ${proto.explain(v, phrase)}`); }
}
console.log(`(a) prototype refinement, transductive, τ=${tau.toFixed(2)}: false negatives recovered ${fixedFN}, NEW false positives ${newFP}`);
for (const r of rows.filter((_, i) => i % Math.ceil(rows.length / 10) === 0)) console.log(`    ${r.slice(0, 300)}`);

const fold = folds(data.videos, [1])[0];
for (const key of ['system-design', 'cooking']) {
  const topic = data.topics.find((t) => t.key === key);
  const pos = fold.adapt.filter((v) => v.labels?.[key] === 'yes');
  const rest = shuffled(fold.adapt.filter((v) => !(v.labels?.[key])), 6).slice(0, Math.round(pos.length * 1.5));
  const feed = [...pos, ...rest];
  const b = await adaptive(feed, {})(ctx(fold.test));
  const f = await adaptive(feed, { calib: 'feed' })(ctx(fold.test));
  const tb = evaluateScorer(b, { videos: fold.test, topics: data.topics }).tau, tf = evaluateScorer(f, { videos: fold.test, topics: data.topics }).tau;
  const phrase = topic.phrasings[0];
  const hidden = fold.test.filter((v) => v.labels?.[key] === 'yes' && b(v, phrase) >= tb && f(v, phrase) < tf);
  console.log(`(b) feed is 40% "${phrase}" (${pos.length} of ${feed.length} seen): online feed statistics hide ${hidden.length} of ${fold.test.filter((v) => v.labels?.[key] === 'yes').length} on-topic test videos that the baseline shows, e.g.`);
  for (const v of hidden.slice(0, 4)) console.log(`    "${v.title}" — ${v.channel}: baseline ${b(v, phrase).toFixed(2)} (τ ${tb.toFixed(2)}) → online ${f(v, phrase).toFixed(2)} (τ ${tf.toFixed(2)})`);
}
