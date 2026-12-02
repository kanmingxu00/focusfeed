// Robustness stress tests (measurement only; labels are used to BUILD the attacks, never inside a rule).
//  1. spam: give every off-topic video the tags (or the first description chunk) of a genuinely on-topic video
//     and count how many off-topic videos now cross the rule's own threshold. A single noisy field must not create a match.
//  2. missing: delete fields from half of the videos, keep the threshold, and see whether quality holds
//     (scores of videos with and without a field must stay comparable under the one global threshold).
import { REFERENCE_CORPUS } from '../../../src/engine/reference-corpus.ts';
import { scoreAgainst } from '../../lib/baseline.mjs';
import { fieldsFor } from '../../lib/data.mjs';
import { E, embedAll } from '../../lib/embed.mjs';
import { prf } from '../../lib/metrics.mjs';
import { evidenceFor, summarize, tasksFor, p1, data } from './evalx.mjs';
import { avg, clean, max, topk } from './lib.mjs';

const tier = 'watch';
const B = await evidenceFor(tier);
const fsc = (ev, f) => (ev[f]?.length ? max(ev[f]) : null);
const byField = (beta, cap = Infinity) => (ev) => { const t = ev.title[0]; let b = 0; for (const [f, w] of Object.entries(beta)) { const s = fsc(ev, f); if (s !== null && s > t) b += w * (s - t); } return t + Math.min(cap, b); };
const byRank = (fields, a, cap = Infinity) => (ev) => { const t = ev.title[0]; const g = fields.map((f) => fsc(ev, f)).filter((s) => s !== null && s > t).map((s) => s - t).sort((x, y) => y - x); let b = 0; for (let i = 0; i < Math.min(a.length, g.length); i++) b += a[i] * g[i]; return t + Math.min(cap, b); };
const F = ['desc', 'tags', 'chapters', 'hashtags'];
const allOf = (ev, fields) => [ev.title[0], ...fields.map((f) => fsc(ev, f)).filter((s) => s !== null)];
export const CANDIDATES = {
  'baseline max(title, comp)': (ev) => Math.max(ev.title[0], ev.comp?.[0] ?? -Infinity),
  'comp β=.85': byField({ comp: 0.85 }),
  'comp β=.5': byField({ comp: 0.5 }),
  'max over bare fields': (ev) => Math.max(...allOf(ev, F)),
  'mean over bare fields': (ev) => avg(allOf(ev, F)),
  'top-3 mean over bare fields': (ev) => avg(topk(allOf(ev, F), 3)),
  'second best over bare fields': (ev) => { const xs = allOf(ev, F); return xs.length > 1 ? topk(xs, 2)[1] : xs[0]; },
  'fieldW tags .5 desc .25 chapters .15': byField({ tags: 0.5, desc: 0.25, chapters: 0.15 }),
  'fieldW equal .3': byField({ tags: 0.3, desc: 0.3, chapters: 0.3 }),
  'rankW [.5,.3,.2]': byRank(F, [0.5, 0.3, 0.2]),
  'rankW [.5,.3,.2] cap 3': byRank(F, [0.5, 0.3, 0.2], 3),
  'rankW [.4,.3,.2,.1]': byRank(F, [0.4, 0.3, 0.2, 0.1]),
  'rankW thirds': byRank(F, [0.34, 0.33, 0.33]),
  'fieldW comp .4 tags .4 desc .1 chap .1': byField({ comp: 0.4, tags: 0.4, desc: 0.1, chapters: 0.1 }),
};

if (process.argv[1].endsWith('stress.mjs')) {
  const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
  const fields = new Map(data.videos.map((v) => [v.videoId, fieldsFor(v, tier, data.channels)]));
  const tagStr = (f) => (f.tags ?? []).map(clean).filter(Boolean).slice(0, 12).join(', ');
  // attacks: per (video, topic) one donor (a positive video of that topic, chosen by hash)
  const attacks = [];
  for (const topic of data.topics) {
    const donorsT = data.videos.filter((v) => v.labels?.[topic.key] === 'yes' && tagStr(fields.get(v.videoId)));
    const donorsD = data.videos.filter((v) => v.labels?.[topic.key] === 'yes' && clean(fields.get(v.videoId).description));
    for (const v of data.videos) {
      if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue;
      const f = fields.get(v.videoId), title = clean(f.title);
      const dT = fields.get(donorsT[hash(v.videoId + topic.key) % donorsT.length].videoId), dD = fields.get(donorsD[hash(v.videoId + topic.key + 'd') % donorsD.length].videoId);
      const tags = tagStr(dT), desc = clean(dD.description).slice(0, 300);
      attacks.push({ v, topic, tags, desc,
        compTags: `${title}. ${[tags, clean(f.description).slice(0, 300)].filter(Boolean).join('. ')}`,
        compDesc: `${title}. ${[tagStr(f), desc].filter(Boolean).join('. ')}` });
    }
  }
  await embedAll(attacks.flatMap((a) => [a.tags, a.desc, a.compTags, a.compDesc]));
  const sc = (text, phrase) => scoreAgainst(E(text), B.models.get(phrase));

  console.log(`\n=== stress tests (${tier}) ===`);
  console.log(`${'rule'.padEnd(40)}  mAP  cvAll | spam flips: tags  desc | among weak titles: tags  desc | half-missing: cvAll  F1@sameTau  recall(missing)/recall(full)`);
  for (const [name, rule] of Object.entries(CANDIDATES)) {
    const S = (v, p) => rule(B.evidence(v, p));
    const s = summarize(tasksFor(S));
    const tauTitle = 2.67;
    let n = 0, flipT = 0, flipD = 0, nWeak = 0, weakT = 0, weakD = 0;
    for (const a of attacks) for (const phrase of a.topic.phrasings) {
      const ev = B.evidence(a.v, phrase);
      if (rule(ev) >= s.tau) continue; // already (wrongly) shown: not a flip
      const evT = { ...ev, tags: [sc(a.tags, phrase)], comp: [sc(a.compTags, phrase)] };
      const evD = { ...ev, desc: [sc(a.desc, phrase), ...(ev.desc ?? []).slice(1)], comp: [sc(a.compDesc, phrase)] };
      const weak = ev.title[0] < tauTitle - 1.5;
      n++; if (weak) nWeak++;
      if (rule(evT) >= s.tau) { flipT++; if (weak) weakT++; }
      if (rule(evD) >= s.tau) { flipD++; if (weak) weakD++; }
    }
    // missing-field test: half of the videos lose tags, chapters, hashtags and the composite's extras (become description-only), threshold unchanged
    const stripped = (v) => hash(v.videoId) % 2 === 0;
    const strip = (ev) => { const { tags, chapters, hashtags, comp, ...rest } = ev; return rest; };
    const S2 = (v, p) => rule(stripped(v) ? strip(B.evidence(v, p)) : B.evidence(v, p));
    const t2 = tasksFor(S2), s2 = summarize(t2);
    const f1Same = avg(t2.map((t) => prf(t.scores, t.labels, s.tau).f1));
    let tpM = 0, pM = 0, tpF = 0, pF = 0;
    for (const t of t2) t.videos.forEach((v, i) => { if (!t.labels[i]) return; if (stripped(v)) { pM++; if (t.scores[i] >= s.tau) tpM++; } else { pF++; if (t.scores[i] >= s.tau) tpF++; } });
    console.log(`${name.padEnd(40)} ${p1(s.mAP)} ${p1(s.cvAll)} | ${p1(flipT / n).padStart(16)} ${p1(flipD / n)} | ${p1(weakT / nWeak).padStart(22)} ${p1(weakD / nWeak)} | ${p1(s2.cvAll).padStart(19)} ${p1(f1Same).padStart(11)}  ${p1(tpM / pM)} / ${p1(tpF / pF)}`);
  }
}
