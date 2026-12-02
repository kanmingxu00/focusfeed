/** Measurement helpers for this track: harness metrics plus fix/break accounting against the watch baseline. */
import { evaluateScorer, pct } from '../../lib/metrics.mjs';
import { evaluateTier, loadSplit } from '../../lib/run.mjs';

export const data = loadSplit('dev');
export { pct };

/**
 * Cross-validated topic decisions: the threshold for a topic comes from the OTHER half of the topics
 * (the same split evaluateScorer uses for cvMacroF1). Returns Map key → { shown, label }.
 */
export function cvDecisions(score, { tauFor } = {}) {
  const { videos, topics } = data;
  const withPos = topics.filter((t) => videos.some((v) => v.labels?.[t.key] === 'yes'));
  const A = withPos.filter((_, i) => i % 2 === 0), B = withPos.filter((_, i) => i % 2 === 1);
  const out = new Map();
  for (const [train, test] of [[A, B], [B, A]]) {
    const tau = tauFor ? tauFor(train) : evaluateScorer(score, { videos, topics: train }).tau;
    for (const topic of test) for (const phrase of topic.phrasings) for (const v of videos) {
      const label = v.labels?.[topic.key] ?? 'no';
      if (label === 'borderline') continue;
      out.set(`${v.videoId}|${topic.key}|${phrase}`, { shown: score(v, phrase) >= tau, label: label === 'yes', video: v, topic: topic.key, phrase });
    }
  }
  return out;
}

/** fixes = baseline wrong → variant right; breaks = baseline right → variant wrong (split by direction). */
export function fixBreak(baseDec, varDec) {
  const r = { fixed: 0, broken: 0, fixedFN: 0, fixedFP: 0, brokeTP: 0, brokeTN: 0, changed: [] };
  for (const [key, b] of baseDec) {
    const v = varDec.get(key);
    if (b.shown === v.shown) continue;
    const bOK = b.shown === b.label, vOK = v.shown === v.label;
    if (!bOK && vOK) { r.fixed++; if (b.label) r.fixedFN++; else r.fixedFP++; }
    if (bOK && !vOK) { r.broken++; if (b.label) r.brokeTP++; else r.brokeTN++; }
    r.changed.push({ key, kind: vOK ? 'fixed' : 'broke', label: b.label, title: b.video.title, topic: b.topic, phrase: b.phrase });
  }
  return r;
}

/** Persona-level errors as a Set of `${persona}|${phrasing}|${videoId}|${kind}`. */
export function personaErrors(result) {
  const s = new Set();
  for (const p of result.personas.perPersona) for (const e of p.errors) s.add(`${p.persona}|${p.phrasing}|${e.videoId}|${e.kind}`);
  return s;
}

export async function run(makeScorer, tier = 'watch+comments', options = {}) {
  return evaluateTier(makeScorer, tier, data, options);
}

export function row(name, r, extra = '') {
  const s = r.scorer, p = r.personas;
  return `${name.padEnd(44)} ${pct(s.mAP).padStart(6)} ${pct(s.macroF1).padStart(6)} ${pct(s.cvMacroF1).padStart(6)} ${pct(s.oracleMacroF1).padStart(6)} | ${pct(p.accuracy).padStart(6)} ${pct(p.wronglyShown).padStart(6)} ${pct(p.wronglyHidden).padStart(6)} ${extra}`;
}
export const HEADER = `${'variant'.padEnd(44)} ${'mAP'.padStart(6)} ${'mF1'.padStart(6)} ${'cvF1'.padStart(6)} ${'orcF1'.padStart(6)} | ${'pAcc'.padStart(6)} ${'wShow'.padStart(6)} ${'wHide'.padStart(6)}`;
