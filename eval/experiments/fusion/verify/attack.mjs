// Independent re-implementation of the field-replacement attack (labels build the attack; no rule sees them).
// One, two or three fields of a correctly hidden off-topic video are replaced by the same fields of a real on-topic video.
// Fused rules: averaged over EVERY donor. Baseline: the composite text is re-embedded, one donor per (video, topic).
import { makeBaselineScorer } from '../../../lib/baseline.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { data, REPORTED, evidence, fuse, baselineScore, tasksFor, summarize, p1, avg, agg } from './vlib.mjs';

const SETS = { desc: ['desc'], tags: ['tags'], chapters: ['chapters'], hashtags: ['hashtags'], comments: ['comments'], channel: ['channel'], transcript: ['transcript'], 'tags+hashtags': ['tags', 'hashtags'], 'tags+desc': ['tags', 'desc'], 'tags+desc+hashtags': ['tags', 'desc', 'hashtags'] };
const top = (cfg) => (ev) => fuse(ev, cfg).score;
const maxAll = (ev) => Math.max(ev.title[0], ...Object.entries(REPORTED.sources).filter(([f]) => ev[f]?.length).map(([f]) => Math.max(...ev[f])));
const top3mean = (ev) => { const xs = [ev.title[0], ...fuse(ev, { ...REPORTED, K: 99 }).all.map((v) => v.s)].sort((a, b) => b - a).slice(0, 3); return avg(xs); };
const RULES = {
  'recommended K=3': top(REPORTED),
  'K=2': top({ ...REPORTED, K: 2 }),
  'K=4': top({ ...REPORTED, K: 4 }),
  'raw K=3': top({ ...REPORTED, nulls: null }),
  'max over title + sources': maxAll,
};
for (const tier of ['watch', 'watch+all']) {
  console.log(`\n=== ${tier}: % of correctly hidden off-topic pairs that become shown (own threshold; all donors) ===`);
  const names = Object.keys(SETS).filter((k) => tier === 'watch+all' || !['comments', 'channel', 'transcript'].includes(k));
  console.log(`${'rule'.padEnd(26)} τ    | ${names.map((n) => n.slice(0, 12).padStart(12)).join(' ')}`);
  for (const [name, r] of Object.entries(RULES)) {
    const tau = summarize(tasksFor((v, p) => r(evidence(v, p, tier)))).tau;
    const flips = Object.fromEntries(names.map((n) => [n, 0])), tried = Object.fromEntries(names.map((n) => [n, 0]));
    for (const topic of data.topics) {
      const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes');
      for (const phrase of topic.phrasings) {
        const donorEv = pos.map((d) => evidence(d, phrase, tier));
        for (const v of data.videos) {
          if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue;
          const ev = evidence(v, phrase, tier);
          if (r(ev) >= tau) continue;
          for (const n of names) for (const de of donorEv) {
            if (!SETS[n].every((f) => de[f]?.length)) continue;
            tried[n]++;
            const sw = { ...ev }; for (const f of SETS[n]) sw[f] = de[f];
            if (r(sw) >= tau) flips[n]++;
          }
        }
      }
    }
    console.log(`${name.padEnd(26)} ${tau.toFixed(2)} | ${names.map((n) => p1(flips[n] / tried[n]).padStart(12)).join(' ')}`);
  }
}

// Baseline composite: re-embed "title. tags. description[0..300]" with the donor's tags / description / both.
{
  const tier = 'watch';
  const tau = summarize(tasksFor(baselineScore(tier))).tau;
  const fakes = [], jobs = [];
  data.topics.forEach((topic, ti) => {
    const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes').map((v) => fieldsFor(v, tier, data.channels));
    const withTags = pos.filter((f) => f.tags.length), withDesc = pos.filter((f) => f.description.trim());
    const both = pos.filter((f) => f.tags.length && f.description.trim());
    data.videos.forEach((v, vi) => {
      if ((v.labels?.[topic.key] ?? 'no') !== 'no') return;
      const f = fieldsFor(v, tier, data.channels);
      const mk = (kind, patch) => { const id = `atk:${topic.key}:${v.videoId}:${kind}`; fakes.push({ videoId: id, title: f.title, channel: f.channel, tags: f.tags, description: f.description, ...patch }); return id; };
      const dT = withTags[(vi + ti) % withTags.length], dD = withDesc[(vi + ti) % withDesc.length], dB = both[(vi + ti) % both.length];
      jobs.push({ topic, v, ids: { tags: mk('tags', { tags: dT.tags }), desc: mk('desc', { description: dD.description }), 'tags+desc': mk('both', { tags: dB.tags, description: dB.description }) } });
    });
  });
  const phrases = [...new Set(data.topics.flatMap((t) => t.phrasings))];
  const atk = await makeBaselineScorer({ videos: fakes, phrases, tier, channels: {} });
  const orig = await makeBaselineScorer({ videos: data.videos, phrases, tier, channels: data.channels });
  const byId = new Map(fakes.map((f) => [f.videoId, f]));
  const flips = { tags: 0, desc: 0, 'tags+desc': 0 }; let tried = 0;
  for (const { topic, v, ids } of jobs) for (const phrase of topic.phrasings) {
    if (orig(v, phrase) >= tau) continue;
    tried++;
    for (const k of Object.keys(flips)) if (atk(byId.get(ids[k]), phrase) >= tau) flips[k]++;
  }
  console.log(`\n=== baseline composite (watch, τ ${tau.toFixed(2)}, one donor per pair, ${tried} hidden pairs) ===`);
  console.log(Object.entries(flips).map(([k, n]) => `${k}: ${p1(n / tried)}`).join('   '));
}
