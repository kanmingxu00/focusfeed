/**
 * Step 4: unknown topics and knowledge-base coverage, with the verifier's implementation (identical to final.mjs
 * to 1e-7 on every pair, see v1) because final.mjs only has one removal protocol.
 *
 *  integrator  the entry each phrasing resolves to (one lexicon entry, one knowledge-base entry per phrasing)
 *  strict      EVERY lexicon entry with a name equal to or at cosine ≥ 0.85 of any phrasing, and EVERY knowledge-base
 *              entry with a label (name or alias) equal (norm or fold) to any phrasing
 *  siblings θ  strict + every knowledge-base entry with a label at cosine ≥ θ of any phrasing, and every lexicon entry
 *              with a name at cosine ≥ θ (the near-duplicates that would otherwise still "name" the evaluated videos)
 *  crowd-only  the same removals applied to the crowd vectors only (topics keep their terms): isolates the calibration
 */
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { averagePrecision } from '../../../lib/metrics.mjs';
import { PARAMS, makeScorerWith, resolve } from '../final.mjs';
import { LEXICON, allPhrases, bestTauOf, cvAll, f, f1At, fold, mean, norm, personasAt, sg, specScorer, tasksOf } from './vlib.mjs';

const data = loadSplit('dev');
const kb = loadKB();
const phrases = allPhrases(data.topics);
const TIERS4 = ['card', 'card+channel', 'watch', 'watch+transcript'];
const TAU = 3.5;

await embedAll([...phrases, ...LEXICON.flatMap((e) => e.names), ...kb.flatMap((e) => [e.name, ...(e.aliases ?? [])])]);
const P = phrases.map((p) => ({ p, v: E(p), n: norm(p), fo: fold(p) }));
const maxCos = (label) => { const v = E(label); let m = -1; for (const x of P) { const c = dot(v, x.v); if (c > m) m = c; } return m; };
const kbExact = (e) => [e.name, ...(e.aliases ?? [])].some((l) => P.some((x) => norm(l) === x.n || fold(l) === x.fo));
const kbNear = new Map(kb.map((e) => [e, Math.max(...[e.name, ...(e.aliases ?? [])].map(maxCos))]));
const lexNear = new Map(LEXICON.map((e) => [e, Math.max(...e.names.map(maxCos))]));
const lexExact = (e) => e.names.some((n) => P.some((x) => n.toLowerCase() === x.p.toLowerCase()));

async function measure(make, tau = TAU) {
  const cells = [];
  for (const tier of TIERS4) {
    const score = await make({ videos: data.videos, phrases, tier, channels: data.channels, kb });
    const t = tasksOf(score, data); const p = personasAt(score, data, resolve, tau); const b = bestTauOf(t, 2, 6, 0.05);
    cells.push({ tier, tasks: t, mAP: mean(t.map((x) => averagePrecision(x.scores, x.labels))), f1: f1At(t, tau), best: b, cv: cvAll(t), acc: p.accuracy, shown: p.wronglyShown, hidden: p.wronglyHidden });
  }
  return cells;
}
const show = (name, cells, base) => {
  console.log(name);
  for (const [i, c] of cells.entries()) console.log(`   ${c.tier.padEnd(17)} mAP ${f(c.mAP)}  F1@3.5 ${f(c.f1)}${base ? ` (${sg(c.f1 - base[i].f1)})` : ''}  own best tau ${c.best.tau.toFixed(2)} → ${f(c.best.f1)}  cvAll ${f(c.cv)}  persona ${f(c.acc)} / shown ${f(c.shown)} / hidden ${f(c.hidden)}`);
  console.log(`   mean of four tiers: F1@3.5 ${f(mean(cells.map((c) => c.f1)))}${base ? ` (${sg(mean(cells.map((c) => c.f1)) - mean(base.map((c) => c.f1)))})` : ''}  cvAll ${f(mean(cells.map((c) => c.cv)))}  persona ${f(mean(cells.map((c) => c.acc)))}`);
};

const known = await measure(specScorer());
show('KNOWN (verifier implementation, must equal final.mjs)', known);

show('\nUNKNOWN, integrator protocol (final.mjs switch)', await measure(makeScorerWith({ unknown: true })), known);

const regimes = [
  ['strict', (e) => !kbExact(e), (e) => !(lexExact(e) || lexNear.get(e) >= 0.85)],
  ['siblings 0.8', (e) => !(kbExact(e) || kbNear.get(e) >= 0.8), (e) => !(lexExact(e) || lexNear.get(e) >= 0.8)],
  ['siblings 0.7', (e) => !(kbExact(e) || kbNear.get(e) >= 0.7), (e) => !(lexExact(e) || lexNear.get(e) >= 0.7)],
  ['siblings 0.6', (e) => !(kbExact(e) || kbNear.get(e) >= 0.6), (e) => !(lexExact(e) || lexNear.get(e) >= 0.6)],
  ['siblings 0.5', (e) => !(kbExact(e) || kbNear.get(e) >= 0.5), (e) => !(lexExact(e) || lexNear.get(e) >= 0.5)],
];
const results = {};
for (const [name, kbKeep, lexKeep] of regimes) {
  const removedKb = kb.filter((e) => !kbKeep(e)), removedLex = LEXICON.filter((e) => !lexKeep(e));
  const make = specScorer({ kbFilter: kbKeep, lexicon: lexKeep });
  const probe = await make({ videos: data.videos.slice(0, 1), phrases, tier: 'card', channels: data.channels, kb });
  const termed = phrases.filter((p) => probe.topics.get(p).source !== 'none');
  results[name] = await measure(make);
  show(`\nUNKNOWN, ${name}: removed ${removedKb.length} knowledge-base entries, ${removedLex.length} lexicon entries; phrasings that still get terms: ${termed.length}${termed.length ? ` (${termed.map((p) => `${p} ← ${probe.topics.get(p).source}`).join('; ')})` : ''}`, results[name], known);
  if (name === 'strict') console.log(`   removed knowledge-base entries: ${removedKb.map((e) => e.name).join(', ')}`);
}
// which sibling entries survive the integrator's protocol?
{
  const their = new Set();
  const index = new Map(); for (const e of kb) for (const l of [e.name, ...(e.aliases ?? [])]) if (!index.has(norm(l))) index.set(norm(l), e);
  const findex = new Map(); for (const e of kb) for (const l of [e.name, ...(e.aliases ?? [])]) if (!findex.has(fold(l))) findex.set(fold(l), e);
  for (const x of P) { const e = index.get(x.n) ?? findex.get(x.fo); if (e) their.add(e); }
  const left = kb.filter((e) => !their.has(e) && kbNear.get(e) >= 0.7).sort((a, b) => kbNear.get(b) - kbNear.get(a));
  console.log(`\nintegrator protocol removes ${their.size} knowledge-base entries (${[...their].map((e) => e.name).join(', ')}).`);
  console.log(`entries it leaves in place although a label is at cosine ≥ 0.7 of an evaluated phrasing: ${left.length}, e.g. ${left.slice(0, 25).map((e) => `${e.name} (${kbNear.get(e).toFixed(2)})`).join(', ')}`);
}

console.log('\n=== crowd-only removals: topics keep their terms, only the crowd vectors lose entries (calibration dependence) ===');
for (const theta of [0.7, 0.5]) show(`crowd without entries at cosine ≥ ${theta} of an evaluated phrasing (${kb.filter((e) => kbExact(e) || kbNear.get(e) >= theta).length} removed)`, await measure(specScorer({ crowdFilter: (e) => !(kbExact(e) || kbNear.get(e) >= theta) })), known);

console.log('\n=== random thinning of the crowd (topics keep their terms) ===');
const rng = (seed) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
for (const keep of [0.75, 0.5, 0.25]) for (const seed of [1, 2, 3]) {
  const r = rng(seed * 1000 + keep * 100); const kept = new Set(kb.filter(() => r() < keep));
  const cells = await measure(specScorer({ crowdFilter: (e) => kept.has(e) }));
  console.log(`crowd keeps ${Math.round(keep * 100)}% (seed ${seed}): F1@3.5 per tier ${cells.map((c) => f(c.f1)).join(' ')}  mean ${f(mean(cells.map((c) => c.f1)))} (${sg(mean(cells.map((c) => c.f1)) - mean(known.map((c) => c.f1)))})  own best tau ${cells.map((c) => c.best.tau.toFixed(2)).join(' ')}  persona ${f(mean(cells.map((c) => c.acc)))}  shown ${f(mean(cells.map((c) => c.shown)))}`);
}
void PARAMS;
