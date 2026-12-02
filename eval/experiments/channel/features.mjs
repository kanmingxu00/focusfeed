/**
 * Shared feature extraction for the channel track.
 *
 * Everything is expressed in the baseline's score space: a text's topic score is
 * baselineScore(text, phrase) = the shipping scoreAgainst() z-score (name + lexicon terms, background
 * normalised, contrast penalty). We obtain that function for ARBITRARY texts (a channel's upload titles,
 * "title. description" strings, …) by handing makeBaselineScorer pseudo-videos whose title is the text and
 * whose channel is empty, so the experiment needs nothing outside eval/lib.
 *
 * Videos are only ever read through fieldsFor(video, tier, channels).
 */
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';

export const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Returns score(text, phrase): the baseline topic z-score of any of the given texts. */
export async function makeTextScorer(texts, phrases) {
  const unique = [...new Set(texts.map(clean).filter(Boolean))];
  const pseudo = unique.map((t) => ({ videoId: `text:${t}`, title: t, channel: '' }));
  const byText = new Map(pseudo.map((p) => [p.title, p]));
  const score = await makeBaselineScorer({ videos: pseudo, phrases, tier: 'card', channels: {} });
  const memo = new Map();
  return (text, phrase) => {
    const t = clean(text);
    if (!t) return null;
    const key = `${t}\u0000${phrase}`;
    if (!memo.has(key)) {
      const p = byText.get(t);
      if (!p) throw new Error(`text was not prepared: ${t.slice(0, 60)}`);
      memo.set(key, score(p, phrase));
    }
    return memo.get(key);
  };
}

/** One upload as the text we embed for the channel profile. */
export const uploadText = (r, withDescription) =>
  withDescription && clean(r.description) ? `${clean(r.title)}. ${clean(r.description).slice(0, 300)}` : clean(r.title);

/** The feed-description text for the video itself (channelSelf), mirroring the baseline watch text without tags. */
export const selfText = (f) => (f.channelSelf && clean(f.channelSelf.description) ? `${clean(f.title)}. ${clean(f.channelSelf.description).slice(0, 300)}` : '');

/** All channel titles in one string (one embedding instead of n; the model truncates at 256 word pieces). */
export const concatText = (recent, n = 15) => recent.slice(0, n).map((r) => clean(r.title)).filter(Boolean).join('. ');

/**
 * Per-video raw material for a tier:
 *   base(phrase)                 the shipping baseline score for this tier's own texts
 *   uploads(phrase, withDesc)    per-upload baseline scores, most recent first (the video itself excluded)
 *   self(phrase)                 score of "title. own feed description" or null
 *   concat(phrase, n)            score of the n titles joined into one text
 *   channelName(phrase)          score of the bare channel name
 */
export async function buildFeatures({ videos, phrases, tier, channels }) {
  const fields = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
  const base = await makeBaselineScorer({ videos, phrases, tier, channels });
  const texts = [];
  for (const f of fields.values()) {
    const recent = f.channelRecent ?? [];
    for (const r of recent) texts.push(uploadText(r, false), uploadText(r, true));
    for (const n of [3, 5, 8, 15]) texts.push(concatText(recent, n));
    texts.push(selfText(f), f.channel, f.title);
  }
  const textScore = await makeTextScorer(texts, phrases);
  const memo = new Map();
  const cached = (key, fn) => { if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); };
  return {
    fields,
    textScore,
    base: (v, p) => base(v, p),
    uploads: (v, p, withDesc = false) => cached(`u${withDesc ? 1 : 0}\u0000${v.videoId}\u0000${p}`, () =>
      (fields.get(v.videoId).channelRecent ?? []).map((r) => textScore(uploadText(r, withDesc), p)).filter((x) => x !== null)),
    self: (v, p) => textScore(selfText(fields.get(v.videoId)), p),
    concat: (v, p, n = 15) => textScore(concatText(fields.get(v.videoId).channelRecent ?? [], n), p),
    channelName: (v, p) => textScore(fields.get(v.videoId).channel, p),
    titleOnly: (v, p) => textScore(fields.get(v.videoId).title, p),
  };
}

// ---- channel profile aggregations over per-upload scores (xs: most recent first) ----
export const meanOf = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
export const maxOf = (xs) => (xs.length ? Math.max(...xs) : null);
export const topK = (xs, k) => (xs.length ? meanOf([...xs].sort((a, b) => b - a).slice(0, k)) : null);
export const medianOf = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
/** Shrunk mean: (sum + m·prior) / (n + m): few uploads pull the profile towards "no evidence". */
export const shrunkMean = (xs, m = 0, prior = 0) => (xs.length ? (xs.reduce((a, b) => a + b, 0) + m * prior) / (xs.length + m) : null);
