// What the channel lift actually does: decision flips and their direction, persona halves, bootstrap,
// where the gain comes from, and how selectively the channel feed needs to be fetched.
// Labels / sourceKind are used here for MEASUREMENT only (never inside a scorer).
// node eval/experiments/channel/analysis.mjs [--watch]
import { makeBaselineScorer, resolve } from '../../lib/baseline.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';
import { expected, withPhrasings } from '../../lib/personas.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';
import { makeChannelModel } from './best.mjs';
import { pairedBootstrap, pc, tasksOf } from './evalkit.mjs';

const data = loadSplit('dev');
const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
const watch = process.argv.includes('--watch');
const tierBase = watch ? 'watch' : 'card';
const tierChan = watch ? 'watch+channel' : 'card+channel';
const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

const model = await makeChannelModel({ ...data, phrases, tier: tierChan });
const base = await makeBaselineScorer({ ...data, phrases, tier: tierBase });
const A = evaluateScorer(base, data), B = evaluateScorer(model.score, data);
console.log(`##### ${tierBase} → ${tierChan}`);
console.log(`baseline  mAP ${pc(A.mAP)}  macroF1 ${pc(A.macroF1)}  cv ${pc(A.cvMacroF1)}  tau ${A.tau.toFixed(2)}`);
console.log(`lift      mAP ${pc(B.mAP)}  macroF1 ${pc(B.macroF1)}  cv ${pc(B.cvMacroF1)}  tau ${B.tau.toFixed(2)}`);

// ---------- 1. topic-level flips ----------
const pairs = [];
for (const t of data.topics) for (const v of data.videos) {
  const lab = v.labels?.[t.key] ?? 'no';
  if (lab === 'borderline') continue;
  for (const phrase of t.phrasings) { const e = model.explain(v, phrase); pairs.push({ v, topic: t.key, phrase, yes: lab === 'yes', b: base(v, phrase), s: e.score, c: e.channel, via: e.via }); }
}
const flipTable = (name, tauA, tauB) => {
  const k = { fixedMiss: 0, newFalseShow: 0, fixedFalseShow: 0, newMiss: 0 };
  for (const p of pairs) {
    const before = p.b >= tauA, after = p.s >= tauB;
    if (before === after) continue;
    if (after && p.yes) k.fixedMiss++; else if (after) k.newFalseShow++; else if (!p.yes) k.fixedFalseShow++; else k.newMiss++;
  }
  const changed = k.fixedMiss + k.newFalseShow + k.fixedFalseShow + k.newMiss;
  const f1 = (score, tau) => meanOf(tasksOf(score, data).map((t) => prf(t.scores, t.labels, tau).f1));
  console.log(`${name}: ${changed} of ${pairs.length} (video, topic phrasing) decisions change (${pc(changed / pairs.length)}%)` +
    ` | hidden→shown: ${k.fixedMiss} correct, ${k.newFalseShow} wrong | shown→hidden: ${k.fixedFalseShow} correct, ${k.newMiss} wrong | macroF1 ${pc(f1(base, tauA))} → ${pc(f1(model.score, tauB))}`);
  return k;
};
console.log('\n-- topic-membership decisions --');
flipTable(`same threshold (baseline's best, ${A.tau.toFixed(2)})          `, A.tau, A.tau);
flipTable(`each at its own best threshold (${A.tau.toFixed(2)} → ${B.tau.toFixed(2)})`, A.tau, B.tau);
const positives = pairs.filter((p) => p.yes).length;
const lifted = pairs.filter((p) => p.s > p.b + 1e-9);
console.log(`score raised for ${lifted.length} pairs (${pc(lifted.length / pairs.length)}%); of the ${positives} positive pairs ${pairs.filter((p) => p.yes && p.s > p.b + 1e-9).length} are raised, mean lift ${meanOf(pairs.filter((p) => p.yes && p.s > p.b + 1e-9).map((p) => p.s - p.b)).toFixed(2)}; negatives raised: ${pairs.filter((p) => !p.yes && p.s > p.b + 1e-9).length}, mean lift ${meanOf(pairs.filter((p) => !p.yes && p.s > p.b + 1e-9).map((p) => p.s - p.b)).toFixed(2)}`);

// examples (first phrasing only, at the lift's own threshold)
const firstPhrase = new Set(data.topics.map((t) => t.phrasings[0]));
const ex = (title, filter) => {
  const rows = pairs.filter((p) => firstPhrase.has(p.phrase) && filter(p)).sort((x, y) => (y.s - y.b) - (x.s - x.b));
  console.log(`\n${title} (${rows.length}, first phrasing):`);
  for (const p of rows.slice(0, 14)) console.log(`  [${p.topic}] "${p.v.title.slice(0, 70)}" — ${p.v.channel} | title ${p.b.toFixed(2)} channel ${(p.c ?? NaN).toFixed(2)} → ${p.s.toFixed(2)} | via "${(p.via[0] ?? '').slice(0, 50)}"`);
};
ex('RESCUED (on-topic, hidden by title alone, shown with channel)', (p) => p.yes && p.b < A.tau && p.s >= B.tau);
ex('WRONGLY PULLED IN (off-topic, shown only because of the channel)', (p) => !p.yes && p.b < A.tau && p.s >= B.tau);
ex('STILL MISSED although the channel is fetched', (p) => p.yes && p.s < B.tau);
ex('LOST to the higher threshold (on-topic, shown before, hidden now)', (p) => p.yes && p.b >= A.tau && p.s < B.tau);

// ---------- 2. where the gain comes from (measurement only) ----------
console.log('\n-- by how the video was collected (measurement only): macroF1 at own best threshold / mAP --');
for (const kind of ['query', 'creator']) {
  // distractors have no positives, so they are added to both subsets as shared negatives
  const subset = { ...data, videos: data.videos.filter((v) => v.sourceKind === kind || v.sourceKind === 'distractor') };
  const a = evaluateScorer(base, subset), b = evaluateScorer(model.score, subset);
  console.log(`${kind.padEnd(8)} (+distractors, ${subset.videos.length} videos)  mAP ${pc(a.mAP)} → ${pc(b.mAP)}   macroF1 ${pc(a.macroF1)} → ${pc(b.macroF1)}`);
}

// ---------- 3. paired bootstrap over videos ----------
const boot = pairedBootstrap(base, model.score, data, { reps: 300 });
const fmt = (s) => `mean ${(s.mean * 100).toFixed(1)} pts, 90% interval [${(s.p5 * 100).toFixed(1)}, ${(s.p95 * 100).toFixed(1)}], lift wins in ${(s.wins * 100).toFixed(0)}% of resamples`;
console.log(`\n-- paired bootstrap over videos (300 resamples), lift − baseline --\nmAP      ${fmt(boot.mAP)}\nmacroF1  ${fmt(boot.macroF1)}`);

// ---------- 4. personas ----------
const tA = await evaluateTier(async () => base, tierBase, data);
const tB = await evaluateTier(async () => model.score, tierChan, data);
const byHalf = (t) => Object.fromEntries(['A', 'B'].map((h) => { const rows = t.personas.perPersona.filter((r) => r.half === h); return [h, { acc: meanOf(rows.map((r) => r.accuracy)), shown: meanOf(rows.map((r) => r.wronglyShown)), hidden: meanOf(rows.filter((r) => r.shouldShow > 0).map((r) => r.wronglyHidden)) }]; }));
console.log('\n-- personas (cross-validated across halves) --');
for (const [name, t] of [['baseline', tA], ['lift', tB]]) {
  const h = byHalf(t);
  console.log(`${name.padEnd(9)} acc ${pc(t.personas.accuracy)}  wrongly shown ${pc(t.personas.wronglyShown)}  wrongly hidden ${pc(t.personas.wronglyHidden)} | half A: acc ${pc(h.A.acc)} shown ${pc(h.A.shown)} hidden ${pc(h.A.hidden)} | half B: acc ${pc(h.B.acc)} shown ${pc(h.B.shown)} hidden ${pc(h.B.hidden)} | params ${JSON.stringify(t.personas.folds.map((f) => ({ on: f.testedOn, tau: +f.params.tau.toFixed(2), tauBlock: +f.params.tauBlock.toFixed(2), margin: f.params.margin })))}`);
}
const paramsFor = (t, half) => t.personas.folds.find((f) => f.testedOn === half).params;
const decide = (t, video, persona) => resolve({ allow: persona.allowPhrases.map((p) => t.score(video, p)), block: persona.blockPhrases.map((p) => t.score(video, p)) }, paramsFor(t, persona.half));
const k = { total: 0, changed: 0, showGood: 0, showBad: 0, hideGood: 0, hideBad: 0 };
const personaExamples = [];
for (const persona of withPhrasings(data.personas, data.topics)) for (const v of data.videos) {
  const want = expected(v, persona);
  if (want === 'borderline') continue;
  k.total++;
  const before = decide(tA, v, persona), after = decide(tB, v, persona);
  if (before === after) continue;
  k.changed++;
  const kind = after ? (want === 'show' ? 'showGood' : 'showBad') : (want === 'hide' ? 'hideGood' : 'hideBad');
  k[kind]++;
  if (persona.phrasing === 0) personaExamples.push({ kind, persona: persona.name, title: v.title, channel: v.channel });
}
console.log(`persona decisions changed: ${k.changed} of ${k.total} (${pc(k.changed / k.total)}%) | hidden→shown: ${k.showGood} correct, ${k.showBad} wrong | shown→hidden: ${k.hideGood} correct, ${k.hideBad} wrong`);
for (const kind of ['showBad', 'hideBad', 'hideGood']) {
  const rows = personaExamples.filter((e) => e.kind === kind);
  console.log(`  ${kind} examples (${rows.length} at first phrasing):`);
  for (const e of rows.slice(0, 8)) console.log(`    [${e.persona}] "${e.title.slice(0, 70)}" — ${e.channel}`);
}

// ---------- 5. how selectively must the feed be fetched? ----------
// A lift can only turn "hidden" into "shown" for a topic when b < tau, and it needs c ≥ b + (tau − b)/weight.
// So only titles within some distance δ below the threshold are worth a request.
console.log(`\n-- fetch gating at tau = ${B.tau.toFixed(2)}: fetch the channel only when tau − δ ≤ b < tau for the topic --`);
const below = pairs.filter((p) => p.b < B.tau);
const flips = below.filter((p) => p.s >= B.tau);
console.log(`pairs below threshold: ${below.length}; flips caused by the channel: ${flips.length} (${flips.filter((p) => p.yes).length} correct, ${flips.filter((p) => !p.yes).length} wrong)`);
for (const delta of [1, 1.5, 2, 2.5, 3, 4, 99]) {
  const inBand = below.filter((p) => p.b >= B.tau - delta);
  const kept = flips.filter((p) => p.b >= B.tau - delta);
  // per-video: is ANY dev topic (first phrasing) in the band? → share of cards that would trigger a request for a 12-topic user
  const gated = (v, p) => { const b = base(v, p); if (b >= B.tau || b < B.tau - delta) return b; return model.score(v, p); };
  const r = evaluateScorer(gated, data);
  console.log(`δ = ${String(delta).padEnd(4)} pairs needing the feed ${pc(inBand.length / pairs.length)}% | correct flips kept ${kept.filter((p) => p.yes).length}/${flips.filter((p) => p.yes).length}, wrong flips kept ${kept.filter((p) => !p.yes).length}/${flips.filter((p) => !p.yes).length} | mAP ${pc(r.mAP)} macroF1@${B.tau.toFixed(2)} ${pc(meanOf(tasksOf(gated, data).map((t) => prf(t.scores, t.labels, B.tau).f1)))} cv ${pc(r.cvMacroF1)}`);
}
// per persona: share of cards for which at least one of the persona's topics is in the band
for (const delta of [2, 3]) {
  const shares = withPhrasings(data.personas, data.topics, [0]).map((persona) => {
    const topics = [...persona.allowPhrases, ...persona.blockPhrases];
    return data.videos.filter((v) => topics.some((p) => { const b = base(v, p); return b < B.tau && b >= B.tau - delta; })).length / data.videos.length;
  });
  console.log(`δ = ${delta}: share of cards that trigger a channel request, averaged over the 16 personas: ${pc(meanOf(shares))}% (max ${pc(Math.max(...shares))}%)`);
}
