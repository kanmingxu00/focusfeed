// Experiment 3: tags, hashtags, chapters and category — how to turn each into text.
// Run: node eval/experiments/fields/exp3-tags-chapters.mjs
import { AGG, cardText, chaptersText, clean, hashtagWords, hashtagsText, header, join, run, tagsText, titleOf } from './lab.mjs';

const withTitle = (fn) => (f) => { const x = fn(f); return [cardText(f), x ? join(titleOf(f), x) : '']; };
const tagList = (f, n = 12) => (f.tags ?? []).map(clean).filter(Boolean).slice(0, n);
const group = (list, size) => { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size).join(', ')); return out; };
/** Drops tags that merely repeat the channel name, and case-insensitive duplicates. */
const tagsNoChannel = (f, n = 12) => { const ch = clean(f.channel).toLowerCase().replace(/\s+/g, ''); const seen = new Set(); return (f.tags ?? []).map(clean).filter(Boolean).filter((t) => { const k = t.toLowerCase(); if (seen.has(k) || k.replace(/\s+/g, '') === ch) return false; seen.add(k); return true; }).slice(0, n); };

header('tags: how many (one string, title prepended)');
for (const n of [3, 6, 12, 20, 40]) await run(`title. tags(${n})`, withTitle((f) => tagsText(f, n)));
await run('title. tags(12) minus channel-name tags', withTitle((f) => tagsNoChannel(f).join(', ')));

header('tags: one string versus individually (max)');
await run('tags(12) one string, no title', (f) => [cardText(f), tagsText(f)]);
await run('each of 12 tags alone', (f) => [cardText(f), ...tagList(f)]);
await run('each of 12 tags as "title. tag"', (f) => [cardText(f), ...tagList(f).map((t) => join(titleOf(f), t))]);
await run('groups of 4 tags (≤3 texts), no title', (f) => [cardText(f), ...group(tagList(f), 4)]);
await run('groups of 4 tags (≤3 texts) with title', (f) => [cardText(f), ...group(tagList(f), 4).map((t) => join(titleOf(f), t))]);
await run('groups of 6 tags (≤2 texts) with title', (f) => [cardText(f), ...group(tagList(f), 6).map((t) => join(titleOf(f), t))]);
await run('tags(12) with "card." prefix (channel too)', (f) => { const x = tagsText(f); return [cardText(f), x ? join(cardText(f), x) : '']; });

header('hashtags');
await run('title. hashtags (split words)', withTitle(hashtagsText));
await run('title. hashtags (raw #Tags)', withTitle((f) => (f.hashtags ?? []).join(' ')));
await run('title. tags(12) + hashtags', withTitle((f) => [...tagList(f), ...(f.hashtags ?? []).map(hashtagWords)].join(', ')));

header('chapters');
for (const n of [150, 300, 600]) await run(`title. chapters ≤${n} chars`, withTitle((f) => chaptersText(f, { maxChars: n })));
await run('title. chapters ≤300 keep generic', withTitle((f) => chaptersText(f, { maxChars: 300, dropGeneric: false })));
await run('each chapter alone (first 8)', (f) => [cardText(f), ...(f.chapters ?? []).map(clean).filter(Boolean).slice(0, 8)]);
await run('each chapter as "title. chapter" (first 8)', (f) => [cardText(f), ...(f.chapters ?? []).map(clean).filter(Boolean).slice(0, 8).map((c) => join(titleOf(f), c))]);

header('category as text');
await run('[card. category]', (f) => [join(cardText(f), f.category)]);
await run('["category: title — channel"]', (f) => [`${f.category}: ${cardText(f)}`]);
await run('[card, "title. category"]', withTitle((f) => f.category));
await run('[card, "title. tags(12)"] (reference)', withTitle((f) => tagsText(f)));
await run('[card, "title. tags(12), category"]', withTitle((f) => [tagsText(f), f.category].filter(Boolean).join(', ')));
await run('[card, "title. category, tags(12)"]', withTitle((f) => [f.category, tagsText(f)].filter(Boolean).join(', ')));
