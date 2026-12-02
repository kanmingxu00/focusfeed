// (1) dead zone + merged tags/hashtags combined: accuracy, attack, cascade at the card threshold.
// (2) individual decisions read by hand.
import { data, EV, REPORTED, evidence, fuse, tasksFor, summarize, f1At, officialTier, p1, avg } from './vlib.mjs';

const mergeTH = (ev) => { const e = { ...ev }; const th = [...(e.tags ?? []), ...(e.hashtags ?? [])]; delete e.tags; delete e.hashtags; if (th.length) e.tags = [Math.max(...th)]; return e; };
const dz = (m, merge) => (ev) => { const f = fuse(merge ? mergeTH(ev) : ev, { ...REPORTED, K: 99 }); const gaps = f.all.map((v) => Math.max(0, v.s - f.title - m)).sort((a, b) => b - a).slice(0, 3); return f.title + gaps.reduce((a, b) => a + b, 0) / 3; };
const RULES = { recommended: dz(0, false), 'merged': dz(0, true), 'merged + dead zone 0.25': dz(0.25, true), 'merged + dead zone 0.5': dz(0.5, true), 'merged + dead zone 0.75': dz(0.75, true), 'merged + dead zone 1.0': dz(1, true) };
const TIERS = ['card', 'watch', 'watch+comments', 'watch+channel', 'watch+transcript', 'watch+all'];
console.log('rule | per tier: mAP ownτ ownF1 → F1@2.67 | cvAll(watch, w+all)');
for (const [name, r] of Object.entries(RULES)) {
  const cells = [], cv = [];
  for (const tier of TIERS) { const t = tasksFor((v, p) => r(evidence(v, p, tier))); const s = summarize(t); cells.push(`${tier.replace('watch+', 'w+')}: ${p1(s.mAP)} τ${s.tau.toFixed(2)} ${p1(s.macroF1)}→${p1(f1At(t, 2.67))}`); if (tier === 'watch' || tier === 'watch+all') cv.push(p1(s.cvAll)); }
  console.log(`${name.padEnd(24)} ${cells.join(' | ')} | cvAll ${cv.join(' / ')}`);
}
console.log('\npersonas (official):');
for (const name of ['recommended', 'merged + dead zone 0.5']) for (const tier of ['watch', 'watch+all']) {
  const o = await officialTier((v, p) => RULES[name](evidence(v, p, tier)));
  console.log(`${name.padEnd(24)} ${tier.padEnd(10)} mAP ${p1(o.mAP)} macroF1 ${p1(o.macroF1)} cv ${p1(o.cvMacroF1)} | acc ${p1(o.persona.accuracy)} shown ${p1(o.persona.wronglyShown)} hidden ${p1(o.persona.wronglyHidden)} | A ${p1(o.halfA.acc)} B ${p1(o.halfB.acc)}`);
}
console.log('\ncascade at the card threshold 2.67 (watch score; watch+all score when within ±band):');
for (const name of ['recommended', 'merged + dead zone 0.5']) for (const band of [0, 0.5, 1, 99]) {
  const r = RULES[name]; const sc = (v, p) => { const w = r(evidence(v, p, 'watch')); return Math.abs(w - 2.67) <= band ? r(evidence(v, p, 'watch+all')) : w; };
  const t = tasksFor(sc); let hit = 0, n = 0; const vids = new Set();
  for (const v of data.videos) for (const p of EV.evalPhrases) { n++; if (Math.abs(r(evidence(v, p, 'watch')) - 2.67) <= band) { hit++; vids.add(v.videoId); } }
  console.log(`${name.padEnd(24)} band ±${band}: F1@2.67 ${p1(f1At(t, 2.67))} mAP ${p1(summarize(t).mAP)} | fetches for ${p1(hit / n)}% of pairs`);
}
console.log('\nattack (all donors, own τ):');
const SETS = { desc: ['desc'], tags: ['tags'], comments: ['comments'], 'tags+hashtags': ['tags', 'hashtags'], 'tags+desc': ['tags', 'desc'] };
for (const tier of ['watch', 'watch+all']) for (const name of ['recommended', 'merged + dead zone 0.5']) {
  const r = RULES[name]; const names = Object.keys(SETS).filter((k) => tier === 'watch+all' || k !== 'comments');
  const tau = summarize(tasksFor((v, p) => r(evidence(v, p, tier)))).tau; const fl = {}, tr = {};
  for (const topic of data.topics) { const pos = data.videos.filter((v) => v.labels?.[topic.key] === 'yes'); for (const phrase of topic.phrasings) { const de = pos.map((d) => evidence(d, phrase, tier)); for (const v of data.videos) { if ((v.labels?.[topic.key] ?? 'no') !== 'no') continue; const ev = evidence(v, phrase, tier); if (r(ev) >= tau) continue; for (const n of names) for (const d of de) { if (!SETS[n].every((f) => d[f]?.length)) continue; tr[n] = (tr[n] ?? 0) + 1; const sw = { ...ev }; for (const f of SETS[n]) sw[f] = d[f]; if (r(sw) >= tau) fl[n] = (fl[n] ?? 0) + 1; } } } }
  console.log(`${tier.padEnd(10)} ${name.padEnd(24)} τ ${tau.toFixed(2)} | ${names.map((n) => `${n} ${p1((fl[n] ?? 0) / tr[n])}`).join('  ')}`);
}

console.log('\n=== decisions by hand (recommended rule, first phrasing) ===');
const label = (f) => `${f.score.toFixed(2)} = title ${f.title.toFixed(2)}${f.votes.map((v) => ` + ${v.field} +${v.bonus.toFixed(2)}`).join('')}`;
const short = (s, n = 110) => (s.length > n ? s.slice(0, n) + '…' : s);
const show = (v, topic, tier) => {
  const phrase = topic.phrasings[0]; const ev = evidence(v, phrase, tier); const f = fuse(ev, REPORTED);
  const base = Math.max(ev.title[0], ...(ev.comp ?? []));
  console.log(`\n[${v.labels?.[topic.key] ?? 'no'}] "${v.title}" (${v.channel}) × "${phrase}" @ ${tier}: ${label(f)} | baseline ${base.toFixed(2)}`);
  const tx = EV.videos[v.videoId];
  for (const vt of f.votes) { const xs = ev[vt.field]; const i = xs.indexOf(Math.max(...xs)); console.log(`     ${vt.field} (raw ${vt.raw.toFixed(2)} → ${vt.s.toFixed(2)}): ${short(tx[vt.field][i])}`); }
};
const find = (q) => data.videos.find((v) => v.title.includes(q));
const T = Object.fromEntries(data.topics.map((t) => [t.key, t]));
for (const [q, key, tier] of [['Rust in 100 Seconds', 'programming', 'watch'], ['Rust in 100 Seconds', 'programming', 'watch+all'], ['This Comeback Should Have Been Impossible', 'basketball', 'watch'], ['Basic Chinese Words Flashcards', 'learn-spanish', 'watch+all'], ['XRP WILL CHANGE HISTORY', 'personal-finance', 'watch'], ['Spicy Challenge', 'cooking', 'watch+all']]) { const v = find(q); if (v) show(v, T[key], tier); else console.log('not found', q); }
// the decisions that differ from the baseline at each rule's own threshold, sampled deterministically
for (const tier of ['watch', 'watch+all']) {
  const tauR = summarize(tasksFor((v, p) => fuse(evidence(v, p, tier), REPORTED).score)).tau, tauB = 2.80;
  const diff = [];
  for (const topic of data.topics) for (const v of data.videos) { const lab = v.labels?.[topic.key] ?? 'no'; if (lab === 'borderline') continue; const ev = evidence(v, topic.phrasings[0], tier); const r = fuse(ev, REPORTED).score >= tauR, b = Math.max(ev.title[0], ...(ev.comp ?? [])) >= tauB; if (r !== b) diff.push({ v, topic, lab, r }); }
  const good = diff.filter((d) => (d.lab === 'yes') === d.r).length;
  console.log(`\n--- ${tier}: ${diff.length} first-phrasing decisions differ from the baseline; ${good} corrected, ${diff.length - good} broken`);
  const by = (pred) => diff.filter(pred);
  console.log(`    newly shown on-topic ${by((d) => d.r && d.lab === 'yes').length}, newly shown off-topic ${by((d) => d.r && d.lab === 'no').length}, newly hidden on-topic ${by((d) => !d.r && d.lab === 'yes').length}, newly hidden off-topic ${by((d) => !d.r && d.lab === 'no').length}`);
  const pickSome = [...by((d) => d.r && d.lab === 'no').slice(0, 3), ...by((d) => !d.r && d.lab === 'yes').slice(0, 2)];
  for (const d of pickSome) show(d.v, d.topic, tier);
}
