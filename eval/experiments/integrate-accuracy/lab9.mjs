// Lab 9: one threshold for topics with and without terms — known / unknown / half-unknown regimes.
import { BASE_P, evalTier, merge } from './pipe.mjs';
import { devData, f1 } from './evalkit.mjs';
import { withoutTopics as wt } from './unknown.mjs';
import { kbIndex as _ki, kbLookup as _kl, lexiconLookup as _ll } from './core.mjs';
const withoutTopics = (kb, topics) => wt(kb, topics, { lexicon: (p, lex) => _ll(p, lex)?.entry ?? null, kb: (p, k) => _kl(p, k, _ki(k))?.entry ?? null });

const data = devData();
const TIERS = ['card', 'card+channel', 'watch', 'watch+transcript'];
const all = await withoutTopics(data.kb, data.topics);
console.log('removed for the all-unknown regime:', JSON.stringify(all.removed));
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const halves = [];
for (let i = 0; i < 6; i++) { const idx = data.topics.map((_, j) => j).sort(() => rnd() - 0.5).slice(0, 6); halves.push(data.topics.filter((_, j) => idx.includes(j))); }
const regimes = [['known', null], ['unknown', all], ...await Promise.all(halves.map(async (h, i) => [`half${i}`, await withoutTopics(data.kb, h)]))];

const configs = [];
for (const [lp, kp] of [[0, 0], [0, 0.03], [0.02, 0.05], [0.03, 0.06], [0.04, 0.08]]) for (const tau of [3.2, 3.3, 3.4, 3.5, 3.6, 3.7]) configs.push({ lp, kp, tau });
console.log('config'.padEnd(26) + ['known', 'unknown', 'half-unknown (6 draws)', 'mean of 3'].map((x) => x.padEnd(24)).join(' | ') + '   [mean F1@τ over 4 tiers, Σ persona errors]');
for (const { lp, kp, tau } of configs) {
  const P = merge(BASE_P, { tau, channel: { offset: 0.5 }, transcript: { neutral: tau - 0.2, below: 0.5, above: 0.5 } });
  const res = {};
  for (const [name, reg] of regimes) {
    let F = 0, errs = 0;
    for (const tier of TIERS) {
      const st = { lexiconTermPenalty: lp, kbTermPenalty: kp, ...(reg ? { lexicon: reg.lexicon } : {}) };
      const r = await evalTier(tier, st, P, { kb: reg ? reg.kb : data.kb, tag: name });
      F += r.fixedF1 / TIERS.length; errs += r.persona.errors;
    }
    res[name] = { F, errs };
  }
  const hs = Object.entries(res).filter(([k]) => k.startsWith('half')).map(([, v]) => v);
  const half = { F: hs.reduce((a, x) => a + x.F, 0) / hs.length, errs: hs.reduce((a, x) => a + x.errs, 0) / hs.length };
  const mean = { F: (res.known.F + res.unknown.F + half.F) / 3, errs: (res.known.errs + res.unknown.errs + half.errs) / 3 };
  const cell = (x) => `${f1(x.F)} ${x.errs.toFixed(0).padStart(5)}`.padEnd(24);
  console.log(`lex ${lp} kb ${kp} tau ${tau}`.padEnd(26) + [res.known, res.unknown, half, mean].map(cell).join(' | '));
}
