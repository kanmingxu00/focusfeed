/**
 * Corpus access for experiments.
 *
 * The development split lives in eval/corpus. Topics marked "holdout" in eval/topics.json,
 * and the videos collected for them, are kept outside the project and are only readable when
 * FOCUSFEED_HOLDOUT_DIR is set — scoring must be designed without ever looking at them.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './embed.mjs';

const readJsonl = (path) => readFileSync(path, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));

export function loadTopics(split = 'dev') {
  const { topics } = JSON.parse(readFileSync(join(ROOT, 'eval/topics.json'), 'utf8'));
  return split === 'all' ? topics : topics.filter((t) => t.split === split);
}

/** Videos with `labels: { [topicKey]: 'yes' | 'borderline' }` (a missing key means "no"). */
export function loadVideos(split = 'dev') {
  if (split === 'dev') return readJsonl(join(ROOT, 'eval/corpus/dev.jsonl'));
  const dir = process.env.FOCUSFEED_HOLDOUT_DIR;
  if (!dir || !existsSync(join(dir, 'all.jsonl'))) throw new Error('The holdout split is not available in this environment.');
  const all = readJsonl(join(dir, 'all.jsonl'));
  return split === 'all' ? all : all.filter((v) => v.split === split);
}

/** channelId → { title, recent: [{ videoId, title, description }] } (the channel's latest uploads). */
export function loadChannels(split = 'dev') {
  const path = split === 'dev' ? join(ROOT, 'eval/corpus/channels.dev.json') : join(process.env.FOCUSFEED_HOLDOUT_DIR ?? '', 'channels.json');
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * What the extension can see at each tier. Experiments must only use what fieldsFor() returns.
 *  card            a feed card: title and channel name (free)
 *  card+snippet    a search-result card: also YouTube's description snippet (free)
 *  card+channel    card plus the channel's public RSS feed: its ~15 latest uploads with descriptions
 *                  (one 33 KB request per channel, cacheable for days). If the video itself is among
 *                  them, its own description comes along for free as `channelSelf`.
 *  watch           the watch page: description, tags, category, chapters, hashtags, game/music box (free)
 *  watch+comments  watch plus the top comments (one extra request, or free once YouTube has loaded them)
 *  watch+channel   watch plus the channel's recent uploads
 *  watch+transcript watch plus the start of the transcript (one extra request whose size grows with
 *                  video length, roughly 10 KB per minute; about 80% of videos have one)
 *  watch+all       everything
 */
const CARD = ['title', 'channel'];
const WATCH = [...CARD, 'description', 'tags', 'category', 'chapters', 'hashtags', 'rich', 'lengthSeconds'];
export const TIERS = {
  card: CARD,
  'card+snippet': [...CARD, 'snippet'],
  'card+channel': [...CARD, 'channelRecent', 'channelSelf'],
  watch: WATCH,
  'watch+comments': [...WATCH, 'comments'],
  'watch+channel': [...WATCH, 'channelRecent'],
  'watch+transcript': [...WATCH, 'transcript'],
  'watch+all': [...WATCH, 'comments', 'channelRecent', 'transcript'],
};

export function fieldsFor(video, tier, channels = {}) {
  const allowed = TIERS[tier];
  if (!allowed) throw new Error(`Unknown tier "${tier}". Use one of: ${Object.keys(TIERS).join(', ')}`);
  const all = {
    title: video.title,
    channel: video.channel,
    snippet: video.search?.snippet ?? '',
    description: video.description ?? '',
    tags: video.tags ?? [],
    category: video.category ?? '',
    chapters: video.chapters ?? [],
    hashtags: video.hashtags ?? [],
    rich: video.richMetadata ?? [],
    lengthSeconds: video.lengthSeconds ?? 0,
    comments: (video.comments ?? []).map((c) => ({ text: c.text, likes: c.likes })),
    // the first 6,000 characters of the transcript ('' when the video has none)
    transcript: video.transcript ?? '',
    // the channel's other recent uploads (never the video itself): [{ title, description }]
    channelRecent: (channels[video.channelId]?.recent ?? []).filter((r) => r.videoId !== video.videoId).map((r) => ({ title: r.title, description: r.description })),
    // this video's own feed entry when it is one of the channel's latest uploads, else null
    channelSelf: (() => { const r = (channels[video.channelId]?.recent ?? []).find((x) => x.videoId === video.videoId); return r ? { title: r.title, description: r.description } : null; })(),
  };
  return Object.fromEntries(allowed.map((name) => [name, all[name]]));
}
