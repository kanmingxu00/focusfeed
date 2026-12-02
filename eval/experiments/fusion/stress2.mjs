// Single-field replacement attack: one field of an off-topic video is replaced by the same field of a genuinely
// on-topic video (labels build the attack; rules never see them). Reported: % of correctly hidden off-topic
// (video, topic phrasing) pairs that become shown at the rule's own threshold. Lower is better.
// Also: the missing-field test (half of the videos lose every supporting field except the description).
import { prf } from '../../lib/metrics.mjs';
import { summarize, tasksFor, p1, data, phrases } from './evalx.mjs';
import { buildEvidence, avg } from './lib.mjs';
import { rule, fieldValues } from './fuse.mjs';

const tier = process.argv[2] ?? 'watch+all';
const B = await buildEvidence({ videos: data.videos, phrases, tier, channels: data.channels });
const W = (K) => Array(K).fill(1 / K);
const FIELDS = { desc: 'max', tags: 'first', chapters: 'first', hashtags: 'first', comments: 'top3', channel: 'top3', transcript: 'top2' };
const maxFields = Object.fromEntries(Object.keys(FIELDS).map((f) => [f, ['desc', 'comments', 'channel', 'transcript'].includes(f) ? 'max' : 'first']));
const present = (ev) => Object.keys(FIELDS).filter((f) => ev[f]?.length);
const RULES = {
  'max over all fields': rule({ fields: maxFields, weights: [1], norm: 'none' }),
  'mean over title + fields (null-matched)': (ev) => avg([ev.title[0], ...fieldValues(ev, { fields: FIELDS, norm: 'scale' }).map((x) => x.value)]),
  'votes K=1 (= max), null-matched': rule({ fields: FIELDS, weights: W(1), norm: 'scale' }),
  'votes K=2, null-matched': rule({ fields: FIELDS, weights: W(2), norm: 'scale' }),
  'votes K=3, raw': rule({ fields: FIELDS, weights: W(3), norm: 'none' }),
  'votes K=3, null-matched (FINAL)': rule({ fields: FIELDS, weights: W(3), norm: 'scale' }),
  'votes K=3, null-matched, cap 3': rule({ fields: FIELDS, weights: W(3), norm: 'scale', cap: 3 }),
  'votes [.5,.3,.2], null-matched': rule({ fields: FIELDS, weights: [0.5, 0.3, 0.2], norm: 'scale' }),
  'votes K=4, null-matched': rule({ fields: FIELDS, weights: W(4), norm: 'scale' }),
};
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const ATTACK = Object.keys(FIELDS).filter((f) => data.videos.some((v) => B.pieces(v)[f]));
console.log(`\n=== single-field replacement attack (${tier}) — % of hidden off-topic pairs that flip to shown ===`);
console.log(`${'rule'.padEnd(40)}  mAP cvAll | ${ATTACK.map((f) => f.slice(0, 8).padStart(8)).join(' ')} |  worst | 3 spam comments | half-missing: F1@sameTau (full F1)`);
for (const [name, r] of Object.entries(RULES)) {
  const S = (v, p) => r(B.evidence(v, p));
  const s = summarize(tasksFor(S));
  const flips = Object.fromEntries(ATTACK.map((f) => [f, 0])), tried = Object.fromEntries(ATTACK.map((f) => [f, 0])); let n = 0, spamC = 0;
  for (const topic of data.topics) {
    const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes');
    for (const v of data.videos) {
      if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue;
      for (const phrase of topic.phrasings) {
        const ev = B.evidence(v, phrase);
        if (r(ev) >= s.tau) continue;
        n++;
        for (const f of ATTACK) {
          const donors = pos.filter((d) => B.pieces(d)[f]);
          if (!donors.length) continue;
          tried[f]++;
          const donor = donors[hash(v.videoId + topic.key + f) % donors.length];
          if (r({ ...ev, [f]: B.evidence(donor, phrase)[f] }) >= s.tau) flips[f]++;
        }
        if (ATTACK.includes('comments')) {
          const donors = pos.filter((d) => B.pieces(d).comments);
          const donor = donors[hash(v.videoId + topic.key + 'c3') % donors.length];
          const best3 = [...B.evidence(donor, phrase).comments].sort((a, b) => b - a).slice(0, 3);
          if (r({ ...ev, comments: [...(ev.comments ?? []), ...best3] }) >= s.tau) spamC++;
        }
      }
    }
  }
  const stripped = (v) => hash(v.videoId) % 2 === 0;
  const strip = (ev) => ({ title: ev.title, desc: ev.desc });
  const t2 = tasksFor((v, p) => r(stripped(v) ? strip(B.evidence(v, p)) : B.evidence(v, p)));
  const f1Same = avg(t2.map((t) => prf(t.scores, t.labels, s.tau).f1));
  const rates = ATTACK.map((f) => flips[f] / tried[f]);
  console.log(`${name.padEnd(40)} ${p1(s.mAP)} ${p1(s.cvAll)} | ${rates.map((x) => p1(x).padStart(8)).join(' ')} | ${p1(Math.max(...rates)).padStart(6)} | ${p1(spamC / n).padStart(15)} | ${p1(f1Same)} (${p1(s.macroF1)})`);
}
