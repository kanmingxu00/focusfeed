/**
 * A configurable re-implementation of the shipping scorer, used to test targeted fixes for the
 * error groups found by dump-errors.mjs. With the default options below and `reference` set to the
 * shipping reference corpus it reproduces eval/lib/baseline.mjs exactly, except for the anchors.
 *
 * Nothing here reads labels, sourceKind or split.
 */
import { baselineTexts } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, dot, embedAll, mean, stddev, centroid } from '../../lib/embed.mjs';

const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Deterministic background sample taken from the knowledge base: example title number `i mod n` of every topic. */
export function kbBackground(kb, perTopic = 1) {
  const out = [];
  kb.forEach((k, i) => { for (let j = 0; j < perTopic; j++) out.push(k.examples[(i + j) % k.examples.length]); });
  return out;
}

/** KB topics whose name or an alias is close to what the user typed, best first. */
export function matchKB(phrase, kb, { minSim = 0.7, maxTopics = 1, band = 0.1 } = {}) {
  const v = E(phrase);
  const scored = [];
  for (const k of kb) {
    let best = -1, via = '';
    for (const a of [k.name, ...k.aliases]) { const s = dot(v, E(a)); if (s > best) { best = s; via = a; } }
    if (best >= minSim) scored.push({ topic: k, sim: best, via });
  }
  scored.sort((a, b) => b.sim - a.sim);
  // keep the best match and any other match within `band` of it, at most maxTopics
  return scored.filter((m) => m.sim >= scored[0].sim - band).slice(0, maxTopics);
}

export const DEFAULTS = {
  anchors: 'kb',          // 'none' | 'kb' | a function phrase → string[] (e.g. the shipping lexicon)
  minSim: 0.7, maxTopics: 1, band: 0.1,
  useTerms: true, useExamples: true, useAliases: false,
  contrastWeight: 0.5,    // shipping value
  hintWeight: 0.6,        // shipping value
  combine: 'blend',       // 'blend' = max(name, h·term + (1−h)·name) | 'max' = max(name, term) | 'floor' = max(name, term − (1−h)·max(0, floor − name))
  topK: 1,                // term score = mean of the top-K term anchors
  watchText: 'baseline',  // 'baseline' = title. tags. description[0..300]
  rival: null,            // see makeScorerWith
};

export function makeScorerWith(options = {}) {
  const o = { ...DEFAULTS, ...options };
  return async function makeScorer({ videos, phrases, tier, channels, kb }) {
    const fieldsOf = new Map(videos.map((v) => [v.videoId, fieldsFor(v, tier, channels)]));
    const textsOf = new Map(videos.map((v) => {
      const f = fieldsOf.get(v.videoId);
      const texts = baselineTexts(f);
      if (o.channelText && clean(f.channel)) texts.push(clean(f.channel));
      return [v.videoId, texts];
    }));
    // channel prior: what the channel's other recent uploads look like (needs a "+channel" tier)
    const recentOf = new Map(videos.map((v) => {
      const f = fieldsOf.get(v.videoId);
      const recent = o.channelPrior && f.channelRecent ? f.channelRecent.slice(0, o.channelPrior.max ?? 15).map((r) => (clean(f.channel) ? `${clean(r.title)} — ${clean(f.channel)}` : clean(r.title))).filter(Boolean) : [];
      return [v.videoId, recent];
    }));
    const referenceTexts = o.reference ?? kbBackground(kb, o.bgPerTopic ?? 1);
    const kbTexts = kb.flatMap((k) => [k.name, ...k.aliases, ...k.terms, ...k.examples]);
    const lexTexts = typeof o.anchors === 'function' ? phrases.flatMap((p) => o.anchors(p, 'collect')) : [];
    await embedAll([...referenceTexts, ...phrases, ...kbTexts, ...lexTexts, ...[...textsOf.values()].flat(), ...[...recentOf.values()].flat()]);
    const reference = referenceTexts.map((t) => E(t));

    const models = new Map(phrases.map((phrase) => {
      let termTexts = [], matches = [];
      if (typeof o.anchors === 'function') termTexts = o.anchors(phrase);
      const useKB = o.anchors === 'kb' || (o.kbFallback && termTexts.length === 0) || o.kbAlso;
      if (useKB || o.posScale || o.aliasesAsName) {
        matches = matchKB(phrase, kb, o);
        for (const m of matches) {
          if (o.calibrateOnly || !useKB) continue;
          if (o.useAliases) termTexts.push(m.topic.name, ...m.topic.aliases);
          if (o.useTerms) termTexts.push(...m.topic.terms.slice(0, o.maxTerms ?? 99));
          if (o.useExamples) termTexts.push(...m.topic.examples.slice(0, o.maxExamples ?? 99));
        }
      }
      // canonicalisation: the matched KB topic's name and aliases count as other ways of typing the same topic
      let nameTexts = [];
      if (o.aliasesAsName) for (const m of matches) if (m.sim >= (o.aliasMinSim ?? o.minSim)) nameTexts.push(m.topic.name, ...m.topic.aliases);
      nameTexts = [...new Set(nameTexts)].filter((t) => t.toLowerCase() !== phrase.toLowerCase());
      termTexts = [...new Set(termTexts)].filter((t) => t.toLowerCase() !== phrase.toLowerCase() && !nameTexts.includes(t));
      const onTopic = new Array(reference.length).fill(false);
      let anchorList = [{ text: phrase, kind: 'name' }, ...nameTexts.map((t) => ({ text: t, kind: 'name' })), ...termTexts.map((t) => ({ text: t, kind: 'term' }))];
      // profile: replace the individual term anchors by ONE vector, the centroid of all of them (robust to a
      // single anchor that happens to share a word with an unrelated title)
      if (o.profile && termTexts.length > 0) {
        const members = [...(o.profile.withName ? [phrase] : []), ...termTexts];
        const profile = { text: `profile(${matches.map((m) => m.topic.name).join('+') || 'lexicon'})`, kind: 'term', vector: centroid(members.map(E)) };
        anchorList = [{ text: phrase, kind: 'name' }, ...nameTexts.map((t) => ({ text: t, kind: 'name' })), profile, ...(o.profile.keepTerms ? termTexts.map((t) => ({ text: t, kind: 'term' })) : [])];
      }
      const anchors = anchorList.map(({ text, kind, vector: given }) => {
        const vector = given ?? E(text);
        const sims = reference.map((r) => dot(vector, r));
        const mu = mean(sims);
        const sigma = Math.max(stddev(sims, mu), 0.03);
        sims.forEach((s, i) => { if ((s - mu) / sigma >= 2) onTopic[i] = true; });
        return { kind, text, vector, mean: mu, std: sigma };
      });
      return [phrase, { anchors, background: reference.filter((_, i) => !onTopic[i]), matches }];
    }));
    // Optional topic-level re-normalisation: express the combined score as a z-score of the same
    // combined score over the background titles, so that topics with many anchors (whose max is
    // naturally higher) stay comparable with topics that only have their name.
    if (o.renorm) {
      for (const model of models.values()) {
        const raw = reference.map((r) => explain(r, model, true).score);
        if (o.renorm === 'robust') {
          const sorted = [...raw].sort((a, b) => a - b);
          const q = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
          model.norm = { mu: q(0.5), sigma: Math.max((q(0.8413) - q(0.5)), 1e-6) };
        } else {
          const mu = mean(raw);
          model.norm = { mu, sigma: Math.max(stddev(raw, mu), 1e-6) };
        }
      }
    }

    // Optional positive-side calibration. The z-score says how far a video is from the background;
    // it does not say how far a real member of the topic is expected to be. The matched KB topic's
    // example titles act as pseudo-positives: score each one (leaving itself out of the anchors),
    // take a typical value, and express every score as a fraction of it.
    if (o.posScale) {
      const stat = (xs) => { const srt = [...xs].sort((a, b) => a - b); return srt[Math.min(srt.length - 1, Math.floor((o.posScale.q ?? 0.5) * srt.length))]; };
      const typical = (model) => {
        const texts = model.matches.flatMap((m) => m.topic.examples);
        if (texts.length === 0) return null;
        return stat(texts.map((t) => explain(E(t), model, true, t).score));
      };
      const known = [];
      for (const model of models.values()) { const t = typical(model); model.posRaw = t; if (t !== null) known.push(t); }
      const fallback = o.posScale.fallback ?? stat(known);
      const floor = o.posScale.floor ?? 1;
      const power = o.posScale.power ?? 1;
      for (const model of models.values()) model.pos = Math.max(floor, model.posRaw ?? fallback) ** power;
    }

    function explain(vector, model, noContrast = false, skip = null) {
      let nearest = -1;
      if (o.contrastWeight > 0 && !noContrast) for (const b of model.background) { const s = dot(vector, b); if (s > nearest) nearest = s; }
      let name = -Infinity;
      const terms = [];
      for (const a of model.anchors) {
        if (skip !== null && a.text === skip) continue;
        const sim = dot(vector, a.vector);
        const score = o.space === 'raw' ? sim : (sim - a.mean) / a.std - (o.contrastWeight * Math.max(0, nearest - sim)) / a.std;
        if (a.kind === 'name') name = Math.max(name, score);
        else terms.push({ score, text: a.text });
      }
      const fin = (x) => { const z = model.norm ? (x - model.norm.mu) / model.norm.sigma : x; return model.pos ? z / model.pos : z; };
      if (terms.length === 0) return { score: fin(name), name, term: null, via: null };
      terms.sort((a, b) => b.score - a.score);
      const k = Math.min(o.topK, terms.length);
      const term = mean(terms.slice(0, k).map((t) => t.score));
      let score;
      if (o.combine === 'max') score = Math.max(name, term);
      else if (o.combine === 'mean') score = o.hintWeight * term + (1 - o.hintWeight) * name;
      else score = Math.max(name, o.hintWeight * term + (1 - o.hintWeight) * name);
      return { score: fin(score), name, term, via: score > name ? terms[0].text : null };
    }

    const channelMemo = new Map();
    const scorer = (video, phrase) => {
      const model = models.get(phrase);
      let best = -Infinity;
      const per = textsOf.get(video.videoId).map((t) => explain(E(t), model).score);
      if (per.length >= 2 && o.meta === 'bounded') best = Math.max(per[0], Math.min(per[1], per[0] + o.metaDelta));
      else if (per.length >= 2 && o.meta === 'mean') best = Math.max(per[0], (per[0] + per[1]) / 2);
      else if (per.length >= 2 && o.meta === 'avg') best = (per[0] + per[1]) / 2;
      else best = Math.max(...per);
      const recent = recentOf.get(video.videoId);
      if (o.channelPrior && recent.length >= (o.channelPrior.min ?? 5)) {
        // the channel's typical score for this topic: the median over its other recent uploads
        const key = `${recent[0]}\u0000${recent.length}\u0000${phrase}`;
        if (!channelMemo.has(key)) {
          const ss = recent.map((t) => explain(E(t), model).score).sort((a, b) => a - b);
          channelMemo.set(key, ss[Math.floor(ss.length * (o.channelPrior.q ?? 0.5))]);
        }
        const w = o.channelPrior.weight ?? 0.5;
        best = Math.max(best, (1 - w) * best + w * channelMemo.get(key));
      }
      return best;
    };
    scorer.explain = (video, phrase) => textsOf.get(video.videoId).map((t) => ({ text: t, ...explain(E(t), models.get(phrase)) }));
    scorer.models = models;
    return scorer;
  };
}
