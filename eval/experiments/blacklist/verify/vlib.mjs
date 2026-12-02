/**
 * Verifier plumbing (independent of the researcher's common.mjs / rules.mjs).
 * Scores every (video, phrase) once per tier, then evaluates resolve rules with the harness's own
 * evaluatePersonas and expected().
 */
import { fieldsFor } from '../../../lib/data.mjs';
import { E, dot, embedAll } from '../../../lib/embed.mjs';
import { evaluatePersonas, evaluateScorer } from '../../../lib/metrics.mjs';
import { expected, withPhrasings } from '../../../lib/personas.mjs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';

export { expected, withPhrasings, evaluatePersonas, evaluateScorer };

export const CARVE = ['backend engineer', 'coder, no drama', 'investor, no crypto', 'home cook, no mukbang', 'mixed B'];
export const BLOCK_ONLY = ['blocklist only A', 'blocklist only B'];

const mx = (xs) => (xs.length ? Math.max(...xs) : -Infinity);

// ---- independent rule implementations: ({allow, block}, params) => show? ----
export const RULES = {
  none: ({ allow, block }, { tau, dOnly = 0 }) => (allow.length ? mx(allow) >= tau : !(mx(block) >= tau + dOnly)),
  veto: ({ allow, block }, { tau, db = 0, dOnly = 0 }) => (allow.length ? mx(allow) >= tau && !(mx(block) >= tau + db) : !(mx(block) >= tau + dOnly)),
  ship: ({ allow, block }, { tau, margin = 0.5, db = 0, dOnly = 0 }) => {
    const b = mx(block);
    if (!allow.length) return !(b >= tau + dOnly);
    const a = mx(allow);
    return a >= tau && !(b >= tau + db && b >= a - margin);
  },
  diff: ({ allow, block }, { tau, margin = 0.25, dOnly = 0 }) => {
    const b = mx(block);
    if (!allow.length) return !(b >= tau + dOnly);
    const a = mx(allow);
    return a >= tau && a - b > margin;
  },
};

export async function makeRaw({ videos, phrases, tier, channels }) {
  const text = (v) => { const f = fieldsFor(v, tier, channels); return `${f.title} — ${f.channel}`; };
  await embedAll([...phrases, ...videos.map(text)]);
  return (video, phrase) => dot(E(text(video)), E(phrase));
}

export async function scoreTier(makeScorer, tier, { kbFilter } = {}) {
  const data = loadSplit('dev');
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  let kb = loadKB();
  if (kbFilter) kb = kbFilter(kb, phrases);
  const score = await makeScorer({ videos: data.videos, phrases, tier, channels: data.channels, kb });
  const memo = new Map();
  const cached = (video, phrase) => {
    const key = `${video.videoId}\u0000${phrase}`;
    if (!memo.has(key)) memo.set(key, score(video, phrase));
    return memo.get(key);
  };
  const scorer = evaluateScorer(cached, { videos: data.videos, topics: data.topics });
  return { ...data, tier, score: cached, scorer, tau0: scorer.tau };
}

export function run(T, rule, params, personas = T.personas, phrasings = [0, 1, 2], videos = T.videos) {
  const decide = (video, persona) => rule({ allow: persona.allowPhrases.map((p) => T.score(video, p)), block: persona.blockPhrases.map((p) => T.score(video, p)) }, params);
  return evaluatePersonas(decide, { videos, topics: T.topics, personas, phrasings });
}

/** Harness-identical CV: tune (by accuracy, first best in grid order) on the other half, test on this half. */
export function cv(T, rule, grid, personas = T.personas, phrasings = [0, 1, 2]) {
  const halves = [...new Set(personas.map((p) => p.half))];
  const folds = halves.map((h) => {
    const train = personas.filter((p) => p.half !== h), test = personas.filter((p) => p.half === h);
    const best = grid.map((params) => ({ params, accuracy: run(T, rule, params, train, phrasings).accuracy })).sort((a, b) => b.accuracy - a.accuracy)[0].params;
    return { half: h, params: best, result: run(T, rule, best, test, phrasings) };
  });
  const avg = (f) => folds.reduce((a, x) => a + f(x.result), 0) / folds.length;
  return { accuracy: avg((r) => r.accuracy), wronglyShown: avg((r) => r.wronglyShown), wronglyHidden: avg((r) => r.wronglyHidden), folds, perPersona: folds.flatMap((f) => f.result.perPersona) };
}

/** Rows (one per carve-out persona variant x video with a clear expectation): a, b, want, ids. */
export function rows(T, personas, phrasings = [0, 1, 2]) {
  const out = [];
  for (const p of withPhrasings(personas, T.topics, phrasings)) for (const v of T.videos) {
    const want = expected(v, p);
    if (want === 'borderline') continue;
    const allow = p.allowPhrases.map((x) => T.score(v, x)), block = p.blockPhrases.map((x) => T.score(v, x));
    const ai = allow.indexOf(mx(allow)), bi = block.indexOf(mx(block));
    out.push({ a: mx(allow), b: mx(block), want, videoId: v.videoId, title: v.title, channel: v.channel, persona: p.name, half: p.half, phrasing: p.phrasing, allowPhrase: p.allowPhrases[ai], blockPhrase: p.blockPhrases[bi], labels: v.labels });
  }
  return out;
}

export const p1 = (x) => (Number.isFinite(x) ? (x * 100).toFixed(1) : ' n/a');
export const fmt = (r) => `${p1(r.accuracy).padStart(5)} / ${p1(r.wronglyShown).padStart(4)} / ${p1(r.wronglyHidden).padStart(4)}`;
