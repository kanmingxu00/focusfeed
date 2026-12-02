// Hand-reading: every decision the rule changes at tau = 3.0 (and extra ones at 3.5), with the three comments that carried it.
import { data, prepare, rule, evidence, DEFAULTS } from './kit.mjs';
const ctx = await prepare();
const mine = rule(ctx);
const seen = new Set();
for (const tau of [3.0, 3.5]) {
  console.log(`\n===== tau ${tau} =====`);
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const w = ctx.W(v, phrase), s = mine(v, phrase);
    if (!(w < tau && s >= tau)) continue;
    const key = v.videoId + phrase; if (seen.has(key)) continue; seen.add(key);
    const label = v.labels?.[topic.key] ?? 'no';
    const cs = ctx.commentsOf.get(v.videoId).slice(0, 12).map((t, i) => ({ t, s: ctx.CS(v, phrase)[i] })).sort((a, b) => b.s - a.s).slice(0, 3);
    console.log(`${label === 'yes' ? 'FIX  ' : label === 'no' ? 'BREAK' : 'bord.'} [${phrase}] W ${w.toFixed(2)} C ${evidence(ctx, v, phrase, DEFAULTS).toFixed(2)} :: ${v.title.slice(0, 70)} — ${v.channel} (labels: ${Object.entries(v.labels ?? {}).map(([k, x]) => k + (x === 'yes' ? '' : '?')).join(',') || 'none'})`);
    for (const c of cs) console.log(`        ${c.s.toFixed(2)}  ${c.t.slice(0, 90)}`);
  }
}
// How many comments do videos have, and how does C depend on count? (unlabelled statistic, for the report only)
const counts = data.videos.map((v) => ctx.commentsOf.get(v.videoId).length);
console.log('\ncomment counts: 0:', counts.filter((c) => c === 0).length, ' <3:', counts.filter((c) => c < 3).length, ' <12:', counts.filter((c) => c < 12).length, ' =20:', counts.filter((c) => c === 20).length);
