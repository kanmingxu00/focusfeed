// Turns the bake-off's result (a JSON file of track reports and verifications) into eval/experiments/REPORTS.md.
// Usage: node eval/make-reports.mjs <bakeoff-output.json>
// That JSON is not part of the repository: REPORTS.md is kept as the static record, and running this overwrites it.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/embed.mjs';

const parsed = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const data = parsed.result ?? parsed;
const num = (x) => (typeof x === 'number' ? x : '');
let md = `# Scoring bake-off: reports and verifications\n\nTen independent research tracks on the development split, each followed by an independent skeptical verification.\nBaseline (shipping scorer): card mAP 87.0 / macroF1 76.9 / cvMacroF1 73.8 / persona accuracy 96.5 / wrongly shown 6.1 / wrongly hidden 22.7;\nwatch 91.6 / 78.8 / 74.9 / 96.7 / 6.2 / 14.0.\n`;
for (const t of data.tracks) {
  const r = t.report, v = t.verification;
  md += `\n---\n\n## Track: ${t.key} — ${t.title}\n\nCode and notes: \`eval/experiments/${t.key}/\` (best.mjs, NOTES.md, verify/)\n`;
  if (r) {
    md += `\n### Researcher's report (confidence: ${r.confidence})\n\n**Recommendation.** ${r.recommendation}\n\n**Mechanism.**\n\n${r.mechanism}\n`;
    if (r.parameters) md += `\n**Parameters.** ${r.parameters}\n`;
    md += `\n**Results.**\n\n| variant | tier | mAP | macroF1 | cvMacroF1 | persona acc | wrongly shown | wrongly hidden |\n|---|---|---|---|---|---|---|---|\n`;
    for (const row of r.results ?? []) md += `| ${String(row.variant).replace(/\|/g, '/')} | ${row.tier} | ${num(row.mAP)} | ${num(row.macroF1)} | ${num(row.cvMacroF1)} | ${num(row.personaAccuracy)} | ${num(row.wronglyShown)} | ${num(row.wronglyHidden)} |\n`;
    md += `\n**Ablations.**\n\n${(r.ablations ?? []).map((a) => `- ${a.change} → ${a.effect}`).join('\n')}\n`;
    if (r.failureCases?.length) md += `\n**Failure cases.**\n\n${r.failureCases.map((f) => `- ${f}`).join('\n')}\n`;
    if (r.risks?.length) md += `\n**Risks.**\n\n${r.risks.map((f) => `- ${f}`).join('\n')}\n`;
    if (r.costInProduct) md += `\n**Cost in the product.** ${r.costInProduct}\n`;
  } else md += `\n(no report)\n`;
  if (v) {
    md += `\n### Independent verification — verdict: **${v.verdict}** (reproduced: ${v.reproduced}; overfitting risk: ${v.overfittingRisk})\n\n**Violations / caveats.**\n\n${(v.violations ?? []).map((x) => `- ${x}`).join('\n') || '- none'}\n\n**Robustness.** ${v.robustness}\n`;
    if (v.simplerAlternative) md += `\n**Simpler alternative.** ${v.simplerAlternative}\n`;
    md += `\n**What the verifier would ship.** ${v.shipRecommendation}\n`;
  } else md += `\n(no verification)\n`;
}
writeFileSync(join(ROOT, 'eval/experiments/REPORTS.md'), md);
console.log(`REPORTS.md: ${data.tracks.length} tracks, ${(md.length / 1024).toFixed(0)} KB; missing: ${JSON.stringify(data.missing)}`);
console.log(data.tracks.map((t) => `${t.key}: ${t.verification?.verdict ?? 'no verification'}`).join('\n'));
