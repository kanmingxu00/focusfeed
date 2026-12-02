// Experiment 13: does a canonical name make the three phrasings of a topic behave alike?
// When a phrase resolves to an entry, the entry's own name (or label centroid) is brought into the NAME side.
import { E, centroid } from '../../lib/embed.mjs';
import { averageRows, buildAnchors, norm, phrasesOfTopics, printRows, runVariant } from './lab.mjs';
const M = { signal: 'cc', cutoff: 0.66, topK: 1, plural: true };
const A = { nTerms: 12, template: 'ctx', entryNameKind: null };
const canonical = (mode) => (phrase, matches) => {
  const specs = buildAnchors(phrase, matches, A);
  const m = matches[0];
  if (!m || norm(m.entry.name) === norm(phrase)) return specs;
  if (mode === 'name-max') specs.push({ text: m.entry.name, kind: 'name', source: m.entry.name });
  if (mode === 'name-term') specs.push({ text: m.entry.name, kind: 'term', source: m.entry.name });
  if (mode === 'centroid2') specs[0] = { ...specs[0], vector: centroid([E(phrase), E(m.entry.name)]) };
  if (mode === 'centroid-labels') specs[0] = { ...specs[0], vector: centroid([E(phrase), m.entry.labelCentroid]) };
  if (mode === 'labels-term') specs.push({ text: `labels of ${m.entry.name}`, kind: 'term', source: m.entry.name, vector: m.entry.labelCentroid });
  if (mode === 'labels-name') specs.push({ text: `labels of ${m.entry.name}`, kind: 'name', source: m.entry.name, vector: m.entry.labelCentroid });
  return specs;
};
let first = true;
for (const mode of ['none', 'name-term', 'name-max', 'centroid2', 'centroid-labels', 'labels-term', 'labels-name']) {
  const cfg = { match: M, anchors: A, customAnchors: canonical(mode) };
  const known = await runVariant(`canonical name: ${mode}`, cfg);
  const half = averageRows(`  half unknown`, [await runVariant('', { ...cfg, unknown: phrasesOfTopics(0) }), await runVariant('', { ...cfg, unknown: phrasesOfTopics(1) })]);
  printRows([...known, ...half], { header: first }); first = false;
}
