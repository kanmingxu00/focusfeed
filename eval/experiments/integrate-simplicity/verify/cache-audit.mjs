// Which texts used by the pipeline (all tiers) have their key in a given cache shard? Read-only.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { LEXICON, REFERENCE_CORPUS, SPEC, allPhrases, cardOf, detailOf, transcriptOf, uploadsOf } from './vlib.mjs';
const shard = process.argv[2];
const keys = new Set(readFileSync(shard, 'utf8').split('\n').filter(Boolean));
const data = loadSplit('dev'); const kb = loadKB();
const texts = new Map();
const add = (kind, t) => { if (t) texts.set(createHash('sha1').update(t).digest('hex'), `${kind}: ${t.slice(0, 70)}`); };
for (const p of allPhrases(data.topics)) add('phrase', p);
for (const e of LEXICON) { e.names.forEach((n) => add('lexname', n)); e.terms.forEach((n) => add('lexterm', n)); }
REFERENCE_CORPUS.forEach((r) => add('ref', r));
kb.forEach((e) => { add('kbname', e.name); e.terms.forEach((t) => add('kbterm', t)); });
for (const v of data.videos) { const f = fieldsFor(v, 'watch+all', data.channels); add('card', cardOf(f)); add('detail', detailOf(f, SPEC)); add('transcript', transcriptOf(f, SPEC)); uploadsOf(f, SPEC).forEach((u) => add('upload', u)); }
let hit = 0; const kinds = {};
for (const [k, d] of texts) if (keys.has(k)) { hit++; const kind = d.split(':')[0]; kinds[kind] = (kinds[kind] ?? 0) + 1; if (hit <= 5) console.log('  ', d); }
console.log(`shard has ${keys.size} keys; ${hit} are texts of this pipeline`, kinds);
