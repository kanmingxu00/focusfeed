// (1) transcript weight x band, across regimes; (2) the description fallback measured where it acts (videos without tags).
import { fieldsFor } from '../../../lib/data.mjs';
import { data, fx, mean, p1, personaEval, resolveMargin, summarize, tasksOf, phrases } from './kit.mjs';
const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const regimes = [['known', false], ['all unknown', true]];
console.log('transcript rule s = w + beta (t - w) inside |w - tau| < band: F1@tau / acc@tau, tau 3.5 (and mean F1 over tau 3.4, 3.5, 3.6)');
for (const beta of [0.25, 1 / 3, 0.4, 0.5]) for (const band of [0.25, 0.5, 0.75, 1]) {
  const cells = [];
  for (const [, unknown] of regimes) {
    const f = await fx('watch+transcript', { ...FO, ...(unknown ? { unknown } : {}) });
    const at = (tau) => { const memo = new Map(); const m = (v, ph) => { const k = v.videoId + '|' + ph; if (!memo.has(k)) { const x = f.feat(v, ph); const w = Math.max(x.card, x.tagsElseDesc ?? -Infinity); memo.set(k, x.tr !== null && Math.abs(w - tau) < band ? w + beta * (x.tr - w) : w); } return memo.get(k); }; return { f: summarize(tasksOf(m), tau).fixedF1, a: personaEval(m, resolveMargin, { tau }).accuracy }; };
    const r = [3.4, 3.5, 3.6].map(at);
    cells.push(`${p1(r[1].f)} /${p1(r[1].a)} (${p1(mean(r.map((x) => x.f)))})`);
  }
  console.log(`beta ${beta.toFixed(2)} band ${String(band).padEnd(4)} known ${cells[0]} | unknown ${cells[1]}`);
}
// (2)
const noTags = new Set(data.videos.filter((v) => !(fieldsFor(v, 'watch', data.channels).tags ?? []).some((t) => t.trim())).map((v) => v.videoId));
console.log(`\nvideos without tags: ${noTags.size} of ${data.videos.length}`);
const f = await fx('watch', FO);
const tau = 3.5;
for (const [name, pick] of [['card only', (x) => x.card], ['card + description', (x) => Math.max(x.card, x.desc ?? -Infinity)]]) {
  let tp = 0, fp = 0, fn = 0;
  for (const topic of data.topics) for (const ph of topic.phrasings) for (const v of data.videos) {
    if (!noTags.has(v.videoId)) continue;
    const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue;
    const shown = pick(f.feat(v, ph)) >= tau;
    if (shown && lab === 'yes') tp++; else if (shown) fp++; else if (lab === 'yes') fn++;
  }
  console.log(`  ${name.padEnd(20)} on tagless videos, pooled over topic phrasings at tau ${tau}: TP ${tp} FP ${fp} FN ${fn}  precision ${p1(tp / (tp + fp))} recall ${p1(tp / (tp + fn))} F1 ${p1(2 * tp / (2 * tp + fp + fn))}`);
}
