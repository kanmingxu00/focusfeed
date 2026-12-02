/**
 * A label-free, large-sample companion benchmark built from the knowledge base itself (no dev videos involved).
 *
 * The dev split has 12 topics, and almost no videos from *sibling* topics (Cantonese lessons, piano tutorials,
 * forex trading ...), so it cannot tell us what happens when a phrase inherits anchors from the wrong entry.
 * The knowledge base can: every entry comes with example titles.
 *
 *   query      one alias of entry X, typed as the topic (≈300 entries, one alias each)
 *   positives  X's held-out example titles (even positions; odd positions stay in the entry and feed its centroid)
 *   negatives  held-out example titles of X's 30 nearest entries (siblings, parents, sub-topics: the hard part)
 *              plus those of ~150 fixed unrelated entries
 *   regimes    'exact'    X is intact and the phrase is its alias              → the exact-match path
 *              'known'    the typed alias is hidden from X                      → the fuzzy-match path, topic present
 *              'unknown'  X is removed entirely                                 → the topic is not in the knowledge base
 *
 * Caveats: the titles are synthetic and were written together with the terms (optimistic for "known"); titles of
 * sub-topics count as negatives even when a user would accept them (pessimistic for everything, most of all for
 * methods that inherit from neighbours). Use it to compare matching rules, not as an absolute number.
 */
import { E, centroid, dot, embedAll, mean } from '../../lib/embed.mjs';
import { averagePrecision, prf } from '../../lib/metrics.mjs';
import { loadKB } from '../../lib/run.mjs';
import { REFERENCE, buildAnchors, buildModel, matchEntries, norm, scoreVector } from './lab.mjs';

let BENCH = null;
async function setup() {
  if (BENCH) return BENCH;
  const kb = loadKB();
  await embedAll([...REFERENCE, ...kb.flatMap((e) => [e.name, ...e.aliases, ...e.terms, ...e.examples])]);
  const refVecs = REFERENCE.map((t) => E(t));
  const mk = (e, id, labels) => {
    const labelVecs = labels.map((l) => E(l));
    const kept = e.examples.filter((_, i) => i % 2 === 1);
    return { ...e, id, examples: kept, labels, labelVecs, labelCentroid: centroid(labelVecs), fullCentroid: centroid([...labelVecs, ...e.terms.map((t) => E(t)), ...kept.map((t) => E(t))]) };
  };
  const entries = kb.map((e, id) => mk(e, id, [e.name, ...e.aliases]));
  const exact = new Map();
  for (const x of entries) for (const l of x.labels) if (!exact.has(norm(l))) exact.set(norm(l), x.id);
  const tests = kb.map((e) => e.examples.filter((_, i) => i % 2 === 0).map((t) => { const vector = E(t); return { title: t, vector, refSims: refVecs.map((r) => dot(vector, r)) }; }));
  const random = entries.filter((x) => x.id % 10 === 3).map((x) => x.id);
  const queries = [];
  for (const x of entries) {
    if (x.id % 5 !== 0 || x.aliases.length < 2) continue;
    const alias = x.aliases[x.id % x.aliases.length];
    const siblings = entries.filter((y) => y !== x).map((y) => ({ id: y.id, s: dot(x.fullCentroid, y.fullCentroid) })).sort((a, b) => b.s - a.s).slice(0, 30).map((y) => y.id);
    const negatives = [...new Set([...siblings, ...random.filter((id) => id !== x.id)])];
    queries.push({ x, alias, hidden: mk(kb[x.id], x.id, x.labels.filter((l) => l !== alias)), negatives, nSiblings: siblings.length, siblingSet: new Set(siblings) });
  }
  return (BENCH = { kb, entries, exact, tests, queries, refVecs });
}

export async function kbBench(cfg, regime) {
  const B = await setup();
  const tasks = [];
  let matched = 0, matchedRight = 0;
  for (const q of B.queries) {
    let index = B, excluded = null;
    if (regime === 'known') {
      const entries = B.entries.slice(); entries[q.x.id] = q.hidden;
      const exact = new Map(B.exact); exact.delete(norm(q.alias));
      index = { entries, exact };
    } else if (regime === 'unknown') excluded = new Set([q.x.id]);
    let matches = [];
    if (cfg.match) {
      if (regime === 'unknown') { const exact = new Map(B.exact); exact.delete(norm(q.alias)); index = { entries: B.entries, exact }; }
      matches = matchEntries(q.alias, index, { ...cfg.match, excluded });
    }
    if (matches.length) matched++;
    if (matches.some((m) => m.entry.id === q.x.id)) matchedRight++;
    const specs = cfg.customAnchors ? cfg.customAnchors(q.alias, matches, index) : buildAnchors(q.alias, matches, cfg.anchors);
    await embedAll(specs.map((s) => s.text));
    const model = buildModel(specs, B.refVecs, cfg);
    const scores = [], labels = [], sib = [];
    for (const t of B.tests[q.x.id]) { scores.push(scoreVector(t.vector, t.refSims, model, cfg)); labels.push(true); sib.push(false); }
    for (const id of q.negatives) for (const t of B.tests[id]) { scores.push(scoreVector(t.vector, t.refSims, model, cfg)); labels.push(false); sib.push(q.siblingSet.has(id)); }
    tasks.push({ scores, labels, sib, ap: averagePrecision(scores, labels) });
  }
  // one global threshold for every topic: the best one, and cross-validated across two halves of the topics
  const all = tasks.flatMap((t) => t.scores).sort((a, b) => a - b);
  const taus = []; for (let p = 0.5; p < 0.9995; p += 0.0025) taus.push(all[Math.floor(p * all.length)]);
  const macro = (ts, tau) => mean(ts.map((t) => prf(t.scores, t.labels, tau).f1));
  const best = (ts) => taus.reduce((b, tau) => { const f = macro(ts, tau); return f > b.f ? { f, tau } : b; }, { f: -1, tau: 0 });
  const A = tasks.filter((_, i) => i % 2 === 0), Bh = tasks.filter((_, i) => i % 2 === 1);
  const g = best(tasks);
  // at the global threshold: share of sibling titles and of unrelated titles that would be shown
  let sibShown = 0, sibN = 0, farShown = 0, farN = 0, recall = 0;
  for (const t of tasks) {
    t.scores.forEach((s, i) => { if (t.labels[i]) return; if (t.sib[i]) { sibN++; if (s >= g.tau) sibShown++; } else { farN++; if (s >= g.tau) farShown++; } });
    recall += prf(t.scores, t.labels, g.tau).recall;
  }
  return { regime, queries: tasks.length, matched: matched / tasks.length, matchedRight: matchedRight / tasks.length, mAP: mean(tasks.map((t) => t.ap)), macroF1: g.f, cvMacroF1: (macro(Bh, best(A).tau) + macro(A, best(Bh).tau)) / 2, recall: recall / tasks.length, siblingShown: sibShown / sibN, unrelatedShown: farShown / farN };
}

export async function kbBenchRow(name, cfg, regimes = ['exact', 'known', 'unknown']) {
  const p = (x) => `${(100 * x).toFixed(1)}%`.padStart(6);
  const parts = [];
  for (const regime of regimes) {
    const r = await kbBench(cfg, regime);
    parts.push(`${regime}: mAP ${p(r.mAP)} cvF1 ${p(r.cvMacroF1)} right ${p(r.matchedRight)} any ${p(r.matched)} sibFP ${p(r.siblingShown)}`);
  }
  console.log(`${name.slice(0, 40).padEnd(40)} ${parts.join(' | ')}`);
}
