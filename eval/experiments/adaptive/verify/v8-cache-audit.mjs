// Did any verifier script add embeddings to the shared cache? Compare the newest shards' keys with the texts I used.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../lib/embed.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { loadSplit, loadKB } from '../../../lib/run.mjs';
const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
const { videos, channels } = loadSplit('dev');
const mine = new Set();
const add = (t) => mine.add(createHash('sha1').update(t).digest('hex'));
for (const v of videos) { add(clean(v.title)); add(`${clean(v.title)} — ${clean(v.channel)}`); for (const r of fieldsFor(v, 'card+channel', channels).channelRecent) { add(clean(r.title)); add(`${clean(r.title)} — ${clean(v.channel)}`); } }
for (const e of loadKB()) for (const t of e.examples ?? []) add(clean(t));
const dir = join(ROOT, 'eval/cache');
const files = readdirSync(dir).filter((x) => x.endsWith('.keys')).map((x) => ({ x, m: statSync(join(dir, x)).mtimeMs })).sort((a, b) => b.m - a.m).slice(0, 6);
for (const { x, m } of files) { const keys = readFileSync(join(dir, x), 'utf8').split('\n').filter(Boolean); console.log(x, new Date(m).toTimeString().slice(0, 8), 'keys', keys.length, 'of which texts I used:', keys.filter((k) => mine.has(k)).length); }
