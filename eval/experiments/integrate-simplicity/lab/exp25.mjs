// Numbers quoted in PIPELINE.md section 11 and 13, recomputed on the FINAL configuration (lab core == final.mjs, see check.mjs).
import { withPhrasings } from '../../../lib/personas.mjs';
import { prf } from '../../../lib/metrics.mjs';
import { data, fx, mean, p1, personaEval, phrases, scorerFor, summarize, tasksOf } from './kit.mjs';
const FO = { maxTerms: 6, kbCtx: false, hashtags: false, maxTags: 999, trChars: 600, trMinDistinct: 0 };
const CO = { watchTexts: ['tagsElseDesc'], handicap: 0, chBelow: 1, chAbove: 0, trTied: true, trBeta: 1 / 3, trBand: 0.5 };
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const personas = withPhrasings(data.personas, data.topics);
const f1 = async (tier, fo, co, tau = 3.5) => summarize(tasksOf(await scorerFor(tier, { ...FO, ...fo }, { ...CO, ...co, tau })), tau);
const meanF1 = async (fo, co, tau = 3.5) => { const s = []; for (const t of TIERS) s.push(await f1(t, fo, co, tau)); return { f: mean(s.map((x) => x.fixedF1)), cv: mean(s.map((x) => x.cvAll)) }; };
const base = await meanF1({}, {});
console.log(`final: mean F1 ${p1(base.f)} cvAll ${p1(base.cv)}`);
const rate = (sc, test) => mean(personas.map((p) => mean(data.videos.map((v) => ([...p.allowPhrases, ...p.blockPhrases].some((ph) => test(sc(v, ph))) ? 1 : 0)))));

console.log('\nchannel band (card+channel F1 at 3.5, share of decisions in band)');
const card = await scorerFor('card', FO, { ...CO, tau: 3.5 });
for (const b of [0.5, 1, 1.5, 2.5]) console.log(`  band ${b}: ${p1((await f1('card+channel', {}, { chBelow: b })).fixedF1)}  ${p1(rate(card, (s) => s >= 3.5 - b && s < 3.5))}%`);
console.log('channel weight / offset / top-k (card+channel F1 at 3.5)');
for (const [n, co] of [['weight .3', { chWeight: 0.3 }], ['weight .5', {}], ['weight .7', { chWeight: 0.7 }], ['offset .4', { chOffset: 0.4 }], ['offset .8', { chOffset: 0.8 }], ['top 1', { chTopK: 1 }], ['top 5', { chTopK: 5 }]]) console.log(`  ${n}: ${p1((await f1('card+channel', {}, co)).fixedF1)}`);

console.log('\ntranscript band (share of decisions in band)');
const watch = await scorerFor('watch', FO, { ...CO, tau: 3.5 });
for (const b of [0.25, 0.5, 0.75, 1]) console.log(`  band ${b}: F1 ${p1((await f1('watch+transcript', {}, { trBand: b })).fixedF1)}  ${p1(rate(watch, (s) => Math.abs(s - 3.5) < b))}%`);

console.log('\nwatch handicap: watch F1 at tau 3.4 / 3.5 / 3.6');
for (const h of [0, 0.1, 0.15, 0.25]) { const r = []; for (const tau of [3.4, 3.5, 3.6]) r.push((await f1('watch', {}, { handicap: h }, tau)).fixedF1); console.log(`  handicap ${h}: ${r.map((x) => p1(x)).join(' ')}`); }

console.log('\nblacklist margin: accuracy of personas with both lists (mean of 4 tiers) and of all personas');
const both = data.personas.filter((x) => x.allow.length && x.block.length);
for (const m of [0, 0.1, 0.25, 0.5, 1]) {
  const rule = ({ allow, block }, { tau }) => { const a = allow.length ? Math.max(...allow) : null, b = block.length ? Math.max(...block) : -Infinity; return a === null ? b < tau : a >= tau && a - b > m; };
  const A = [], B = [];
  for (const t of TIERS) { const sc = await scorerFor(t, FO, { ...CO, tau: 3.5 }); A.push(personaEval(sc, rule, { tau: 3.5 }).accuracy); B.push(personaEval(sc, rule, { tau: 3.5 }, { personas: both }).accuracy); }
  console.log(`  margin ${m}: both lists ${p1(mean(B))}  all ${p1(mean(A))}`);
}

console.log('\nnumber of knowledge-base terms: mean F1 over 4 tiers at tau 3.4 / 3.5 / 3.6');
for (const n of [3, 4, 6, 8, 12]) { const r = []; for (const tau of [3.4, 3.5, 3.6]) r.push((await meanF1({ maxTerms: n }, {}, tau)).f); console.log(`  ${n} terms: ${r.map((x) => p1(x)).join(' ')}`); }

console.log('\nK and cohort (mean F1 over 4 tiers at the best tau of a small grid)');
for (const [n, fo, grid] of [['ceiling K 1', { Kc: 1 }, [3.0, 3.1, 3.2, 3.3]], ['ceiling K 5', { Kc: 5 }, [3.5, 3.6, 3.7, 3.8]], ['crowd K 5', { Kv: 5 }, [3.1, 3.2, 3.3, 3.4]], ['crowd K 20', { Kv: 20 }, [3.6, 3.7, 3.8, 3.9]], ['crowd 510 names K 10', { cohortEvery: 3 }, [3.8, 3.9, 4.0, 4.1, 4.2]], ['crowd 510 names K 3', { cohortEvery: 3, Kv: 3 }, [3.4, 3.5, 3.6, 3.7, 3.8]]]) {
  let best = null; for (const tau of grid) { const r = await meanF1(fo, {}, tau); if (!best || r.f > best.f) best = { ...r, tau }; }
  console.log(`  ${n}: F1 ${p1(best.f)} (${p1(best.f - base.f)})  cvAll ${p1(best.cv)} (${p1(best.cv - base.cv)}) at tau ${best.tau}`);
}
console.log('\nhashtags in the tag list / transcript 2x600 centroid with 50-word filter');
{ const r = await meanF1({ hashtags: true }, {}); console.log(`  hashtags: ${p1(r.f - base.f)} F1 ${p1(r.cv - base.cv)} cv`); }
{ const a = await f1('watch+transcript', {}, {}), b = await f1('watch+transcript', { trChars: 1200, trMinDistinct: 50 }, {}); console.log(`  transcript 1200/2 chunks/filter: ${p1(b.fixedF1 - a.fixedF1)} F1 ${p1(b.cvAll - a.cvAll)} cv on its tier`); }

console.log('\nknowledge-base terms, card F1 at 3.5 per phrasing it touches (without → with)');
const withKb = tasksOf(await scorerFor('card', FO, { ...CO, tau: 3.5 })), without = tasksOf(await scorerFor('card', { ...FO, kbTerms: false }, { ...CO, tau: 3.5 }));
const models = (await fx('card', FO)).models;
const rows = [];
withKb.forEach((t, i) => { if (!models.get(t.phrase).anchors.some((a) => a.source?.startsWith('kb:'))) return; const a = prf(without[i].scores, without[i].labels, 3.5).f1, b = prf(t.scores, t.labels, 3.5).f1; rows.push(b - a); console.log(`  ${t.phrase.padEnd(24)} ${p1(a)} → ${p1(b)}`); });
console.log(`  mean change over ${rows.length} phrasings: ${p1(mean(rows))}`);
