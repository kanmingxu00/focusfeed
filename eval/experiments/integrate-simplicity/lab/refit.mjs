// Best fixed tau for scale-changing variants of final.mjs (mean F1@tau over four tiers; bands centred on that tau).
import { prf } from '../../../lib/metrics.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { makeScorerWith } from '../final.mjs';
const data = loadSplit('dev'), kb = loadKB();
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
async function f1(options, tau) {
  const out = [];
  for (const tier of TIERS) {
    const score = await makeScorerWith({ ...options, tau })({ videos: data.videos, phrases, tier, channels: data.channels, kb });
    const fs = [];
    for (const topic of data.topics) { const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline'); const labels = usable.map((v) => v.labels?.[topic.key] === 'yes'); for (const ph of topic.phrasings) fs.push(prf(usable.map((v) => score(v, ph)), labels, tau).f1); }
    out.push(mean(fs));
  }
  return out;
}
const V = JSON.parse(process.argv[2]);
for (const [name, options, lo, hi, step] of V) {
  let line = name.padEnd(28);
  let best = null;
  for (let tau = lo; tau <= hi + 1e-9; tau += step) { const f = await f1(options, tau); const m = mean(f); line += ` ${tau.toFixed(1)}:${(m * 100).toFixed(1)}`; if (!best || m > best.m) best = { tau, m, f }; }
  console.log(line, `| best ${best.tau.toFixed(1)} → ${best.f.map((x) => (x * 100).toFixed(1)).join(' ')}`);
}
