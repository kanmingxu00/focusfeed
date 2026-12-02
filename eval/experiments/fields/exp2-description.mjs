// Experiment 2: how much of the description is useful, and does cleaning it help?
// All variants are [card, "title. DESCRIPTION-VARIANT"] with the baseline's max. Run: node eval/experiments/fields/exp2-description.mjs
import { makeBaselineScorer } from '../../lib/baseline.mjs';
import { AGG, cardText, clean, cutWords, descNoUrl, descProse, descRaw, header, join, row, run, titleOf } from './lab.mjs';

const withTitle = (fn) => (f) => { const x = fn(f); return [cardText(f), x ? join(titleOf(f), x) : '']; };

header('references');
await row('harness baseline (watch)', makeBaselineScorer, 'watch');
await run('card only', (f) => [cardText(f)]);

header('raw description, first n characters');
for (const n of [100, 200, 300, 500, 800, 1200]) await run(`title. raw[0..${n}]`, withTitle((f) => descRaw(f, n)));

header('where is the signal? later slices of the raw description');
await run('title. raw[300..600]', withTitle((f) => clean(f.description).slice(300, 600)));
await run('title. raw[600..900]', withTitle((f) => clean(f.description).slice(600, 900)));

header('cleaning');
for (const n of [200, 300, 500]) await run(`title. no-URL[0..${n}]`, withTitle((f) => descNoUrl(f, n)));
for (const n of [200, 300, 500, 800]) await run(`title. prose[0..${n}]`, withTitle((f) => descProse(f, n)));
for (const n of [300, 500]) await run(`title. prose-lenient[0..${n}]`, withTitle((f) => descProse(f, n, { dropPromo: false })));
await run('title. prose[0..300] else raw[0..300]', withTitle((f) => descProse(f, 300) || descRaw(f, 300)));
await run('title. first prose line (≤300)', withTitle((f) => { const lines = (f.description ?? '').split(/\n+/).map(clean).filter(Boolean); const one = lines.find((l) => descProse({ description: l }, 300)); return one ? one.slice(0, 300) : ''; }));

header('chunks (max over chunks; each chunk has the title prepended)');
const chunks = (text, size, k) => { const out = []; let rest = text; while (rest && out.length < k) { const c = cutWords(rest, size); out.push(c); rest = rest.slice(c.length).trim(); } return out; };
await run('prose 2×300', (f) => [cardText(f), ...chunks(descProse(f, 5000), 300, 2).map((c) => join(titleOf(f), c))]);
await run('prose 3×300', (f) => [cardText(f), ...chunks(descProse(f, 5000), 300, 3).map((c) => join(titleOf(f), c))]);
await run('raw 3×300', (f) => [cardText(f), ...chunks(clean(f.description), 300, 3).map((c) => join(titleOf(f), c))]);
await run('prose 2×300, no title in chunks', (f) => [cardText(f), ...chunks(descProse(f, 5000), 300, 2)]);
