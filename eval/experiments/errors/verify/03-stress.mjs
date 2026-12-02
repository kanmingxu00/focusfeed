// Stress tests. Usage: node eval/experiments/errors/verify/03-stress.mjs <section>
//   phrasing | loto | perturb | kb | gate | boot
import { evaluatePersonas, evaluateScorer } from '../../../lib/metrics.mjs';
import { resolve } from '../../../lib/baseline.mjs';
import { embedAll } from '../../../lib/embed.mjs';
import { kbRank, lexiconTerms, LEXICON, loadKB, loadSplit, makeScorerWith, measure, p1, prepare, row } from './lib.mjs';

const section = process.argv[2];
const data = loadSplit('dev');
const BASE = { kbFallback: false, channelPrior: false };
const four = [
  ['baseline', BASE, 'card', 'watch'],
  ['KB fallback only', { channelPrior: false }, 'card', 'watch'],
  ['channel prior only', { kbFallback: false }, 'card+channel', 'watch+channel'],
  ['both (best.mjs)', {}, 'card+channel', 'watch+channel'],
];

if (section === 'phrasing') {
  for (const which of [2, 3]) {
    const prepared = [];
    for (const v of four) prepared.push([v[0], v[which], await prepare(makeScorerWith(v[1]), v[which], data)]);
    for (const phr of [[0], [1], [2], [0, 1, 2]]) {
      console.log(`--- phrasing index ${JSON.stringify(phr)} (${which === 2 ? 'card' : 'watch'} family)`);
      for (const [name, tier, cached] of prepared) console.log(row(name, measure(cached, tier, data, { phrasings: phr, multi: true })));
    }
  }
}

if (section === 'loto') {
  // leave one topic out: does the gain survive without each topic? (scorer metrics only)
  for (const which of [2, 3]) {
    const prepared = [];
    for (const v of four) prepared.push([v[0], v[which], await prepare(makeScorerWith(v[1]), v[which], data)]);
    console.log(`--- ${which === 2 ? 'card' : 'watch'} family: [mAP macroF1 cvMulti] per variant with one topic left out`);
    console.log('left out'.padEnd(20) + prepared.map(([n]) => n.padEnd(24)).join(''));
    for (const out of [null, ...data.topics.map((t) => t.key)]) {
      const topics = data.topics.filter((t) => t.key !== out);
      const cells = prepared.map(([, tier, cached]) => { const r = measure(cached, tier, data, { topics, multi: true }); return `${p1(r.scorer.mAP)} ${p1(r.scorer.macroF1)} ${p1(r.multiCv)}`.padEnd(24); });
      console.log(String(out ?? '(none)').padEnd(20) + cells.join(''));
    }
  }
}

if (section === 'perturb') {
  const variants = [
    ['default', {}],
    ['kbMinSim 0.6', { kbMinSim: 0.6 }], ['kbMinSim 0.7', { kbMinSim: 0.7 }], ['kbMinSim 0.9', { kbMinSim: 0.9 }], ['kbMinSim 0.99 (literal only)', { kbMinSim: 0.99 }],
    ['kbMaxTerms 6', { kbMaxTerms: 6 }],
    ['channelWeight 0.25', { channelWeight: 0.25 }], ['channelWeight 0.375', { channelWeight: 0.375 }], ['channelWeight 0.625', { channelWeight: 0.625 }], ['channelWeight 0.75', { channelWeight: 0.75 }],
    ['minUploads 1', { channelMinUploads: 1 }], ['minUploads 3', { channelMinUploads: 3 }], ['minUploads 8', { channelMinUploads: 8 }], ['minUploads 12', { channelMinUploads: 12 }],
    ['quantile 0.25', { quantile: 0.25 }], ['quantile 0.375', { quantile: 0.375 }], ['quantile 0.625', { quantile: 0.625 }], ['quantile 0.75', { quantile: 0.75 }],
    ['uploads title only', { uploadText: 'title' }],
    ['uploads title only, no KB', { uploadText: 'title', kbFallback: false }],
  ];
  for (const [name, o] of variants) for (const tier of ['card+channel', 'watch+channel']) console.log(row(name, measure(await prepare(makeScorerWith(o), tier, data), tier, data, { multi: true })));
}

if (section === 'kb') {
  const kb = loadKB();
  const phrases = data.topics.flatMap((t) => t.phrasings);
  await embedAll([...phrases, ...LEXICON.flatMap((e) => [...e.names, ...e.terms]), ...kb.flatMap((k) => [k.name, ...k.aliases])]);
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/s\b/g, '').trim();
  // (a) the KB topics the dev phrasings land on (top-1 at >= 0.8, phrasings the lexicon does not cover)
  const own = new Set();
  for (const p of phrases) { if (lexiconTerms(p)) continue; const [a] = kbRank(p, kb, 1); if (a.sim >= 0.8) own.add(a.topic.name); }
  console.log('KB topics the fallback uses on dev:', [...own].join(', '));
  const without = kb.filter((k) => !own.has(k.name));
  console.log('After removing them, the fallback lands on:');
  for (const p of phrases) { if (lexiconTerms(p)) continue; const [a] = kbRank(p, without, 1); console.log(`  ${p.padEnd(28)} -> ${a.sim >= 0.8 ? 'USES' : 'none'}  ${a.topic.name} (via "${a.via}", ${a.sim.toFixed(2)})`); }
  // (b) remove aliases that literally equal a dev phrasing (keep names): the user typed a paraphrase nobody anticipated
  const literal = new Set(phrases.map(norm));
  const stripAliases = (k) => ({ ...k, aliases: k.aliases.filter((a) => !literal.has(norm(a))) });
  // (c) remove KB terms that name a channel in the dev corpus
  const channelNames = [...new Set(data.videos.map((v) => v.channel))].filter((c) => c && c.length >= 5).map((c) => c.toLowerCase());
  const stripChannels = (k) => ({ ...k, terms: k.terms.filter((t) => !channelNames.some((c) => t.toLowerCase().includes(c))) });
  const withKb = (transform, o = {}) => (args) => makeScorerWith(o)({ ...args, kb: transform(args.kb) });
  const variants = [
    ['baseline', makeScorerWith(BASE), 'card', 'watch'],
    ['KB only: full KB', makeScorerWith({ channelPrior: false }), 'card', 'watch'],
    ['KB only: matched topics removed', withKb((x) => x.filter((k) => !own.has(k.name)), { channelPrior: false }), 'card', 'watch'],
    ['KB only: matched removed, minSim 0.9', withKb((x) => x.filter((k) => !own.has(k.name)), { channelPrior: false, kbMinSim: 0.9 }), 'card', 'watch'],
    ['KB only: literal aliases removed', withKb((x) => x.map(stripAliases), { channelPrior: false }), 'card', 'watch'],
    ['KB only: dev-channel terms removed', withKb((x) => x.map(stripChannels), { channelPrior: false }), 'card', 'watch'],
    ['channel prior only', makeScorerWith({ kbFallback: false }), 'card+channel', 'watch+channel'],
    ['both: full KB', makeScorerWith(), 'card+channel', 'watch+channel'],
    ['both: matched topics removed', withKb((x) => x.filter((k) => !own.has(k.name))), 'card+channel', 'watch+channel'],
    ['both: dev-channel terms removed', withKb((x) => x.map(stripChannels)), 'card+channel', 'watch+channel'],
  ];
  for (const [name, make, ...tiers] of variants) for (const tier of tiers) console.log(row(name, measure(await prepare(make, tier, data), tier, data, { multi: true })));
}

if (section === 'gate') {
  // The product would fetch the channel feed only for close calls. Simulate: apply the prior only when
  // tau - band <= own < tau, with tau = the ungated variant's best threshold.
  for (const [tier, tau, kbFallback] of [['card+channel', 3.07, true], ['watch+channel', 3.45, true], ['card+channel', 2.82, false], ['watch+channel', 2.88, false]]) {
    console.log(`--- ${tier}, kbFallback=${kbFallback}, tau ${tau}`);
    const ungated = await prepare(makeScorerWith({ kbFallback }), tier, data);
    console.log(row('ungated', measure(ungated, tier, data, { multi: true })));
    for (const band of [0.5, 1, 1.5, 2, 3]) {
      const cached = await prepare(makeScorerWith({ kbFallback, gateBelow: { tau, band } }), tier, data);
      // fetch rate: share of videos for which some topic of a persona is a close call (averaged over allow-list personas, phrasing 0)
      let need = 0, total = 0;
      for (const v of data.videos) for (const t of data.topics) for (const p of t.phrasings) { total++; const own = cached.raw.parts(v, p).own; if (own >= tau - band && own < tau) need++; }
      console.log(row(`gated, band ${band} (pairs in band ${(100 * need / total).toFixed(1)}%)`, measure(cached, tier, data, { multi: true })));
    }
  }
}

if (section === 'boot') {
  // Paired bootstrap over videos. Persona parameters are fixed to each system's own cross-validated fold parameters.
  const N = Number(process.argv[3] ?? 300);
  let s = 12345; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const samples = Array.from({ length: N }, () => data.videos.map(() => data.videos[Math.floor(rnd() * data.videos.length)]));
  for (const which of [2, 3]) {
    const sys = [];
    for (const v of four) {
      const tier = v[which];
      const cached = await prepare(makeScorerWith(v[1]), tier, data);
      const full = measure(cached, tier, data);
      const personaAcc = (videos) => {
        let sum = 0;
        for (const f of full.persona.folds) sum += evaluatePersonas((video, persona) => resolve({ allow: persona.allowPhrases.map((p) => cached(video, p)), block: persona.blockPhrases.map((p) => cached(video, p)) }, f.params), { videos, topics: data.topics, personas: data.personas.filter((p) => p.half === f.half) }).accuracy;
        return sum / full.persona.folds.length;
      };
      const stats = samples.map((videos) => { const r = evaluateScorer(cached, { videos, topics: data.topics }); return { mAP: r.mAP, macroF1: r.macroF1, cv: r.cvMacroF1, pAcc: personaAcc(videos) }; });
      sys.push([v[0], tier, stats]);
    }
    const base = sys[0][2];
    console.log(`--- ${which === 2 ? 'card' : 'watch'} family: paired bootstrap over videos (${N} resamples), difference to baseline: mean [5%, 95%], P(diff>0)`);
    for (const [name, tier, stats] of sys.slice(1)) {
      const line = ['mAP', 'macroF1', 'cv', 'pAcc'].map((k) => {
        const d = stats.map((x, i) => (x[k] - base[i][k]) * 100).sort((a, b) => a - b);
        const mean = d.reduce((a, b) => a + b, 0) / d.length;
        return `${k} ${mean >= 0 ? '+' : ''}${mean.toFixed(1)} [${d[Math.floor(0.05 * d.length)].toFixed(1)}, ${d[Math.floor(0.95 * d.length)].toFixed(1)}] P ${(d.filter((x) => x > 0).length / d.length).toFixed(2)}`;
      }).join(' | ');
      console.log(`${name.padEnd(22)} ${tier.padEnd(14)} ${line}`);
    }
  }
}
