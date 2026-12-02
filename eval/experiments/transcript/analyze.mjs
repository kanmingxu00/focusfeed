// Everything the notes report about the recommended rule: per-topic effect, flips in each direction, fetch rate,
// one-sided gates, "title + transcript only", and behaviour without a transcript / on music / on non-English speech.
// Labels are used for measurement only. Usage: node eval/experiments/transcript/analyze.mjs [section ...]
import { pct, prf } from '../../lib/metrics.mjs';
import { expected, withPhrasings } from '../../lib/personas.mjs';
import { bestTau, data, evaluate, loadTable, tasksFor } from './table.mjs';
import { cleanTranscript } from './common.mjs';

const want = (name) => process.argv.length <= 2 || process.argv.includes(name);
const TAU0 = 2.8, BETA = 0.5, NEUTRAL = 2, BAND = 1;
const REP = { chars: 1800, chunk: 600, pool: 'centroid', minDistinct: 50 };
const table = await loadTable(REP);
const watch = (x) => x.w;
// s = w + β·(t − m) when τ − lo ≤ w < τ + hi and the transcript is usable; otherwise s = w
const rule = (beta = BETA, lo = BAND, hi = BAND, m = NEUTRAL) => (x) => (x.t === null || x.w < TAU0 - lo || x.w >= TAU0 + hi ? x.w : x.w + beta * (x.t - m));
const best = rule();
const get = (v, phrase) => table.get(`${v.videoId}\u0000${phrase}`);
const head = () => console.log(`${'variant'.padEnd(62)} ${'mAP'.padStart(6)}  ${'macF1'.padStart(6)}  ${'cvF1'.padStart(6)}  ${'orcF1'.padStart(6)} | ${'p.acc'.padStart(6)}  ${'shown'.padStart(6)}  ${'hidden'.padStart(6)}`);
async function row(name, r) {
  const res = await evaluate(table, r);
  console.log(`${name.padEnd(62)} ${pct(res.scorer.mAP).padStart(6)}  ${pct(res.scorer.macroF1).padStart(6)}  ${pct(res.scorer.cvMacroF1).padStart(6)}  ${pct(res.scorer.oracleMacroF1).padStart(6)} | ${pct(res.personas.accuracy).padStart(6)}  ${pct(res.personas.wronglyShown).padStart(6)}  ${pct(res.personas.wronglyHidden).padStart(6)}  tau ${res.scorer.tau.toFixed(2)}`);
  return res;
}

head();
const rWatch = await row('watch (no transcript)', watch);
const rBest = await row('RECOMMENDED: w + 0.5·(t − 2) when |w − 2.8| < 1', best);

if (want('sides')) {
  console.log('--- which side of the threshold does the work?');
  await row('always on', rule(BETA, Infinity, Infinity));
  await row('below the threshold only: τ−1 ≤ w < τ', rule(BETA, 1, 0));
  await row('above the threshold only: τ ≤ w < τ+1', rule(BETA, 0, 1));
  await row('band 0.5', rule(BETA, 0.5, 0.5));
  await row('band 1.5', rule(BETA, 1.5, 1.5));
  await row('band 2', rule(BETA, 2, 2));
  await row('β = 0.33, band 1', rule(0.33));
  await row('β = 1, band 1', rule(1));
  await row('neutral point m = 1.5', rule(BETA, 1, 1, 1.5));
  await row('neutral point m = 2.5', rule(BETA, 1, 1, 2.5));
  await row('neutral point m = 2.8 (= mix 1/3 at the default threshold)', rule(BETA, 1, 1, 2.8));
  await row('plain max(w, t), always on', (x) => (x.t === null ? x.w : Math.max(x.w, x.t)));
  console.log('--- "title + transcript only": the card score (title — channel) with the transcript, no description/tags');
  const card = (x) => x.parts[0];
  await row('card score alone (measured on this tier)', card);
  await row('card + 0.5·(t − 2), always on', (x) => (x.t === null ? card(x) : card(x) + 0.5 * (x.t - 2)));
  await row('card + 1·(t − 2), always on (equal weights)', (x) => (x.t === null ? card(x) : card(x) + (x.t - 2)));
  await row('max(card, transcript)', (x) => (x.t === null ? card(x) : Math.max(card(x), x.t)));
  await row('transcript score alone (watch score when unusable)', (x) => (x.t === null ? x.w : x.t));
}

if (want('topics')) {
  console.log('\n--- per topic: AP and F1 (each scorer at its own best global threshold)');
  const by = (res) => { const m = new Map(); for (const r of res.scorer.perTopic) { const c = m.get(r.topic) ?? { ap: [], f1: [], p: [], r: [] }; c.ap.push(r.ap); c.f1.push(r.f1); c.p.push(r.precision); c.r.push(r.recall); m.set(r.topic, c); } return m; };
  const a = by(rWatch), b = by(rBest), mean = (xs) => xs.reduce((s, x) => s + x, 0) / xs.length;
  console.log(`${'topic'.padEnd(20)}   AP watch -> best     F1 watch -> best    precision        recall`);
  for (const [topic, x] of a) { const y = b.get(topic); console.log(`${topic.padEnd(20)}   ${pct(mean(x.ap)).padStart(6)} -> ${pct(mean(y.ap)).padStart(6)}    ${pct(mean(x.f1)).padStart(6)} -> ${pct(mean(y.f1)).padStart(6)}   ${pct(mean(x.p)).padStart(6)} -> ${pct(mean(y.p)).padStart(6)}  ${pct(mean(x.r)).padStart(6)} -> ${pct(mean(y.r)).padStart(6)}`); }
}

function flips(tauA, tauB, ruleB = best) {
  const out = { rescued: [], lost: [], fixed: [], broken: [] };
  let total = 0, inBand = 0;
  for (const topic of data.topics) for (const phrase of topic.phrasings) for (const v of data.videos) {
    const label = v.labels?.[topic.key] ?? 'no';
    if (label === 'borderline') continue;
    const x = get(v, phrase); total++;
    if (x.t !== null && Math.abs(x.w - TAU0) < BAND) inBand++;
    const before = x.w >= tauA, after = ruleB(x) >= tauB;
    if (before === after) continue;
    const kind = label === 'yes' ? (after ? 'rescued' : 'lost') : after ? 'broken' : 'fixed';
    out[kind].push({ topic: topic.key, phrase, title: v.title, w: x.w, t: x.t, has: x.t !== null });
  }
  return { ...out, total, inBand };
}
const uniq = (rows) => new Set(rows.map((r) => `${r.topic}|${r.title}`)).size;
function printFlips(label, f, list = false) {
  const n = f.rescued.length + f.lost.length + f.fixed.length + f.broken.length;
  console.log(`\n${label}`);
  console.log(`  ${n} of ${f.total} (video, topic phrasing) decisions flip (${pct(n / f.total)}); ${pct(f.inBand / f.total)} of decisions consult the transcript`);
  console.log(`  good flips: ${f.rescued.length} rescued (hidden→shown, on topic), ${f.fixed.length} fixed (shown→hidden, off topic)   = ${f.rescued.length + f.fixed.length}  [${uniq(f.rescued)} + ${uniq(f.fixed)} distinct video×topic]`);
  console.log(`  bad flips:  ${f.lost.length} lost (shown→hidden, on topic), ${f.broken.length} broken (hidden→shown, off topic) = ${f.lost.length + f.broken.length}  [${uniq(f.lost)} + ${uniq(f.broken)} distinct video×topic]`);
  if (list) for (const kind of ['rescued', 'fixed', 'lost', 'broken']) {
    const seen = new Map();
    for (const r of f[kind]) { const k = `${r.topic}|${r.title}`; const c = seen.get(k) ?? { ...r, n: 0 }; c.n++; seen.set(k, c); }
    console.log(`  ${kind}:`);
    for (const r of [...seen.values()].sort((a, b) => b.n - a.n).slice(0, 14)) console.log(`    [${r.topic}, ${r.n}/3 phrasings, e.g. "${r.phrase}": watch ${r.w.toFixed(2)}, transcript ${r.t === null ? 'none' : r.t.toFixed(2)}] ${r.title.slice(0, 80)}`);
  }
}
if (want('flips')) {
  printFlips(`--- flips at one fixed threshold τ = ${TAU0} for both (the user does not touch the slider)`, flips(TAU0, TAU0), true);
  printFlips(`--- flips with each scorer at its own best global threshold (watch ${rWatch.scorer.tau.toFixed(2)}, recommended ${rBest.scorer.tau.toFixed(2)})`, flips(rWatch.scorer.tau, rBest.scorer.tau));
  // persona level: which errors disappear / appear (parameters cross-validated across persona halves by the harness)
  const errs = (res) => new Map(res.personas.perPersona.flatMap((p) => p.errors.map((e) => [`${p.persona}#${p.phrasing}|${e.kind}|${e.videoId}`, { persona: p.persona, ...e }])));
  const a = errs(rWatch), b = errs(rBest);
  const gone = [...a].filter(([k]) => !b.has(k)).map(([, e]) => e), came = [...b].filter(([k]) => !a.has(k)).map(([, e]) => e);
  const total = rWatch.personas.perPersona.reduce((s, p) => s + p.shouldShow + p.shouldHide, 0);
  console.log(`\n--- persona decisions (${total} clear ones): ${a.size} errors with watch, ${b.size} with the transcript rule; ${gone.length} errors removed, ${came.length} introduced`);
  const tally = (list) => { const m = new Map(); for (const e of list) { const k = `${e.kind}: ${e.title.slice(0, 70)}`; m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((x, y) => y[1] - x[1]); };
  console.log(`  removed: ${gone.filter((e) => e.kind === 'wrongly hidden').length} wrongly hidden, ${gone.filter((e) => e.kind === 'wrongly shown').length} wrongly shown`);
  for (const [k, n] of tally(gone).slice(0, 12)) console.log(`    ${String(n).padStart(2)}× ${k}`);
  console.log(`  introduced: ${came.filter((e) => e.kind === 'wrongly hidden').length} wrongly hidden, ${came.filter((e) => e.kind === 'wrongly shown').length} wrongly shown`);
  for (const [k, n] of tally(came).slice(0, 12)) console.log(`    ${String(n).padStart(2)}× ${k}`);
}

if (want('fetch')) {
  console.log('\n--- how often would the product fetch a transcript? (a watch page is a close call when ANY of the user\'s topics has |w − τ| < band)');
  const personas = withPhrasings(data.personas, data.topics);
  for (const band of [0.5, 1, 1.5, 2]) {
    const rates = personas.map((p) => data.videos.filter((v) => [...p.allowPhrases, ...p.blockPhrases].some((ph) => Math.abs(get(v, ph).w - TAU0) < band)).length / data.videos.length);
    const upper = personas.map((p) => data.videos.filter((v) => [...p.allowPhrases, ...p.blockPhrases].some((ph) => { const w = get(v, ph).w; return w >= TAU0 && w < TAU0 + band; })).length / data.videos.length);
    console.log(`  band ${band}: mean ${pct(rates.reduce((a, b) => a + b, 0) / rates.length)} of watch pages per persona (min ${pct(Math.min(...rates))}, max ${pct(Math.max(...rates))}); above-threshold half only: ${pct(upper.reduce((a, b) => a + b, 0) / upper.length)}`);
  }
  console.log('  note: this corpus is built around the topics; in a real feed far fewer videos are close to any of the user\'s topics');
}

if (want('populations')) {
  const tasks = (r, videos) => tasksFor(table, r, videos);
  const hasT = (v) => get(v, data.topics[0].phrasings[0]).t !== null;
  const groups = {
    'no transcript': data.videos.filter((v) => !hasT(v)),
    'with transcript': data.videos.filter(hasT),
  };
  console.log('\n--- behaviour by population (micro-averaged over topic phrasings; each scorer at its own best global threshold)');
  for (const [name, vids] of Object.entries(groups)) {
    const stat = (r, tau) => { let tp = 0, fp = 0, fn = 0; for (const t of tasks(r, vids)) { const m = prf(t.scores, t.labels, tau); tp += m.tp; fp += m.fp; fn += m.fn; } return `recall ${pct(tp / Math.max(1, tp + fn))} (${tp}/${tp + fn}), false positives ${fp}`; };
    console.log(`  ${name.padEnd(16)} ${String(vids.length).padStart(3)} videos | watch: ${stat(watch, rWatch.scorer.tau)} | recommended: ${stat(best, rBest.scorer.tau)}`);
  }
  // transcripts the clean-up rejects
  const short = data.videos.filter((v) => (v.transcript ?? '') && !hasT(v));
  console.log(`  transcripts treated as missing after clean-up (fewer than 50 distinct words): ${short.length}`);
  for (const v of short) console.log(`    "${v.title.slice(0, 60)}" [${Object.keys(v.labels ?? {}).join(',') || 'no topic'}] raw ${v.transcript.length} chars -> "${cleanTranscript(v.transcript).slice(0, 60)}"`);

  const stop = new Set('the and to of a in is it you that this for i we on with so are be have was what'.split(' '));
  const englishShare = (v) => { const words = cleanTranscript(v.transcript).slice(0, 1800).toLowerCase().split(/[^a-záéíóúñü]+/).filter(Boolean); return words.length ? words.filter((w) => stop.has(w)).length / words.length : 0; };
  const show = (title, vids) => {
    console.log(`\n--- ${title}: ${vids.length} videos. For each: best watch score and best transcript score over all 36 topic phrasings`);
    for (const v of vids) {
      const all = data.topics.flatMap((t) => t.phrasings.map((ph) => ({ t, ph, x: get(v, ph) })));
      const bw = all.reduce((a, b) => (b.x.w > a.x.w ? b : a)), bt = all.reduce((a, b) => ((b.x.t ?? -9) > (a.x.t ?? -9) ? b : a));
      const labels = Object.entries(v.labels ?? {}).map(([k, l]) => `${k}:${l}`).join(',') || 'none';
      const wrong = all.filter((a) => (v.labels?.[a.t.key] ?? 'no') === 'no' && best(a.x) >= rBest.scorer.tau && a.x.w < rWatch.scorer.tau).length;
      console.log(`  ${v.title.slice(0, 52).padEnd(52)} labels ${labels.padEnd(24)} | watch ${bw.x.w.toFixed(1).padStart(5)} "${bw.ph}" | transcript ${bt.x.t === null ? ' none' : bt.x.t.toFixed(1).padStart(5)} "${bt.ph}"${wrong ? `  NEW FALSE POSITIVES: ${wrong}` : ''}`);
    }
  };
  show('Music category with a transcript (lyrics, stage talk, movement lists)', data.videos.filter((v) => v.category === 'Music' && hasT(v)));
  show('mostly non-English speech (under 12% common English words in the first 1800 characters)', data.videos.filter((v) => hasT(v) && englishShare(v) < 0.12));
}
