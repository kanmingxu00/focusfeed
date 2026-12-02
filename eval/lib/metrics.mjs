import { expected, withPhrasings } from './personas.mjs';

export function averagePrecision(scores, labels) {
  const order = scores.map((s, i) => i).sort((a, b) => scores[b] - scores[a]);
  let hits = 0, sum = 0;
  order.forEach((i, rank) => {
    if (labels[i]) { hits++; sum += hits / (rank + 1); }
  });
  return hits ? sum / hits : NaN;
}

export function prf(scores, labels, tau) {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  scores.forEach((s, i) => {
    const shown = s >= tau;
    if (shown && labels[i]) tp++;
    else if (shown) fp++;
    else if (labels[i]) fn++;
    else tn++;
  });
  const precision = tp + fp ? tp / (tp + fp) : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return { tp, fp, fn, tn, precision, recall, f1 };
}

const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function candidateTaus(tasks) {
  const all = tasks.flatMap((t) => t.scores).filter(Number.isFinite).sort((a, b) => a - b);
  const taus = new Set();
  for (let q = 0.5; q <= 0.999; q += 0.0025) taus.add(all[Math.min(all.length - 1, Math.floor(q * all.length))]);
  return [...taus];
}

function bestTau(tasks) {
  let best = { tau: 0, macroF1: -1 };
  for (const tau of candidateTaus(tasks)) {
    const macroF1 = meanOf(tasks.map((t) => prf(t.scores, t.labels, tau).f1));
    if (macroF1 > best.macroF1) best = { tau, macroF1 };
  }
  return best;
}

/**
 * Topic-membership evaluation: the purest test of score quality.
 *
 *   score(video, phrase) → number   higher = more related; must be comparable ACROSS topics,
 *                                    because the product applies one threshold to every topic.
 *
 * For every topic and every phrasing we rank all videos and compare with the labels
 * (borderline labels are ignored). Reported:
 *   mAP            mean average precision over topic phrasings (threshold-free ranking quality)
 *   macroF1        mean per-topic F1 at the single best global threshold (rewards cross-topic calibration)
 *   cvMacroF1      the same, but the threshold is chosen on one half of the topics and applied to the
 *                  other half, both ways (what to expect on topics you did not tune on) — the headline number
 *   oracleMacroF1  mean per-topic F1 with each topic's own best threshold (upper bound; the gap to
 *                  macroF1 measures miscalibration)
 */
export function evaluateScorer(score, { videos, topics, phrasings = [0, 1, 2] }) {
  const tasks = [];
  for (const topic of topics) {
    const usable = videos.filter((v) => (v.labels?.[topic.key] ?? 'no') !== 'borderline');
    const labels = usable.map((v) => v.labels?.[topic.key] === 'yes');
    if (!labels.some(Boolean)) continue;
    for (const i of phrasings) {
      const phrase = topic.phrasings[i % topic.phrasings.length];
      const scores = usable.map((v) => score(v, phrase));
      tasks.push({ topic: topic.key, phrase, scores, labels, ap: averagePrecision(scores, labels) });
    }
  }
  const global = bestTau(tasks);
  const keys = [...new Set(tasks.map((t) => t.topic))];
  const halfA = new Set(keys.filter((_, i) => i % 2 === 0));
  const A = tasks.filter((t) => halfA.has(t.topic)), B = tasks.filter((t) => !halfA.has(t.topic));
  const cross = (train, test) => { const { tau } = bestTau(train); return meanOf(test.map((t) => prf(t.scores, t.labels, tau).f1)); };
  const oracle = meanOf(tasks.map((t) => bestTau([t]).macroF1));
  return {
    mAP: meanOf(tasks.map((t) => t.ap)),
    macroF1: global.macroF1,
    tau: global.tau,
    cvMacroF1: A.length && B.length ? (cross(A, B) + cross(B, A)) / 2 : NaN,
    oracleMacroF1: oracle,
    perTopic: tasks.map((t) => ({ topic: t.topic, phrase: t.phrase, ap: t.ap, positives: t.labels.filter(Boolean).length, ...prf(t.scores, t.labels, global.tau) })),
  };
}

/**
 * Persona evaluation: what the user experiences.
 *
 *   decide(video, persona) → boolean   (true = show). persona has allowPhrases[] and blockPhrases[].
 *
 * Returns accuracy over clear expectations plus the two error rates:
 *   wronglyShown  share of videos that should be hidden but are shown
 *   wronglyHidden share of videos that should be shown but are hidden
 * all macro-averaged over personas.
 */
export function evaluatePersonas(decide, { videos, topics, personas, phrasings = [0, 1, 2] }) {
  const rows = withPhrasings(personas, topics, phrasings).map((persona) => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    const errors = [];
    for (const video of videos) {
      const want = expected(video, persona);
      if (want === 'borderline') continue;
      const shown = Boolean(decide(video, persona));
      if (shown && want === 'show') tp++;
      else if (shown) { fp++; errors.push({ kind: 'wrongly shown', title: video.title, videoId: video.videoId }); }
      else if (want === 'show') { fn++; errors.push({ kind: 'wrongly hidden', title: video.title, videoId: video.videoId }); }
      else tn++;
    }
    return {
      persona: persona.name, half: persona.half, phrasing: persona.phrasing, allow: persona.allowPhrases, block: persona.blockPhrases,
      accuracy: (tp + tn) / Math.max(1, tp + fp + fn + tn),
      wronglyShown: fp / Math.max(1, fp + tn),
      wronglyHidden: fn / Math.max(1, fn + tp),
      shouldShow: tp + fn, shouldHide: fp + tn, errors,
    };
  });
  return {
    accuracy: meanOf(rows.map((r) => r.accuracy)),
    wronglyShown: meanOf(rows.map((r) => r.wronglyShown)),
    wronglyHidden: meanOf(rows.filter((r) => r.shouldShow > 0).map((r) => r.wronglyHidden)),
    perPersona: rows,
  };
}

export const pct = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : 'n/a');
