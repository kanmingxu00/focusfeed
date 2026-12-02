/**
 * Verifier: constants the report did not perturb, joint perturbations, unknown topics (own removal protocol), mixed lists.
 *   node eval/experiments/integrate-robustness/verify/v3-stress.mjs
 */
import { LEXICON } from '../../../../src/engine/lexicon.ts';
import { KB, PARAMS, PHRASES, TIERS4, bestTau, build, data, f1At, fmt, p1, personas, rng, sliceOf, summary, tasksOf } from './vkit.mjs';

const S0 = {};
for (const tier of TIERS4) S0[tier] = summary(await build({}, tier));
const row = async (name, cfg, over = {}, params = PARAMS) => {
  const cells = [];
  const out = [];
  for (const tier of TIERS4) { const s = summary(await build(cfg, tier, over), over.videos, params); out.push(s); cells.push(`${p1(s.f1)} ${p1(s.acc)} ${p1(s.worstAcc)} (${((s.f1 - S0[tier].f1) * 100).toFixed(1).padStart(5)})`); }
  console.log(`${name.padEnd(40)} ${cells.join(' | ')}`);
  return out;
};

console.log('=== A. single perturbations the report did not make (F1@2.75, persona acc, weakest slice, ΔF1; card | card+channel | watch | watch+transcript) ===');
await row('final pipeline', {});
await row('UNIT 0.1 → 0.07', { UNIT: 0.07 });
await row('UNIT 0.1 → 0.13', { UNIT: 0.13 });
await row('CEILING_REF 0.30 → 0.21', { CEILING_REF: 0.21 });
await row('CEILING_REF 0.30 → 0.39', { CEILING_REF: 0.39 });
await row('CROWD_FLOOR_Q 0.25 → 0 (floor = min)', { CROWD_FLOOR_Q: 0 });
await row('CROWD_FLOOR_Q 0.25 → 0.5', { CROWD_FLOOR_Q: 0.5 });
await row('CROWD_FLOOR_Q 0.25 → 1 (crowd off)', { CROWD_FLOOR_Q: 1 });
await row('TR_NEUTRAL 2.4 → 1.68 (−30 % of value)', { TR_NEUTRAL: 1.68 });
await row('TR_NEUTRAL 2.4 → 3.12 (+30 % of value)', { TR_NEUTRAL: 3.12 });
await row('TR_NEUTRAL 2.4 → 2.75 (= tau)', { TR_NEUTRAL: 2.75 });
await row('TR_NEUTRAL 2.4 → 1.95 (tau − 0.8)', { TR_NEUTRAL: 1.95 });
await row('TR_BETA 0.5 → 1.0', { TR_BETA: 1 });
await row('KB_MAX_TERMS 16 → 11', { KB_MAX_TERMS: 11 });
await row('KB_MAX_TERMS 16 → 6', { KB_MAX_TERMS: 6 });
await row('LEXICON_MIN_SIM 0.85 → 0.6', { LEXICON_MIN_SIM: 0.6 });
await row('margin 0 → 0.5', {}, {}, { ...PARAMS, margin: 0.5 });
await row('margin 0 → 1.0', {}, {}, { ...PARAMS, margin: 1 });
{
  const s = S0.card;
  console.log('F1 at a fixed threshold as the threshold moves (bands NOT re-centred = the user did not move the slider, the scale is simply off):');
  for (const tier of TIERS4) console.log(`  ${tier.padEnd(17)} ${[1.95, 2.25, 2.45, 2.6, 2.75, 2.9, 3.05, 3.25, 3.55].map((t) => `${t.toFixed(2)}: ${p1(f1At(S0[tier].tasks, t))}`).join('  ')}   best ${p1(bestTau(S0[tier].tasks).f1)} @ ${bestTau(S0[tier].tasks).tau.toFixed(2)}`);
}

console.log('\n=== B. joint perturbations: every constant independently ×0.7, ×1 or ×1.3 (30 draws) ===');
{
  const r = rng(4242);
  const pick = () => [0.7, 1, 1.3][Math.floor(r() * 3)];
  const draws = [];
  for (let k = 0; k < 30; k++) {
    const cfg = {};
    for (const key of ['W', 'HINT', 'TERM_LOG', 'HANDICAP', 'CH_BAND', 'CH_WEIGHT', 'CH_BIAS', 'TR_BAND', 'TR_BETA', 'CROWD_FLOOR_Q']) cfg[key] = PARAMS[key] * pick();
    for (const key of ['CEILING_K', 'CROWD_K', 'CH_TOP_K', 'CH_UPLOADS', 'DESCRIPTION_CHARS']) cfg[key] = Math.round(PARAMS[key] * pick());
    cfg.TR_NEUTRAL = PARAMS.tau - (PARAMS.tau - PARAMS.TR_NEUTRAL) * pick();
    cfg.TR_CHARS = [1200, 1800, 2400][Math.floor(r() * 3)];
    const ss = [];
    for (const tier of TIERS4) ss.push(summary(await build(cfg, tier)));
    draws.push(ss);
  }
  const q = (xs, p) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
  TIERS4.forEach((tier, i) => {
    const f = draws.map((d) => d[i].f1), a = draws.map((d) => d[i].acc), w = draws.map((d) => d[i].worstAcc), wp = draws.map((d) => d[i].worstPh);
    console.log(`${tier.padEnd(17)} F1@2.75 min ${p1(Math.min(...f))} p10 ${p1(q(f, 0.1))} median ${p1(q(f, 0.5))} max ${p1(Math.max(...f))} (final ${p1(S0[tier].f1)}) | weakest phrasing F1 min ${p1(Math.min(...wp))} median ${p1(q(wp, 0.5))} | acc min ${p1(Math.min(...a))} median ${p1(q(a, 0.5))} (final ${p1(S0[tier].acc)}) | weakest slice min ${p1(Math.min(...w))}`);
  });
}

console.log('\n=== C. unknown topics, own removal protocol ===');
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => clean(s).toLowerCase().replace(/’/g, "'").replace(/&/g, 'and');
const fold = (s) => norm(s).split(' ').map((w) => (w.length > 3 && /s$/.test(w) && !/ss$/.test(w) ? w.slice(0, -1) : w)).join(' ');
/** KB entries any of the phrases reaches by exact or plural-fold name/alias (all of them, not only the first). */
function reached(phrases) {
  const out = new Set();
  KB.forEach((e, i) => { const labels = [e.name, ...(e.aliases ?? [])]; if (phrases.some((p) => labels.some((l) => norm(l) === norm(p) || fold(l) === fold(p)))) out.add(i); });
  return out;
}
{
  const gone = reached(PHRASES);
  console.log(`knowledge-base entries reached by the 36 phrasings: ${gone.size} (${[...gone].map((i) => KB[i].name).join(', ')})`);
  const lexHit = PHRASES.filter((p) => LEXICON.some((e) => e.names.some((n) => n.toLowerCase() === clean(p).toLowerCase())));
  console.log(`phrasings with an exact lexicon name: ${lexHit.length}`);
  const kbU = KB.filter((_, i) => !gone.has(i));
  console.log('all topics unknown (lexicon off, reached KB entries removed from lookup AND from the crowd cohort):');
  const u = await row('  unknown', { useLexicon: false }, { kb: kbU });
  TIERS4.forEach((tier, i) => console.log(`    ${tier.padEnd(17)} ${fmt(u[i])}  best F1 ${p1(bestTau(u[i].tasks).f1)} @ ${bestTau(u[i].tasks).tau.toFixed(2)}`));
  const n = await row('  name-only, KB intact (crowd keeps siblings)', { useLexicon: false, useKb: false });
  TIERS4.forEach((tier, i) => console.log(`    ${tier.padEnd(17)} ${fmt(n[i])}  best F1 ${p1(bestTau(n[i].tasks).f1)} @ ${bestTau(n[i].tasks).tau.toFixed(2)}`));
}

console.log('\n=== D. mixed lists: half of the topics unknown, half known, ONE threshold ===');
for (const [name, pickTopic] of [['even-index topics unknown', (i) => i % 2 === 0], ['odd-index topics unknown', (i) => i % 2 === 1]]) {
  const unknownTopics = data.topics.filter((_, i) => pickTopic(i));
  const uPhr = new Set(unknownTopics.flatMap((t) => t.phrasings));
  const gone = reached([...uPhr]);
  const kbU = KB.filter((_, i) => !gone.has(i));
  console.log(`${name}: ${unknownTopics.map((t) => t.key).join(', ')} (${gone.size} KB entries removed)`);
  for (const tier of TIERS4) {
    const sU = await build({ useLexicon: false }, tier, { kb: kbU }), sK = await build({}, tier, { kb: kbU });
    const score = (v, p) => (uPhr.has(p) ? sU(v, p) : sK(v, p));
    const s = summary(score);
    const tU = s.tasks.filter((t) => uPhr.has(t.phrase)), tK = s.tasks.filter((t) => !uPhr.has(t.phrase));
    // false-match rate on the clear negatives of each group
    const fpr = (ts) => { let fp = 0, n = 0; for (const t of ts) t.scores.forEach((x, i) => { if (!t.labels[i]) { n++; if (x >= PARAMS.tau) fp++; } }); return (100 * fp / n).toFixed(2); };
    console.log(`  ${tier.padEnd(17)} F1@2.75 all ${p1(s.f1)} (all-known ${p1(S0[tier].f1)}) | unknown topics ${p1(f1At(tU, PARAMS.tau))} best ${p1(bestTau(tU).f1)}@${bestTau(tU).tau.toFixed(2)} FPR ${fpr(tU)}% | known topics ${p1(f1At(tK, PARAMS.tau))} best ${p1(bestTau(tK).f1)}@${bestTau(tK).tau.toFixed(2)} FPR ${fpr(tK)}% | personas acc ${p1(s.acc)} shown ${p1(s.shown)} hidden ${p1(s.hidden)} worst slice ${p1(s.worstAcc)}`);
  }
}

console.log('\n=== E. persona detail at fixed constants (accuracy per persona, mean over the 3 phrasing indexes) ===');
{
  const names = data.personas.map((p) => p.name);
  console.log(`${'persona'.padEnd(24)} ${TIERS4.map((t) => t.padStart(17)).join(' ')}`);
  for (const name of names) console.log(`${name.padEnd(24)} ${TIERS4.map((t) => { const x = sliceOf(S0[t].pr.perPersona, (r) => r.persona === name); return `${p1(x.acc)}/${p1(x.shown)}/${p1(x.hidden)}`.padStart(17); }).join(' ')}`);
}
