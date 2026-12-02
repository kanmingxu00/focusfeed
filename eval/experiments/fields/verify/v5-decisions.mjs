// Read individual decisions: where the recommended recipe and the baseline disagree at the shared threshold 2.67.
// Labels are used only to group the printed rows.
import { build, recipe, REC, data } from './vlib.mjs';
const W = await build('watch');
const rec = recipe(W, REC, 0.5), base = recipe(W, ['base2']);
const TAU = 2.67;
const groups = { 'rescued (yes; baseline hides, REC shows)': [], 'lost (yes; baseline shows, REC hides)': [], 'new false match (no; REC shows only)': [], 'false match removed (no; baseline shows only)': [] };
for (const t of data.topics) for (const phrase of t.phrasings) for (const v of data.videos) {
  const label = v.labels?.[t.key] ?? 'no'; if (label === 'borderline') continue;
  const r = rec(v, phrase), b = base(v, phrase);
  if ((r >= TAU) === (b >= TAU)) continue;
  const parts = ['card', ...REC].map((n) => [n, W.s(v, phrase, n)]).filter((x) => x[1] !== null);
  const win = parts.slice(1).sort((a, c) => c[1] - a[1])[0];
  const row = { phrase, v, r, b, parts, win, base2: W.s(v, phrase, 'base2') };
  const g = label === 'yes' ? (r >= TAU ? 0 : 1) : (r >= TAU ? 2 : 3);
  groups[Object.keys(groups)[g]].push(row);
}
const pick = (rows, n) => { const step = Math.max(1, Math.floor(rows.length / n)); return rows.filter((_, i) => i % step === 0).slice(0, n); };
for (const [name, rows] of Object.entries(groups)) {
  console.log(`\n=== ${name}: ${rows.length} (video, phrasing) pairs`);
  const byVia = {}; for (const r of rows) { const k = r.win ? r.win[0] : 'none'; byVia[k] = (byVia[k] ?? 0) + 1; }
  console.log('   best watch-only text:', JSON.stringify(byVia));
  for (const r of pick(rows, 6)) {
    console.log(`  "${r.phrase}" ← ${r.v.title.slice(0, 70)} — ${r.v.channel}`);
    console.log(`     REC ${r.r.toFixed(2)}  baseline ${r.b.toFixed(2)} (base2 text ${r.base2?.toFixed(2)})  {${r.parts.map(([n, x]) => `${n} ${x.toFixed(2)}`).join(', ')}}`);
    if (r.win) console.log(`     ${r.win[0]}: ${W.texts(r.v)[r.win[0]].slice(r.win[0] === 'cat' ? 0 : W.texts(r.v).card.length + 2).slice(0, 230)}`);
  }
}
