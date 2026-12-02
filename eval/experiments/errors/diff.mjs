// Compares the errors of a variant with the baseline's, each at its own best global threshold.
// (Labels are used for measurement only.)
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

export function errorsOf(r, data) {
  const out = new Map();
  for (const topic of data.topics) topic.phrasings.forEach((phrase) => {
    for (const v of data.videos) {
      const label = v.labels?.[topic.key] ?? 'no';
      if (label === 'borderline') continue;
      const s = r.score(v, phrase);
      const shown = s >= r.scorer.tau;
      if (shown !== (label === 'yes')) out.set(`${phrase}|${v.videoId}`, { kind: shown ? 'FP' : 'FN', topic: topic.key, phrase, video: v, score: s });
    }
  });
  return out;
}

export async function diff(name, make, tier, { list = true, base = makeBaselineScorer } = {}) {
  const data = loadSplit('dev');
  const a = await evaluateTier(base, tier, data), b = await evaluateTier(make, tier, data);
  const ea = errorsOf(a, data), eb = errorsOf(b, data);
  const count = (m, kind) => [...m.values()].filter((x) => x.kind === kind).length;
  console.log(`\n### ${name} @${tier}: baseline FN ${count(ea, 'FN')} FP ${count(ea, 'FP')} (tau ${a.scorer.tau.toFixed(2)})  →  FN ${count(eb, 'FN')} FP ${count(eb, 'FP')} (tau ${b.scorer.tau.toFixed(2)})`);
  const per = new Map();
  const bump = (topic, key) => { const c = per.get(topic) ?? { fixedFN: 0, fixedFP: 0, newFN: 0, newFP: 0 }; c[key]++; per.set(topic, c); };
  for (const [k, e] of ea) if (!eb.has(k)) bump(e.topic, `fixed${e.kind}`);
  for (const [k, e] of eb) if (!ea.has(k)) bump(e.topic, `new${e.kind}`);
  for (const [t, c] of per) console.log(`  ${t.padEnd(18)} fixed FN ${String(c.fixedFN).padStart(2)} FP ${String(c.fixedFP).padStart(2)} | new FN ${String(c.newFN).padStart(2)} FP ${String(c.newFP).padStart(2)}`);
  if (list) for (const [k, e] of eb) if (!ea.has(k)) console.log(`  NEW ${e.kind} ${e.phrase} | s=${e.score.toFixed(2)} | ${e.video.title.slice(0, 70)} — ${e.video.channel.slice(0, 20)} ${JSON.stringify(e.video.labels)}${b.score.explain ? '' : ''}`);
  return { a, b, ea, eb, data };
}
