import { fingerprint } from './math';
import { SCORING } from './params';
import type { VideoMeta } from './types';

export function cleanText(text: string | undefined): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** "#PythonForBeginners" → "Python For Beginners". */
export function hashtagWords(hashtag: string): string {
  return cleanText(hashtag.replace(/^#/, '').replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2'));
}

/** What a feed card says about a video: "title — channel". This text exists for every video. */
export function cardText(meta: Pick<VideoMeta, 'title' | 'channel'>): string {
  const title = cleanText(meta.title);
  const channel = cleanText(meta.channel);
  return channel ? `${title} — ${channel}` : title;
}

export type WatchSource = 'category' | 'tags' | 'description';

/**
 * The texts only a watch page can provide. Each repeats the card text so the model reads the field
 * in the context of the title; nothing is cleaned out of descriptions, because link lines and
 * channel boilerplate often name the topic.
 */
export function watchTexts(meta: VideoMeta): { source: WatchSource; text: string }[] {
  const card = cardText(meta);
  const texts: { source: WatchSource; text: string }[] = [];

  const category = cleanText(meta.category);
  if (category) texts.push({ source: 'category', text: `${category}: ${card}` });

  const tags = (meta.tags ?? []).map(cleanText).filter(Boolean).slice(0, SCORING.maxTags);
  const hashtags = (meta.hashtags ?? []).map(hashtagWords).filter(Boolean);
  const tagList = [...tags, ...hashtags].join(', ');
  if (tagList) texts.push({ source: 'tags', text: `${card}. ${tagList}` });

  const description = cleanText(meta.description).slice(0, SCORING.descriptionChars).trim();
  if (description) texts.push({ source: 'description', text: `${card}. ${description}` });
  return texts;
}

/**
 * The start of a transcript as chunks the model can read whole, or [] when it is not usable speech.
 * Chunks end at a word boundary where one is reasonably close.
 */
export function transcriptChunks(transcript: string | undefined): string[] {
  const text = cleanText(transcript).slice(0, SCORING.transcriptChars);
  const distinct = new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  if (distinct.size < SCORING.transcriptMinDistinctWords) return [];

  const size = SCORING.transcriptChunk;
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > size) {
    let cut = rest.lastIndexOf(' ', size);
    if (cut < size * 0.6) cut = size;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.slice(0, SCORING.transcriptMaxChunks).filter((chunk, i) => i === 0 || chunk.length >= SCORING.transcriptMinChunk);
}

/** The titles of a channel's recent uploads: cleaned, without repeats, capped. */
export function uploadTitles(meta: Pick<VideoMeta, 'channelRecent'>): string[] {
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const upload of meta.channelRecent ?? []) {
    const title = cleanText(upload.title);
    if (!title || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
    if (titles.length >= SCORING.channelUploads) break;
  }
  return titles;
}

export type CacheNamespace = 'video' | 'topic' | 'suggestion' | 'reference' | 'channel' | 'adhoc';

/**
 * Cache key: namespace + fingerprint of the exact text embedded. A vector depends on its text (and very
 * slightly on what else was in its batch), so the key carries no video id: the cache never records which
 * videos were on screen, and a title seen in two places is embedded once. The namespace decides how long
 * an entry is kept.
 */
export function cacheKey(namespace: CacheNamespace, text: string): string {
  return `${namespace}:${fingerprint(text)}`;
}

/** Fingerprint of everything about a video that can change how it is judged. */
export function metadataFingerprint(meta: VideoMeta): string {
  return fingerprint(
    [meta.surface ?? 'card', cardText(meta), ...watchTexts(meta).map((t) => t.text), ...transcriptChunks(meta.transcript), ...uploadTitles(meta)].join('\n'),
  );
}
