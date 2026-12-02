// Single-field replacement attack, shared by the stress and ablation scripts (measurement only).
// One field of an off-topic video is replaced by the same field of a genuinely on-topic video; we count how many
// correctly hidden (video, topic phrasing) pairs become shown at the rule's own threshold.
import { data } from './evalx.mjs';

export const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

export function attack(r, B, tau, fields) {
  const flips = Object.fromEntries(fields.map((f) => [f, 0])), tried = Object.fromEntries(fields.map((f) => [f, 0]));
  for (const topic of data.topics) {
    const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes');
    const donorsOf = Object.fromEntries(fields.map((f) => [f, pos.filter((d) => B.pieces(d)[f])]));
    for (const v of data.videos) {
      if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue;
      for (const phrase of topic.phrasings) {
        const ev = B.evidence(v, phrase);
        if (r(ev) >= tau) continue;
        for (const f of fields) {
          const donors = donorsOf[f];
          if (!donors.length) continue;
          tried[f]++;
          if (r({ ...ev, [f]: B.evidence(donors[hash(v.videoId + topic.key + f) % donors.length], phrase)[f] }) >= tau) flips[f]++;
        }
      }
    }
  }
  const rates = Object.fromEntries(fields.map((f) => [f, tried[f] ? flips[f] / tried[f] : 0]));
  return { rates, worst: Math.max(...Object.values(rates)) };
}
