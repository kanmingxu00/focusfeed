/**
 * Measurement for final.mjs (labels are used here, and only here, to measure).
 *
 * Prints, for one split and with the FIXED constants of final.mjs:
 *   1. the main table (harness report) plus macro F1 at the fixed threshold and an all-splits cvMacroF1
 *   2. the harness's own cross-validated persona numbers, for reference
 *   3. the same per phrasing index and per persona half
 *   4. how often each close-call request would be made at the default threshold
 *   5. the unknown-topic check
 *   6. the ablation table and the resolution-rule comparison
 *
 * final.mjs imports this file lazily and hands over its own exports, so there is no import cycle.
 */
import { evaluatePersonas, evaluateScorer, pct, prf } from '../../lib/metrics.mjs';
import { withPhrasings } from '../../lib/personas.mjs';
import { evaluateTier, loadKB, loadSplit, report } from '../../lib/run.mjs';

const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript', 'watch+all'];
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const p = (x, w = 6) => (Number.isFinite(x) ? (x * 100).toFixed(1) : 'n/a').padStart(w);
const signed = (x, w = 5) => (Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}` : 'n/a').padStart(w);

function tasksOf(score, data, phrasings = [0, 1, 2], topics = data.topics) {
  const out = [];
  for (const topic of topics) {
    const usable = data.videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) out.push({ topic: topic.key, scores: usable.map((v) => score(v, topic.phrasings[i % topic.phrasings.length])), labels });
  }
  return out;
}

/** Macro F1 over (topic, phrasing) tasks at one fixed threshold: what a shipped default threshold delivers. */
const f1At = (tasks, tau) => mean(tasks.map((t) => prf(t.scores, t.labels, tau).f1));

/** cvMacroF1 averaged over EVERY balanced split of the topics (the harness uses one even/odd split, which is noisy). */
function cvAllSplits(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = [...new Set(Array.from({ length: 200 }, (_, k) => all[Math.min(all.length - 1, Math.floor((0.5 + k * 0.0025) * all.length))]))];
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const F = keys.map((k) => { const mine = tasks.filter((t) => t.topic === k); return taus.map((tau) => mean(mine.map((t) => prf(t.scores, t.labels, tau).f1))); });
  const n = keys.length, half = Math.floor(n / 2), values = [];
  const best = (S) => { let bi = 0, bv = -1; taus.forEach((_, j) => { const m = mean(S.map((s) => F[s][j])); if (m > bv) { bv = m; bi = j; } }); return bi; };
  for (let mask = 0; mask < 1 << n; mask++) {
    if (n % 2 === 0 && !(mask & 1)) continue; // even n: count each unordered split once
    let c = 0; for (let b = 0; b < n; b++) if ((mask >> b) & 1) c++;
    if (c !== half) continue;
    const A = [], B = [];
    for (let b = 0; b < n; b++) ((mask >> b) & 1 ? A : B).push(b);
    const ja = best(A), jb = best(B);
    values.push((mean(B.map((s) => F[s][ja])) + mean(A.map((s) => F[s][jb]))) / 2);
  }
  return mean(values);
}

export async function runTables({ PARAMS, makeScorer, makeScorerWith, resolve, split = 'dev', quick = false }) {
  const data = loadSplit(split);
  const personas = withPhrasings(data.personas, data.topics);
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const personaRow = (rows) => `${p(mean(rows.map((x) => x.accuracy)), 10)}  ${p(mean(rows.map((x) => x.wronglyShown)), 12)}  ${p(mean(rows.filter((x) => x.shouldShow > 0).map((x) => x.wronglyHidden)), 13)}`;

  /** One tier with fixed parameters: harness metrics, F1 at the fixed tau and (optionally) the all-splits cross-validation. */
  async function measure(make, tier, params = PARAMS, { cv = true } = {}) {
    const r = await evaluateTier(make, tier, data, { params, resolve });
    const tasks = tasksOf(r.score, data);
    return { tier, mAP: r.scorer.mAP, bestTau: r.scorer.tau, cvAll: cv ? cvAllSplits(tasks) : NaN, f1: f1At(tasks, params.tau), acc: r.personas.accuracy, shown: r.personas.wronglyShown, hidden: r.personas.wronglyHidden };
  }

  console.log(`integrate-simplicity — fixed constants: ${JSON.stringify(PARAMS)}`);

  // ── 1. main table: fixed constants ──
  const main = await report(`integrate-simplicity, FIXED parameters (default threshold tau = ${PARAMS.tau})`, makeScorer, { params: PARAMS, resolve, tiers: TIERS, split });
  console.log(`\n  at the fixed threshold ${PARAMS.tau}:  macro F1 at tau | cvMacroF1 averaged over all balanced topic splits | best global threshold on this split`);
  for (const r of main) { const t = tasksOf(r.score, data); console.log(`  ${r.tier.padEnd(16)} ${p(f1At(t, PARAMS.tau))}%         | ${p(cvAllSplits(t))}%   | ${r.scorer.tau.toFixed(2)}`); }
  if (quick) return;

  // ── 2. the harness's own cross-validation (threshold tuned on one persona half, tested on the other) ──
  await report('integrate-simplicity, harness cross-validation (reference only: the product uses the fixed threshold)', makeScorer, { resolve, tiers: TIERS, split });

  // ── 3. per phrasing index and per persona half (fixed constants) ──
  console.log(`\n=== per phrasing index (fixed tau ${PARAMS.tau}) ===`);
  console.log('tier             phrasing   mAP    F1@tau  macroF1(own tau)  cvMacroF1 | persona acc  wrongly shown  wrongly hidden');
  for (const r of main) for (const i of [0, 1, 2]) {
    const s = evaluateScorer(r.score, { videos: data.videos, topics: data.topics, phrasings: [i] });
    console.log(`${r.tier.padEnd(16)} ${String(i).padEnd(8)} ${p(s.mAP)}  ${p(f1At(tasksOf(r.score, data, [i]), PARAMS.tau))}  ${p(s.macroF1, 10)}       ${p(s.cvMacroF1, 8)}  | ${personaRow(r.personas.perPersona.filter((x) => x.phrasing === i))}`);
  }
  console.log(`\n=== per persona half (fixed tau ${PARAMS.tau}; topic metrics over the topics that half's personas use) ===`);
  console.log('tier             half   mAP    F1@tau | persona acc  wrongly shown  wrongly hidden');
  for (const r of main) for (const h of [...new Set(data.personas.map((x) => x.half))]) {
    const keys = new Set(data.personas.filter((x) => x.half === h).flatMap((x) => [...x.allow, ...x.block]));
    const topics = data.topics.filter((t) => keys.has(t.key));
    const s = evaluateScorer(r.score, { videos: data.videos, topics });
    console.log(`${r.tier.padEnd(16)} ${h.padEnd(5)} ${p(s.mAP)}  ${p(f1At(tasksOf(r.score, data, [0, 1, 2], topics), PARAMS.tau))} | ${personaRow(r.personas.perPersona.filter((x) => x.half === h))}`);
  }

  // ── 4. how often each request would be made at the default threshold ──
  console.log(`\n=== close-call requests at tau ${PARAMS.tau} (share of video-by-persona decisions with at least one listed topic inside the band) ===`);
  for (const [tier, what] of [['card+channel', `channel feed: tau − ${PARAMS.channelBand} ≤ card score < tau`], ['watch+transcript', `transcript: |watch score − tau| < ${PARAMS.transcriptBand}`]]) {
    const score = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb: loadKB() });
    const memo = new Map();
    const ex = (v, ph) => { const k = `${v.videoId}\u0000${ph}`; if (!memo.has(k)) memo.set(k, score.explain(v, ph)); return memo.get(k); };
    const listed = (persona) => [...persona.allowPhrases, ...persona.blockPhrases];
    const share = (test) => personas.map((persona) => mean(data.videos.map((v) => (test(v, persona) ? 1 : 0))));
    const inBand = share((v, persona) => listed(persona).some((ph) => ex(v, ph).inBand));
    const usable = share((v, persona) => listed(persona).some((ph) => ex(v, ph).asked));
    const changed = share((v, persona) => {
      const before = resolve({ allow: persona.allowPhrases.map((ph) => ex(v, ph).base), block: persona.blockPhrases.map((ph) => ex(v, ph).base) }, PARAMS);
      const after = resolve({ allow: persona.allowPhrases.map((ph) => ex(v, ph).score), block: persona.blockPhrases.map((ph) => ex(v, ph).score) }, PARAMS);
      return before !== after;
    });
    const pairs = mean(data.videos.flatMap((v) => phrases.map((ph) => (ex(v, ph).inBand ? 1 : 0))));
    console.log(what);
    console.log(`  decisions inside the band: ${p(mean(inBand), 0)}% (per persona ${p(Math.min(...inBand), 0)}% to ${p(Math.max(...inBand), 0)}%)`);
    console.log(`  … of which the evidence exists (channel has other uploads / video has a transcript): ${p(mean(usable), 0)}%`);
    console.log(`  decisions the request changes: ${p(mean(changed), 0)}%;  (video, topic) pairs inside the band: ${p(pairs, 0)}%`);
    if (tier === 'card+channel') {
      const all = new Set(data.videos.map((v) => v.channelId)).size;
      const fetched = personas.map((persona) => new Set(data.videos.filter((v) => listed(persona).some((ph) => ex(v, ph).inBand)).map((v) => v.channelId)).size / all);
      console.log(`  distinct channels fetched per persona (one cached request each): ${p(mean(fetched), 0)}%`);
    }
  }

  // ── 5. unknown topics ──
  const unknown = makeScorerWith({ unknown: true });
  await report('UNKNOWN TOPICS: every lexicon and knowledge-base entry that any evaluated phrasing matches is removed (fixed parameters)', unknown, { params: PARAMS, resolve, tiers: TIERS, split });
  console.log(`\n  at the fixed threshold ${PARAMS.tau}:  macro F1 at tau | cvMacroF1 averaged over all balanced topic splits | best global threshold on this split`);
  for (const tier of TIERS) { const m = await measure(unknown, tier); console.log(`  ${tier.padEnd(16)} ${p(m.f1)}%         | ${p(m.cvAll)}%   | ${m.bestTau.toFixed(2)}`); }

  // ── 6. ablations: remove (or swap) one component of the final pipeline at a time ──
  const tiers = ['card', 'card+channel', 'watch', 'watch+transcript'];
  const ABLATIONS = [
    ['FINAL PIPELINE', {}],
    ['— remove one component —'],
    // the two calibration halves change the score scale, so each gets the threshold that is best for IT on the development split
    // (bands centred there too): this favours the ablation
    ['no ceiling (own best tau 5.4)', { ceiling: false, tau: 5.4 }],
    ['no crowd (own best tau 5.6)', { crowd: false, tau: 5.6 }],
    ['raw cosine: neither (own best tau 7.3)', { ceiling: false, crowd: false, tau: 7.3 }],
    ['no lexicon terms (knowledge base only)', { lexicon: false }],
    ['no knowledge-base terms (lexicon only)', { knowledgeBase: false }],
    ['no terms at all (name anchor only)', { lexicon: false, knowledgeBase: false }],
    ['no plural fold in the exact match', { fold: false }],
    ['no detail text (watch page = card)', { detail: 'none' }],
    ['no description fallback (tags only)', { detail: 'tags' }],
    ['no channel close call', { channel: false }],
    ['no transcript close call', { transcript: false }],
    ['— swap in an alternative (not kept) —'],
    ['all knowledge-base terms instead of 6', { maxTerms: 99 }],
    ['KB terms as "<phrase>: <term>"', { termsInContext: true }],
    ['detail: description only', { detail: 'description' }],
    ['detail: one merged tags + description text', { detail: 'tags+description' }],
    ['detail: fields track, 4 texts, handicap 0.25', { detail: 'fields' }],
    ['channel: best 1 upload instead of best 3', { channelTopK: 1 }],
    ['channel band 2.5 instead of 1.0', { channelBand: 2.5 }],
    ['transcript weight 1/2 instead of 1/3', { transcriptWeight: 0.5 }],
    ['transcript band 1.0 instead of 0.5', { transcriptBand: 1.0 }],
  ];
  console.log('\n=== ablations (fixed parameters) ===');
  console.log('per tier: macro F1 at tau (change against the final pipeline). mean over the four tiers: mAP, F1 at tau, cvMacroF1 over all topic splits, persona accuracy.');
  console.log('last column: the same variant when every evaluated topic is unknown (mean F1 at tau and persona accuracy over the four tiers).');
  console.log(`${''.padEnd(44)} ${tiers.map((t) => t.padEnd(14)).join(' ')} | mAP    F1@tau        cvAll         acc          | unknown topics: F1@tau, acc`);
  let base = null;
  for (const [name, options] of ABLATIONS) {
    if (!options) { console.log(name); continue; }
    const params = { ...PARAMS, ...(options.tau ? { tau: options.tau } : {}) };
    const cells = [], unk = [];
    for (const tier of tiers) cells.push(await measure(makeScorerWith(options), tier, params));
    for (const tier of tiers) unk.push(await measure(makeScorerWith({ ...options, unknown: true }), tier, params, { cv: false }));
    const m = { mAP: mean(cells.map((c) => c.mAP)), f1: mean(cells.map((c) => c.f1)), cv: mean(cells.map((c) => c.cvAll)), acc: mean(cells.map((c) => c.acc)), uf1: mean(unk.map((c) => c.f1)), uacc: mean(unk.map((c) => c.acc)), per: cells.map((c) => c.f1) };
    base ??= m;
    console.log(`${name.padEnd(44).slice(0, 44)} ${cells.map((c, i) => `${p(c.f1, 5)} (${signed(c.f1 - base.per[i])})`.padEnd(14)).join(' ')} | ${p(m.mAP, 5)}  ${p(m.f1, 5)} (${signed(m.f1 - base.f1)})  ${p(m.cv, 5)} (${signed(m.cv - base.cv)})  ${p(m.acc, 5)} (${signed(m.acc - base.acc)}) | ${p(m.uf1, 5)} (${signed(m.uf1 - base.uf1)})  ${p(m.uacc, 5)} (${signed(m.uacc - base.uacc)})`);
  }

  // resolution rule (persona metrics only; the scores are the final pipeline's)
  console.log(`\n=== resolution rule at tau ${PARAMS.tau} (persona accuracy / wrongly shown / wrongly hidden, mean over the four tiers) ===`);
  console.log(`${''.padEnd(46)} all personas             | personas with both lists`);
  const top = (xs) => (xs.length ? Math.max(...xs) : -Infinity);
  const RULES = [
    ['FINAL: best match wins, block list wins ties', resolve],
    ['block list ignored when there is a Show list', ({ allow, block }, { tau }) => (allow.length ? top(allow) >= tau : top(block) < tau)],
    ['absolute veto (any block topic at tau hides)', ({ allow, block }, { tau }) => (allow.length ? top(allow) >= tau && top(block) < tau : top(block) < tau)],
    ['block wins within a margin of 0.25', ({ allow, block }, { tau }) => (allow.length ? top(allow) >= tau && top(allow) - top(block) > 0.25 : top(block) < tau)],
    ['shipping rule (block ≥ tau and within 0.5)', ({ allow, block }, { tau }) => (allow.length ? top(allow) >= tau && !(top(block) >= tau && top(block) >= top(allow) - 0.5) : top(block) < tau)],
  ];
  const both = data.personas.filter((x) => x.allow.length && x.block.length);
  for (const [name, rule] of RULES) {
    const cells = main.filter((r) => tiers.includes(r.tier)).map((r) => {
      const decide = (video, persona) => rule({ allow: persona.allowPhrases.map((ph) => r.score(video, ph)), block: persona.blockPhrases.map((ph) => r.score(video, ph)) }, PARAMS);
      return [evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas: data.personas }), both.length ? evaluatePersonas(decide, { videos: data.videos, topics: data.topics, personas: both }) : null];
    });
    const f = (k) => { const rs = cells.map((c) => c[k]).filter(Boolean); return rs.length ? `${pct(mean(rs.map((x) => x.accuracy)))} / ${pct(mean(rs.map((x) => x.wronglyShown)))} / ${pct(mean(rs.map((x) => x.wronglyHidden)))}` : 'n/a'; };
    console.log(`${name.padEnd(46)} ${f(0).padEnd(24)} | ${f(1)}`);
  }
}
