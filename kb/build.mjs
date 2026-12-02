/**
 * Merges the per-domain topic files in kb/raw into one knowledge base, kb/kb.json.
 *  - validates and normalises every entry
 *  - merges topics that appear in several domains
 *  - removes aliases that collide with another topic's name or alias
 * Usage: node kb/build.mjs
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => clean(s).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
const uniq = (list) => { const seen = new Set(); return list.map(clean).filter((x) => x && !seen.has(norm(x)) && seen.add(norm(x))); };

const byName = new Map();
const problems = [];
let rawCount = 0;
for (const file of readdirSync(join(dir, 'raw')).filter((f) => f.endsWith('.json')).sort()) {
  let entries;
  try { entries = JSON.parse(readFileSync(join(dir, 'raw', file), 'utf8')); } catch { problems.push(`${file}: invalid JSON`); continue; }
  if (!Array.isArray(entries)) { problems.push(`${file}: not an array`); continue; }
  for (const e of entries) {
    rawCount++;
    const name = clean(e?.name);
    const terms = uniq(Array.isArray(e?.terms) ? e.terms : []);
    const examples = uniq(Array.isArray(e?.examples) ? e.examples : []);
    if (!name || name.length > 60 || terms.length < 4 || examples.length < 3) { problems.push(`${file}: weak entry "${name}"`); continue; }
    const entry = { name, aliases: uniq(Array.isArray(e.aliases) ? e.aliases : []).filter((a) => norm(a) !== norm(name)), terms, examples, domain: file.replace(/\.json$/, '') };
    const existing = byName.get(norm(name));
    if (existing) {
      existing.aliases = uniq([...existing.aliases, ...entry.aliases]);
      existing.terms = uniq([...existing.terms, ...entry.terms]).slice(0, 16);
      existing.examples = uniq([...existing.examples, ...entry.examples]).slice(0, 12);
    } else byName.set(norm(name), entry);
  }
}

// An alias must point to exactly one topic.
const owner = new Map([...byName.keys()].map((k) => [k, k]));
let droppedAliases = 0;
for (const [key, entry] of byName) {
  entry.aliases = entry.aliases.filter((alias) => {
    const a = norm(alias);
    if (owner.has(a) && owner.get(a) !== key) { droppedAliases++; return false; }
    owner.set(a, key);
    return true;
  });
}

const kb = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
writeFileSync(join(dir, 'kb.json'), JSON.stringify(kb));
const bytes = Buffer.byteLength(JSON.stringify(kb));
const avg = (f) => (kb.reduce((n, e) => n + f(e), 0) / kb.length).toFixed(1);
console.log(`${rawCount} raw entries → ${kb.length} topics (${(bytes / 1024).toFixed(0)} KB); avg aliases ${avg((e) => e.aliases.length)}, terms ${avg((e) => e.terms.length)}, examples ${avg((e) => e.examples.length)}; dropped ${droppedAliases} colliding aliases`);
if (problems.length) console.log(`problems (${problems.length}):\n  ${problems.slice(0, 15).join('\n  ')}`);
