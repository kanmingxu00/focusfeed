// Read-only: which perturbed texts are already in the embedding cache?
import { loadKB, loadSplit } from '../../../lib/run.mjs';
import { fieldsFor } from '../../../lib/data.mjs';
import { E, embedAll } from '../../../lib/embed.mjs';
import { SPEC, cardOf, clean, detailOf, transcriptOf } from './vlib.mjs';
await embedAll([]);
const has = (t) => { try { return Boolean(E(t)); } catch { return false; } };
const data = loadSplit('dev'); const kb = loadKB();
const F = data.videos.map((v) => fieldsFor(v, 'watch+all', data.channels));
const rep = (name, texts) => { const u = [...new Set(texts.filter(Boolean))]; console.log(`${name.padEnd(40)} ${u.filter(has).length}/${u.length} cached`); };
for (const n of [300, 400, 420, 450, 500, 780, 800, 900, 1200]) rep(`detail description ${n}`, F.map((f) => detailOf({ ...f, tags: [] }, { ...SPEC, descChars: n })));
for (const n of [300, 400, 420, 450, 500, 780, 800, 900, 1000, 1200]) rep(`transcript ${n}`, F.map((f) => transcriptOf(f, { ...SPEC, trChars: n })));
rep('kb aliases', kb.flatMap((e) => e.aliases ?? []));
rep('kb terms (all)', kb.flatMap((e) => e.terms));
rep('kb terms (first 6)', kb.flatMap((e) => e.terms.slice(0, 6)));
rep('upload titles — channel', F.flatMap((f) => f.channelRecent.map((u) => `${clean(u.title)} — ${clean(f.channel)}`)));
rep('title only', F.map((f) => clean(f.title)));
rep('comments', F.flatMap((f) => f.comments.map((c) => clean(c.text))));
