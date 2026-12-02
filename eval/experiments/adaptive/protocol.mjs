/**
 * Split-half protocol for "online" variants: adapt on one random half of the development videos
 * (their labels are never passed to a scorer), evaluate on the other half, both ways, over several seeds.
 * Every variant is evaluated on exactly the same folds, so differences are paired.
 *
 * Scenario builders (which decide WHAT the simulated user's feed contains) may look at labels —
 * that is experiment design, e.g. "a feed with nothing on the topic". Scorers never see them.
 */
import { loadSplit, evaluateTier } from '../../lib/run.mjs';
import { evaluateScorer, prf } from '../../lib/metrics.mjs';

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffled(items, seed) {
  const r = rng(seed);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

export function folds(videos, seeds) {
  const out = [];
  for (const seed of seeds) {
    const order = shuffled(videos, seed);
    const half = Math.floor(order.length / 2);
    const a = order.slice(0, half), b = order.slice(half);
    out.push({ seed, adapt: a, test: b }, { seed, adapt: b, test: a });
  }
  return out;
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs) => { const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / Math.max(1, xs.length - 1)); };
const pct = (x, w = 6) => `${(x * 100).toFixed(1)}`.padStart(w);
const signed = (x, w = 6) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}`.padStart(w);

/**
 * variants: [{ name, build: (feed /* video[] | (phrase) => video[] *\/) => makeScorer }]; the first is the reference.
 * scenario: (adaptVideos, { topics, seed }) => video[] | (phrase) => video[]   — what the user has seen.
 */
export async function splitHalf(variants, { tiers = ['card', 'watch'], seeds = [1, 2, 3, 4, 5], personas = false, scenario = (adapt) => adapt, title = '', quiet = false } = {}) {
  const data = loadSplit('dev');
  const all = folds(data.videos, seeds);
  const rows = [];
  for (const tier of tiers) {
    const perVariant = variants.map(() => []);
    for (const fold of all) {
      const feed = scenario(fold.adapt, { topics: data.topics, seed: fold.seed });
      const foldData = { ...data, videos: fold.test };
      for (let v = 0; v < variants.length; v++) {
        const makeScorer = variants[v].build(feed);
        let m;
        if (personas) {
          const r = await evaluateTier(makeScorer, tier, foldData);
          const half = (h) => mean(r.personas.perPersona.filter((p) => p.half === h).map((p) => p.accuracy));
          m = { mAP: r.scorer.mAP, macroF1: r.scorer.macroF1, cvMacroF1: r.scorer.cvMacroF1, oracleF1: r.scorer.oracleMacroF1, acc: r.personas.accuracy, shown: r.personas.wronglyShown, hidden: r.personas.wronglyHidden, accA: half('A'), accB: half('B'), perTopic: r.scorer.perTopic };
        } else {
          const score = await makeScorer({ videos: fold.test, phrases: [...new Set(data.topics.flatMap((t) => t.phrasings))], tier, channels: data.channels, kb: [] });
          const s = evaluateScorer(score, { videos: fold.test, topics: data.topics });
          m = { mAP: s.mAP, macroF1: s.macroF1, cvMacroF1: s.cvMacroF1, oracleF1: s.oracleMacroF1, perTopic: s.perTopic };
        }
        perVariant[v].push(m);
      }
    }
    variants.forEach((variant, v) => {
      const ms = perVariant[v], ref = perVariant[0];
      const agg = (k) => mean(ms.map((m) => m[k]));
      const delta = (k) => ms.map((m, i) => m[k] - ref[i][k]);
      const d = delta('cvMacroF1');
      const row = { tier, name: variant.name, mAP: agg('mAP'), macroF1: agg('macroF1'), cvMacroF1: agg('cvMacroF1'), oracleF1: agg('oracleF1'),
        dCv: mean(d), seCv: sd(d) / Math.sqrt(d.length), winCv: d.filter((x) => x > 0).length / d.length, dMap: mean(delta('mAP')), dMacro: mean(delta('macroF1')), winMacro: delta('macroF1').filter((x) => x > 0).length / d.length, folds: ms };
      if (personas) Object.assign(row, { acc: agg('acc'), shown: agg('shown'), hidden: agg('hidden'), accA: agg('accA'), accB: agg('accB'), dAcc: mean(delta('acc')) });
      rows.push(row);
    });
  }
  if (!quiet) printRows(rows, { title, folds: all.length, personas });
  return rows;
}

export function printRows(rows, { title = '', folds = 0, personas = false } = {}) {
  console.log(`\n=== ${title} — split-half, ${folds} folds (adapt on one half, test on the other) ===`);
  console.log(`tier   variant                                      mAP   macroF1  cvMacroF1 | Δ mAP  Δ macro (win)  Δ cv ± se   (win)${personas ? ' | persona  shown  hidden  accA  accB  Δ acc' : ''}`);
  for (const r of rows) {
    console.log(`${r.tier.padEnd(6)} ${r.name.padEnd(42)} ${pct(r.mAP)}  ${pct(r.macroF1, 7)}  ${pct(r.cvMacroF1, 8)}  | ${signed(r.dMap)}  ${signed(r.dMacro)} (${pct(r.winMacro, 3).trim().padStart(3)}%)  ${signed(r.dCv)} ± ${(r.seCv * 100).toFixed(1)} (${pct(r.winCv, 3).trim().padStart(3)}%)${personas ? ` | ${pct(r.acc)} ${pct(r.shown)} ${pct(r.hidden)}  ${pct(r.accA, 5)} ${pct(r.accB, 5)} ${signed(r.dAcc)}` : ''}`);
  }
}

/** Mean per-topic F1 (over folds and phrasings) at each fold's own global threshold. */
export function perTopicF1(row) {
  const acc = new Map();
  for (const fold of row.folds) for (const t of fold.perTopic) {
    const cur = acc.get(t.topic) ?? { f1: [], ap: [] };
    cur.f1.push(t.f1); if (Number.isFinite(t.ap)) cur.ap.push(t.ap);
    acc.set(t.topic, cur);
  }
  return new Map([...acc].map(([k, v]) => [k, { f1: mean(v.f1), ap: mean(v.ap) }]));
}

export { mean, sd, pct, signed, prf };
