import { describe, expect, it } from 'vitest';
import { Classifier } from '@/engine/classifier';
import { EmbeddingService } from '@/engine/embedding-service';
import { KnowledgeBase } from '@/engine/kb';
import { MemoryVectorCache } from '@/engine/memory-cache';
import { DEFAULT_THRESHOLD, SCORING } from '@/engine/params';
import { REFERENCE_CORPUS } from '@/engine/reference-corpus';
import { blockOnlyThreshold } from '@/engine/resolution';
import { cacheKey, transcriptChunks } from '@/engine/text';
import type { ClassifierConfig, VideoMeta } from '@/engine/types';
import { FakeEmbedder } from '../helpers/fake-embedder';

/**
 * Orchestration tests with a toy embedder (texts sharing words are similar) and an empty knowledge
 * base. Scores are read from the classifier rather than hard-coded, so these tests describe behaviour,
 * not the tuning of the real model (that is what tests/classification is for).
 */
function setup() {
  const embedder = new FakeEmbedder(512);
  const classifier = new Classifier(new EmbeddingService(embedder, new MemoryVectorCache()), async () => KnowledgeBase.empty());
  return { embedder, classifier };
}

const TOPIC = 'kubernetes cluster networking';
const config = (patch: Partial<ClassifierConfig> = {}): ClassifierConfig => ({
  allow: [TOPIC],
  block: [],
  threshold: 0,
  channelOverrides: [],
  videoOverrides: [],
  ...patch,
});

const onTopic: VideoMeta = { videoId: 'aaaaaaaaaaa', title: 'Kubernetes cluster networking deep dive', channel: 'Infra' };
const offTopic: VideoMeta = { videoId: 'bbbbbbbbbbb', title: 'Funny cats being cats compilation', channel: 'Pets' };
const halfTopic: VideoMeta = { videoId: 'hhhhhhhhhhh', title: 'Kubernetes on a tiny budget this weekend', channel: 'Tinkerer' };

/**
 * A transcript that counts as speech: the words, repeated, with enough distinct filler words inside
 * the part of a transcript that is read.
 */
function speech(words: string): string {
  const text = Array.from({ length: SCORING.transcriptMinDistinctWords * 2 }, (_, i) => `${words} w${i} x${i}`).join(' ');
  if (transcriptChunks(text).length === 0) throw new Error('test fixture is not long or varied enough to count as speech');
  return text;
}

/** The relevance of a video for a topic, whatever the threshold. */
async function scoreOf(classifier: Classifier, video: VideoMeta, topic = TOPIC): Promise<number> {
  const [verdict] = await classifier.classify([video], config({ allow: [topic], threshold: -1e9 }));
  return verdict!.allow!.score;
}

describe('Classifier: whitelist and blacklist', () => {
  it('shows on-topic videos and hides off-topic ones', async () => {
    const { classifier } = setup();
    const [on, off] = [await scoreOf(classifier, onTopic), await scoreOf(classifier, offTopic)];
    expect(on).toBeGreaterThan(off + 2);
    const [a, b] = await classifier.classify([onTopic, offTopic], config({ threshold: (on + off) / 2 }));
    expect(a).toMatchObject({ allowed: true, reason: 'match', allow: { topic: TOPIC }, block: null });
    expect(b).toMatchObject({ allowed: false, reason: 'no-match' });
  });

  it('with only "never show" topics it hides just the matches', async () => {
    const { classifier } = setup();
    const cats = 'funny cats compilation';
    const cut = ((await scoreOf(classifier, offTopic, cats)) + (await scoreOf(classifier, onTopic, cats))) / 2;
    // In blocklist-only mode the slider is mirrored around the default (stricter hides more).
    const [a, b] = await classifier.classify([onTopic, offTopic], config({ allow: [], block: [cats], threshold: 2 * DEFAULT_THRESHOLD - cut }));
    expect(a).toMatchObject({ allowed: true, reason: 'not-blocked', allow: null });
    expect(b).toMatchObject({ allowed: false, reason: 'blocked-topic', block: { topic: cats } });
  });

  it('a "never show" topic wins when a video matches both lists about equally', async () => {
    const { classifier } = setup();
    const video: VideoMeta = { videoId: 'ccccccccccc', title: 'Kubernetes cluster networking drama explained' };
    const [verdict] = await classifier.classify(
      [video],
      config({ allow: ['kubernetes cluster networking explained'], block: ['kubernetes cluster networking drama'], threshold: -1e9 }),
    );
    expect(verdict).toMatchObject({ allowed: false, reason: 'blocked-topic' });
    expect(verdict!.allow).not.toBeNull();
  });

  it('a clearly stronger "show me" match survives a weak "never show" match', async () => {
    const { classifier } = setup();
    const [verdict] = await classifier.classify([onTopic], config({ block: ['funny cats compilation'], threshold: -1e9 }));
    expect(verdict).toMatchObject({ allowed: true, reason: 'match' });
  });

  it('a stricter threshold never allows more', async () => {
    const { classifier } = setup();
    const videos = [onTopic, offTopic, halfTopic];
    let previous = videos.length;
    for (const threshold of [-1e9, 0, 2, 4, 6, 8, 1e9]) {
      const shown = (await classifier.classify(videos, config({ threshold }))).filter((v) => v.allowed).length;
      expect(shown).toBeLessThanOrEqual(previous);
      previous = shown;
    }
    expect(previous).toBe(0);
  });

  it('ignores blank and duplicate topics; with no topics at all nothing is hidden', async () => {
    const { classifier, embedder } = setup();
    const [a] = await classifier.classify([onTopic], config({ allow: ['  ', TOPIC, 'kubernetes  cluster networking'], threshold: -1e9 }));
    expect(a).toMatchObject({ allowed: true, reason: 'match' });
    const before = embedder.textCount;
    const [b] = await classifier.classify([offTopic], config({ allow: [], block: [] }));
    expect(b).toMatchObject({ allowed: true, reason: 'not-blocked', allow: null, block: null });
    const [c] = await classifier.classify([offTopic], config({ allow: ['  '], block: [' '] }));
    expect(c).toMatchObject({ allowed: true, reason: 'not-blocked', allow: null, block: null });
    expect(embedder.textCount).toBe(before);
    const ranked = await classifier.scoreText('cluster networking', { allow: [TOPIC, 'kubernetes  cluster networking', '  '], block: [], threshold: 0 });
    expect(ranked.allow.map((m) => m.topic)).toEqual([TOPIC]);
  });

  it('a video with no text at all matches nothing', async () => {
    const { classifier } = setup();
    const [verdict] = await classifier.classify([{ videoId: 'eeeeeeeeeee', title: '  ' }], config({ threshold: -1e9 }));
    expect(verdict).toMatchObject({ allowed: false, reason: 'no-match', allow: null, block: null });
  });
});

describe('Classifier: explicit overrides', () => {
  it('decide without running the model', async () => {
    const { classifier, embedder } = setup();
    const verdicts = await classifier.classify(
      [onTopic, offTopic],
      config({
        videoOverrides: [{ videoId: onTopic.videoId, label: '', mode: 'block' }],
        channelOverrides: [{ key: 'pets', label: '', mode: 'allow' }],
      }),
    );
    expect(verdicts[0]).toMatchObject({ allowed: false, reason: 'video-override', allow: null, block: null });
    expect(verdicts[1]).toMatchObject({ allowed: true, reason: 'channel-override', allow: null });
    expect(embedder.textCount).toBe(0);
  });

  it('beat a "never show" topic, and still report scores in debug mode', async () => {
    const { classifier } = setup();
    const cfg = config({ allow: [], block: ['funny cats compilation'], threshold: 1e9, videoOverrides: [{ videoId: offTopic.videoId, label: '', mode: 'allow' }] });
    expect((await classifier.classify([offTopic], cfg))[0]).toMatchObject({ allowed: true, reason: 'video-override', block: null });
    const [debug] = await classifier.classify([offTopic], cfg, { alwaysScore: true });
    expect(debug).toMatchObject({ allowed: true, reason: 'video-override' });
    expect(debug!.block).not.toBeNull();
  });
});

describe('Classifier: evidence', () => {
  it('embeds each text once, however often topics and strictness change', async () => {
    const { classifier, embedder } = setup();
    await classifier.classify([onTopic, offTopic], config());
    // lexicon names (to see whether the topic is one of them) + the topic + reference titles + 2 card texts
    const afterFirst = embedder.textCount;
    expect(afterFirst).toBeGreaterThanOrEqual(1 + REFERENCE_CORPUS.length + 2);

    await classifier.classify([onTopic, offTopic], config({ threshold: 5 }));
    expect(embedder.textCount).toBe(afterFirst);

    await classifier.classify([onTopic, offTopic], config({ allow: ['zebra migration'], block: [TOPIC] }));
    // Only the one new topic was embedded; a topic moved between lists is not prepared again.
    expect(embedder.textCount).toBe(afterFirst + 1);
  });

  it('a watch page uses tags, category and description; a card ignores them', async () => {
    const { classifier } = setup();
    const thin: VideoMeta = { videoId: 'ddddddddddd', title: 'You will not believe this' };
    const rich: VideoMeta = { ...thin, videoId: 'eeeeeeeeeee', tags: ['kubernetes', 'cluster', 'networking'] };
    const card = await scoreOf(classifier, thin);
    expect(await scoreOf(classifier, rich)).toBeCloseTo(card, 5); // still a card
    const watch = await classifier.classify([{ ...rich, surface: 'watch' }], config({ threshold: -1e9 }));
    expect(watch[0]!.allow!.score).toBeGreaterThan(card + 1);
    expect(watch[0]!.allow!.via).toContain('tags');
  });

  it('a card just under the threshold asks for the channel, and the channel can lift it', async () => {
    const { classifier } = setup();
    const own = await scoreOf(classifier, halfTopic);
    const threshold = own + SCORING.channelBand / 2; // inside the close-call band
    const [first] = await classifier.classify([halfTopic], config({ threshold }));
    expect(first).toMatchObject({ allowed: false, wants: ['channel'] });

    const onTopicChannel = { ...halfTopic, channelRecent: Array.from({ length: 5 }, (_, i) => ({ title: `Kubernetes cluster networking part ${i + 1}` })) };
    const [lifted] = await classifier.classify([onTopicChannel], config({ threshold }));
    expect(lifted!.wants).toBeUndefined();
    expect(lifted!.allow!.score).toBeGreaterThan(own);
    expect(lifted).toMatchObject({ allowed: true, allow: { via: 'channel uploads' } });

    const offTopicChannel = { ...halfTopic, channelRecent: [{ title: 'Baking bread at home' }, { title: 'My garden tour' }] };
    const [same] = await classifier.classify([offTopicChannel], config({ threshold }));
    expect(same!.allow!.score).toBeCloseTo(own, 5); // a channel can raise a score, never lower it
    expect(same).toMatchObject({ allowed: false });
    expect(same!.wants).toBeUndefined();
  });

  it('cards far from the threshold, or already shown, ask for nothing', async () => {
    const { classifier } = setup();
    const own = await scoreOf(classifier, halfTopic);
    for (const threshold of [own - 0.5, own + SCORING.channelBand + 0.5]) {
      const [verdict] = await classifier.classify([halfTopic], config({ threshold }));
      expect(verdict!.wants).toBeUndefined();
    }
  });

  it('asks only for evidence that could change the outcome', async () => {
    const { classifier } = setup();
    const near = 'kubernetes budget weekend';
    const own = await scoreOf(classifier, halfTopic, near);
    const threshold = own + SCORING.channelBand / 2;
    // Already shown by another topic: lifting the near miss cannot change that.
    expect(await scoreOf(classifier, halfTopic, 'kubernetes tiny budget weekend')).toBeGreaterThan(threshold);
    const [shown] = await classifier.classify([halfTopic], config({ allow: [near, 'kubernetes tiny budget weekend'], threshold }));
    expect(shown).toMatchObject({ allowed: true });
    expect(shown!.wants).toBeUndefined();
    // Hidden for want of a match, with only a never-show topic near its bar: a lift could only hide it more.
    const [hidden] = await classifier.classify([halfTopic], config({ allow: ['zebra migration'], block: [near], threshold }));
    expect(hidden).toMatchObject({ allowed: false });
    expect(hidden!.wants).toBeUndefined();
    // Shown, with a never-show topic near its bar: the channel could hide it, so it is worth asking.
    const [atRisk] = await classifier.classify([halfTopic], config({ allow: ['kubernetes tiny budget weekend'], block: [near], threshold }));
    expect(atRisk).toMatchObject({ allowed: true, wants: ['channel'] });
  });

  it('with only "never show" topics the close calls are centred on the mirrored bar', async () => {
    const { classifier } = setup();
    const near = 'kubernetes budget weekend';
    const own = await scoreOf(classifier, halfTopic, near);
    // At a strict setting the never-show bar is low: the score sits just under it, so it is a close call.
    const strict = 2 * DEFAULT_THRESHOLD - (own + SCORING.channelBand / 2);
    expect(blockOnlyThreshold(strict)).toBeCloseTo(own + SCORING.channelBand / 2, 9);
    const [close] = await classifier.classify([halfTopic], config({ allow: [], block: [near], threshold: strict }));
    expect(close).toMatchObject({ allowed: true, reason: 'not-blocked', wants: ['channel'] });
    // The un-mirrored slider value would put the bar elsewhere: no lookup there.
    const [far] = await classifier.classify([halfTopic], config({ allow: [], block: [near], threshold: own + SCORING.channelBand / 2 + 5 }));
    expect(far!.wants).toBeUndefined();
  });

  it('above its band, evidence can raise a never-show topic but never touches a show-me topic', async () => {
    const { classifier } = setup();
    const uploads = Array.from({ length: 5 }, (_, i) => ({ title: `Kubernetes cluster networking budget weekend ${i}` }));
    const own = await scoreOf(classifier, halfTopic);
    const threshold = own - 1; // both topics score above their band
    const [plain] = await classifier.classify([halfTopic], config({ allow: [TOPIC], block: [TOPIC + ' budget'], threshold }));
    const [withChannel] = await classifier.classify([{ ...halfTopic, channelRecent: uploads }], config({ allow: [TOPIC], block: [TOPIC + ' budget'], threshold }));
    expect(withChannel!.allow!.score).toBeCloseTo(plain!.allow!.score, 9);
    expect(withChannel!.block!.score).toBeGreaterThan(plain!.block!.score);
    expect(withChannel!.block!.via).toContain('channel uploads');

    // The same for a transcript on the watch page, which could otherwise also lower a score.
    const page: VideoMeta = { ...halfTopic, surface: 'watch' };
    const lists = config({ allow: [TOPIC], block: [TOPIC + ' budget'], threshold });
    const [bare] = await classifier.classify([{ ...page, transcript: '' }], lists);
    const [against] = await classifier.classify([{ ...page, transcript: speech('sourdough baking flour oven') }], lists);
    const [supporting] = await classifier.classify([{ ...page, transcript: speech('kubernetes cluster networking budget') }], lists);
    expect(against!.block!.score).toBeCloseTo(bare!.block!.score, 9);
    expect(against!.allow!.score).toBeCloseTo(bare!.allow!.score, 9);
    expect(supporting!.block!.score).toBeGreaterThan(bare!.block!.score);
    expect(supporting!.allow!.score).toBeCloseTo(bare!.allow!.score, 9);
  });

  it('a watch page near the threshold asks for the transcript, which then counts as a second opinion', async () => {
    const { classifier } = setup();
    const page: VideoMeta = { ...halfTopic, surface: 'watch', tags: ['weekend project'] };
    const [bare] = await classifier.classify([page], config({ threshold: -1e9 }));
    const own = bare!.allow!.score;
    const threshold = own + SCORING.transcriptBand / 2;
    const [first] = await classifier.classify([page], config({ threshold }));
    expect(first).toMatchObject({ allowed: false });
    expect(first!.wants).toContain('transcript');

    const [supported] = await classifier.classify([{ ...page, transcript: speech('kubernetes cluster networking') }], config({ threshold }));
    expect(supported!.wants ?? []).not.toContain('transcript');
    expect(supported!.allow!.score).toBeGreaterThan(own);
    expect(supported!.allow!.via).toContain('transcript');

    const [contradicted] = await classifier.classify([{ ...page, transcript: speech('sourdough baking flour oven') }], config({ threshold: own - SCORING.transcriptBand / 2 }));
    expect(contradicted!.allow!.score).toBeLessThan(own); // unlike a channel, a transcript can also count against

    const [unusable] = await classifier.classify([{ ...page, transcript: 'la la la' }], config({ threshold }));
    expect(unusable!.allow!.score).toBeCloseTo(own, 5); // too little speech: exactly neutral
    expect(unusable!.wants ?? []).not.toContain('transcript'); // and it is not asked for again
  });

  it('a watch page also takes the channel into account, as the feed does', async () => {
    const { classifier } = setup();
    const page: VideoMeta = { ...halfTopic, surface: 'watch' };
    const own = await scoreOf(classifier, halfTopic);
    const threshold = own + SCORING.channelBand / 2;
    const [first] = await classifier.classify([page], config({ threshold }));
    expect(first!.wants).toContain('channel');
    const channelRecent = Array.from({ length: 5 }, (_, i) => ({ title: `Kubernetes cluster networking part ${i + 1}` }));
    const [lifted] = await classifier.classify([{ ...page, channelRecent }], config({ threshold }));
    expect(lifted!.allow!.score).toBeGreaterThan(own);
    expect(lifted!.allow!.via).toContain('channel uploads');
  });

  it('text in a crowded neighbourhood of the knowledge base scores lower', async () => {
    const embedder = new FakeEmbedder(512);
    const crowdNames = ['cluster networking', 'kubernetes networking', 'kubernetes cluster', 'networking deep dive', 'cluster deep dive'];
    const vectors = await embedder.embed(crowdNames);
    const names = new Int8Array(crowdNames.length * 512);
    const nameScales = vectors.map((v, t) => {
      const scale = Math.max(...Array.from(v, Math.abs)) / 127;
      v.forEach((x, i) => (names[t * 512 + i] = Math.round(x / scale)));
      return scale;
    });
    const crowded = new KnowledgeBase({ dims: 512, nameScales, topics: crowdNames.map((name) => ({ name, aliases: [], terms: [] })), names });
    const classify = (kb: KnowledgeBase) =>
      new Classifier(new EmbeddingService(new FakeEmbedder(512), new MemoryVectorCache()), async () => kb).classify([onTopic], config({ threshold: -1e9 }));
    const [alone] = await classify(KnowledgeBase.empty(512));
    const [inCrowd] = await classify(crowded);
    expect(inCrowd!.allow!.score).toBeLessThan(alone!.allow!.score - 0.1);
  });
});

describe('Classifier: playground and explanations', () => {
  it('scoreText ranks every topic on both lists and resolves the outcome', async () => {
    const { classifier } = setup();
    const result = await classifier.scoreText('cat videos compilation', { allow: [TOPIC, 'cat videos'], block: ['zebra migration'], threshold: -1e9 });
    expect(result.allow.map((s) => s.topic)).toEqual(['cat videos', TOPIC]);
    expect(result.block.map((s) => s.topic)).toEqual(['zebra migration']);
    expect(result).toMatchObject({ allowed: true, reason: 'match' });
    expect(await classifier.scoreText('   ', { allow: ['x'], block: [], threshold: 1 })).toMatchObject({ allowed: false, allow: [] });
  });

  it('explains how a topic is understood', async () => {
    const { classifier } = setup();
    const known = await classifier.explainTopic('System Design');
    expect(known.matched).toBe('system design');
    expect(known.related.length).toBeGreaterThan(3);
    expect(await classifier.explainTopic('competitive sheep shearing')).toMatchObject({ matched: null, related: [] });
  });

  it('takes related terms from the knowledge base when the lexicon has none', async () => {
    const embedder = new FakeEmbedder(512);
    const kb = new KnowledgeBase({ dims: 512, nameScales: [1], topics: [{ name: 'mukbang', aliases: ['eating show'], terms: ['seafood boil', 'spicy noodles'] }], names: new Int8Array(512) });
    const classifier = new Classifier(new EmbeddingService(embedder, new MemoryVectorCache()), async () => kb);
    expect(await classifier.explainTopic('Eating Shows')).toMatchObject({ matched: 'mukbang', related: ['seafood boil', 'spicy noodles'] });
    // Terms are embedded in the context of the typed topic.
    expect(embedder.calls.flat()).toContain('Eating Shows: seafood boil');
    const [verdict] = await classifier.classify([{ videoId: 'kkkkkkkkkkk', title: 'Giant seafood boil with extra butter' }], config({ allow: ['Eating Shows'], threshold: -1e9 }));
    expect(verdict!.allow!.via).toBe('seafood boil');
  });

  it('a topic the knowledge base knows exactly is never given a neighbouring lexicon entry\'s terms', async () => {
    const kb = new KnowledgeBase({ dims: 512, nameScales: [1], topics: [{ name: 'cycling', aliases: ['biking'], terms: ['FTP test', 'Zwift'] }], names: new Int8Array(512) });
    const classifier = new Classifier(new EmbeddingService(new FakeEmbedder(512), new MemoryVectorCache()), async () => kb);
    expect(await classifier.explainTopic('cycling')).toMatchObject({ matched: 'cycling', related: ['FTP test', 'Zwift'] });
    expect(await classifier.explainTopic('running')).toMatchObject({ matched: 'running' });
    expect((await classifier.explainTopic('running')).related).not.toContain('Zwift');
  });
});

describe('Classifier: topic suggestions for the block screen', () => {
  /** A knowledge base of these topics, with the toy embedder's vectors packed as the real one packs them. */
  async function knowledgeBase(topics: { name: string; aliases?: string[]; terms?: string[] }[]) {
    const vectors = await new FakeEmbedder(512).embed(topics.map((t) => t.name));
    const names = new Int8Array(topics.length * 512);
    const nameScales = vectors.map((v, t) => {
      const scale = Math.max(...Array.from(v, Math.abs)) / 127;
      v.forEach((x, i) => (names[t * 512 + i] = Math.round(x / scale)));
      return scale;
    });
    return new KnowledgeBase({ dims: 512, nameScales, topics: topics.map((t) => ({ name: t.name, aliases: t.aliases ?? [], terms: t.terms ?? [] })), names });
  }

  async function withKnowledgeBase(topics: { name: string; aliases?: string[]; terms?: string[] }[]) {
    const kb = await knowledgeBase(topics);
    return new Classifier(new EmbeddingService(new FakeEmbedder(512), new MemoryVectorCache()), async () => kb);
  }

  const bread: VideoMeta = { videoId: 'sssssssssss', title: 'Sourdough bread: a sourdough starter guide', channel: 'Bakery' };
  const KB_TOPICS = [{ name: 'sourdough bread', aliases: ['levain'] }, { name: 'starter guide' }, { name: 'bread' }, { name: 'kubernetes networking' }];

  /** The video's score for each topic, alone on the "show me" list. */
  async function scores(classifier: Classifier, topics: string[]): Promise<Record<string, number>> {
    const entries = await Promise.all(
      topics.map(async (topic) => [topic, (await classifier.classify([bread], config({ allow: [topic], threshold: -1e9 })))[0]!.allow!.score] as const),
    );
    return Object.fromEntries(entries);
  }

  const shown = async (classifier: Classifier, cfg: ClassifierConfig) => (await classifier.classify([bread], cfg))[0]!.allowed;

  it('offers the named topics nearest a hidden video, nearest first, and each one gets it shown', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide', 'bread', TOPIC]);
    // Strict enough to hide the video for the user's own topic, loose enough for every candidate.
    const threshold = Math.min(s['sourdough bread']!, s['starter guide']!, s.bread!) - 0.01;
    expect(s[TOPIC]!).toBeLessThan(threshold);
    const cfg = config({ threshold });
    expect(await shown(classifier, cfg)).toBe(false);

    const suggested = await classifier.suggestTopics(bread, cfg);
    expect(suggested[0]).toBe('sourdough bread');
    for (const topic of suggested) expect(await shown(classifier, { ...cfg, allow: [...cfg.allow, topic] })).toBe(true);
    // "bread" would show it too, but its name is much further from the video than the nearest one.
    expect(await shown(classifier, { ...cfg, allow: [...cfg.allow, 'bread'] })).toBe(true);
    expect(suggested).not.toContain('bread');
    expect(await classifier.suggestTopics(bread, cfg, { limit: 1 })).toEqual(['sourdough bread']);
  });

  it('never offers a topic already on a list, also when it was typed under another name', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide', 'levain']);
    const threshold = Math.min(s['sourdough bread']!, s['starter guide']!) - 0.01;
    // "levain" is the knowledge base's "sourdough bread" by another name; typed, it says nothing about this title.
    expect(s.levain!).toBeLessThan(threshold);
    const suggested = await classifier.suggestTopics(bread, config({ allow: ['levain'], threshold }));
    expect(suggested).not.toContain('sourdough bread');
    expect(suggested).toContain('starter guide');
    // Stricter than "starter guide" can reach: adding it would not show the video, so it is not offered.
    expect(await classifier.suggestTopics(bread, config({ allow: ['levain'], threshold: s['starter guide']! + 0.01 }))).toEqual([]);
  });

  it('never offers a never-show topic under another name', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide', 'bread']);
    // "bread" on the never-show list, but matching this video too weakly to be what hides it.
    const threshold = (Math.max(s.bread!, s['starter guide']!) + s['sourdough bread']!) / 2;
    expect(s.bread!).toBeLessThan(threshold);
    const cfg = config({ block: ['bread'], threshold });
    const [verdict] = await classifier.classify([bread], cfg);
    expect(verdict).toMatchObject({ allowed: false, reason: 'no-match' });
    expect(await shown(classifier, { ...cfg, allow: [...cfg.allow, 'sourdough bread'] })).toBe(true);
    expect(await classifier.suggestTopics(bread, cfg)).not.toContain('sourdough bread');
    expect(await classifier.suggestTopics(bread, config({ threshold }))).toContain('sourdough bread');
  });

  it('offers nothing for a video that is shown, hidden by a never-show topic, or without "show me" topics', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide']);
    const threshold = Math.min(s['sourdough bread']!, s['starter guide']!) - 0.01;
    expect(await classifier.suggestTopics(bread, config({ allow: ['sourdough starter'], threshold: -1e9 }))).toEqual([]);
    expect(await classifier.suggestTopics(bread, config({ block: ['sourdough starter guide'], threshold }))).toEqual([]);
    // Hidden by "bread", although "starter guide" (the nearest topic not on a list) would beat it: the
    // never-show list stays the user's decision.
    const weak = await scores(classifier, ['bread', 'starter guide']);
    expect(weak['starter guide']!).toBeGreaterThan(weak.bread!);
    const byNeverShow = config({ allow: ['levain'], block: ['bread'], threshold: weak.bread! - 0.01 });
    expect(await classifier.suggestTopics(bread, { ...byNeverShow, block: [] })).toEqual(['starter guide']);
    expect((await classifier.classify([bread], byNeverShow))[0]).toMatchObject({ allowed: false, reason: 'blocked-topic' });
    expect(await classifier.suggestTopics(bread, byNeverShow)).toEqual([]);
    expect(await classifier.suggestTopics(bread, config({ allow: [], block: ['kubernetes'], threshold }))).toEqual([]);
    expect(await classifier.suggestTopics({ videoId: 'eeeeeeeeeee', title: '  ' }, config({ threshold }))).toEqual([]);
  });

  it('offers nothing for a video an override decides, whatever its scores', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide']);
    const cfg = config({ threshold: Math.min(s['sourdough bread']!, s['starter guide']!) - 0.01 });
    expect(await classifier.suggestTopics(bread, cfg)).not.toEqual([]);
    const channel = { ...cfg, channelOverrides: [{ key: 'Bakery', label: '', mode: 'block' as const }] };
    const video = { ...cfg, videoOverrides: [{ videoId: bread.videoId, label: '', mode: 'block' as const }] };
    // Adding a topic could never show these: an override beats every topic.
    expect((await classifier.classify([bread], { ...channel, allow: [...cfg.allow, 'sourdough bread'] }))[0]).toMatchObject({ allowed: false, reason: 'channel-override' });
    expect(await classifier.suggestTopics(bread, channel)).toEqual([]);
    expect(await classifier.suggestTopics(bread, video)).toEqual([]);
  });

  it('never offers another name of a listed topic\'s lexicon entry: its names are synonyms', async () => {
    // "startups" is the lexicon entry "entrepreneurship": same terms, another name. Typed "startup", it is the
    // knowledge base's "startups" (by its alias), and still that entry.
    const classifier = await withKnowledgeBase([{ name: 'entrepreneurship' }, { name: 'startups', aliases: ['startup'] }, { name: 'bread' }]);
    expect(await classifier.explainTopic('startup')).toMatchObject({ matched: 'startups' });
    const pitch: VideoMeta = { videoId: 'ppppppppppp', title: 'Entrepreneurship: a business case study', channel: 'Founders' };
    const score = async (topic: string) => (await classifier.classify([pitch], config({ allow: [topic], threshold: -1e9 })))[0]!.allow!.score;
    const [entrepreneurship, startups] = [await score('entrepreneurship'), await score('startups')];
    const threshold = (entrepreneurship + startups) / 2;
    expect(await classifier.suggestTopics(pitch, config({ threshold }))).toContain('entrepreneurship');
    for (const typed of ['startups', 'startup']) {
      expect(await score(typed)).toBeLessThan(threshold);
      expect(await classifier.suggestTopics(pitch, config({ allow: [typed], threshold }))).not.toContain('entrepreneurship');
      // The same on the never-show list, where offering it would put the never-show topic on "show me" under another name.
      expect((await classifier.classify([pitch], config({ block: [typed], threshold })))[0]).toMatchObject({ reason: 'no-match' });
      expect(await classifier.suggestTopics(pitch, config({ block: [typed], threshold }))).not.toContain('entrepreneurship');
    }
  });

  describe('on a watch page', () => {
    const page: VideoMeta = { ...bread, surface: 'watch' };

    it('leaves out a candidate that still waits on the transcript, unless the caller will not look closer', async () => {
      const classifier = await withKnowledgeBase(KB_TOPICS);
      const own = (await classifier.classify([page], config({ allow: ['sourdough bread'], threshold: -1e9 })))[0]!.allow!.score;
      // Shown on the page alone, but close enough to the bar for the transcript to have its say.
      const threshold = own - SCORING.transcriptBand / 2;
      const cfg = config({ threshold });
      const added = (await classifier.classify([page], { ...cfg, allow: [...cfg.allow, 'sourdough bread'] }))[0]!;
      expect(added).toMatchObject({ allowed: true, wants: ['transcript'] });
      expect(await classifier.suggestTopics(page, cfg)).not.toContain('sourdough bread');
      expect(await classifier.suggestTopics(page, cfg, { deepCheck: false })).toContain('sourdough bread');

      // Once the transcript is in, it counts like any other evidence: one that agrees keeps the offer, one
      // that does not takes it away.
      const agrees = { ...page, transcript: speech('sourdough bread starter') };
      const disagrees = { ...page, transcript: speech('kubernetes cluster networking pods') };
      const after = async (video: VideoMeta) => (await classifier.classify([video], { ...cfg, allow: [...cfg.allow, 'sourdough bread'] }))[0]!.allowed;
      expect([await after(agrees), await after(disagrees)]).toEqual([true, false]);
      expect(await classifier.suggestTopics(agrees, cfg)).toContain('sourdough bread');
      expect(await classifier.suggestTopics(disagrees, cfg)).not.toContain('sourdough bread');
    });

    it('looks for candidates near the watch page\'s own texts, not just the title', async () => {
      const classifier = await withKnowledgeBase([...KB_TOPICS, { name: 'weekend trips' }]);
      const plain: VideoMeta = { videoId: 'wwwwwwwwwww', title: 'My weekend at home', channel: 'Home', surface: 'watch' };
      const described = { ...plain, description: 'Sourdough bread, sourdough bread, sourdough bread.' };
      const own = (await classifier.classify([described], config({ allow: ['sourdough bread'], threshold: -1e9 })))[0]!.allow!.score;
      const cfg = config({ threshold: own - SCORING.transcriptBand - 0.01 });
      expect((await classifier.classify([described], cfg))[0]).toMatchObject({ allowed: false, reason: 'no-match' });
      expect(await classifier.suggestTopics(described, cfg)).toContain('sourdough bread');
      // Without the description the title alone brings up only the name nearest to it.
      const piano = (await classifier.classify([plain], config({ allow: ['piano'], threshold: -1e9 })))[0]!.allow!.score;
      const hidden = config({ allow: ['piano'], threshold: piano + 0.01 });
      expect((await classifier.classify([plain], hidden))[0]).toMatchObject({ allowed: false, reason: 'no-match' });
      expect(await classifier.suggestTopics(plain, hidden)).toEqual(['weekend trips']);
    });
  });

  it('offers a topic even while a never-show topic awaits evidence: looking closer gives the never-show list the last word', async () => {
    const classifier = await withKnowledgeBase(KB_TOPICS);
    const s = await scores(classifier, ['sourdough bread', 'starter guide']);
    expect(s['sourdough bread']!).toBeGreaterThan(s['starter guide']!);
    // "starter guide" is never shown and sits just under the bar: the channel could still raise it.
    const threshold = s['starter guide']! + SCORING.channelBand / 2;
    expect(s['sourdough bread']!).toBeGreaterThan(threshold);
    const cfg = config({ block: ['starter guide'], threshold });
    expect(await classifier.suggestTopics(bread, cfg)).toContain('sourdough bread');

    const added = { ...cfg, allow: [...cfg.allow, 'sourdough bread'] };
    expect((await classifier.classify([bread], added))[0]).toMatchObject({ allowed: true, wants: ['channel'] });
    // The channel turns out to post starter guides: the never-show topic now wins.
    const channelRecent = Array.from({ length: 5 }, (_, i) => ({ title: `Starter guide ${i + 1}` }));
    expect((await classifier.classify([{ ...bread, channelRecent }], added))[0]).toMatchObject({ allowed: false, reason: 'blocked-topic' });
  });

  it('a topic added from a suggestion is judged with the very vectors it was offered on, now and after a restart', async () => {
    const kb = await knowledgeBase(KB_TOPICS);
    const s = await scores(await withKnowledgeBase(KB_TOPICS), ['sourdough bread', 'starter guide']);
    const cfg = config({ threshold: Math.min(s['sourdough bread']!, s['starter guide']!) - 0.01 });
    const cache = new MemoryVectorCache();
    const embedder = new FakeEmbedder(512);
    const classifier = new Classifier(new EmbeddingService(embedder, cache), async () => kb);
    const [first] = await classifier.suggestTopics(bread, cfg);
    expect(first).toBe('sourdough bread');
    const offered = cache.store.get(cacheKey('suggestion', first!));
    expect(offered).toBeDefined();

    // The tap: judged again with the topic added. Embedding it again, in another batch, could move its score.
    const before = embedder.calls.length;
    expect((await classifier.classify([bread], { ...cfg, allow: [...cfg.allow, first!] }))[0]!.allowed).toBe(true);
    expect(embedder.calls.slice(before).flat()).not.toContain(first);
    expect(cache.store.get(cacheKey('topic', first!))).toBe(offered);

    // A later session reads the same vectors under the topic's long-lived keys.
    const restarted = new FakeEmbedder(512);
    await new Classifier(new EmbeddingService(restarted, cache), async () => kb).classify([bread], { ...cfg, allow: [...cfg.allow, first!] });
    expect(restarted.calls.flat()).not.toContain(first);
  });

  describe('a one-word name', () => {
    const TESLA = { name: 'Tesla', terms: ['Model Y', 'Cybertruck', 'Supercharger network', 'Tesla Autopilot'] };
    const nikola: VideoMeta = { videoId: 'nnnnnnnnnnn', title: 'Nikola Tesla the genius inventor', channel: 'Biographics' };
    const truck: VideoMeta = { videoId: 'ttttttttttt', title: 'Tesla Cybertruck road trip', channel: 'Drives' };

    it('is offered only when the video supports its meaning, not just its word', async () => {
      const classifier = await withKnowledgeBase([TESLA, { name: 'kubernetes networking' }]);
      const score = async (video: VideoMeta) => (await classifier.classify([video], config({ allow: ['Tesla'], threshold: -1e9 })))[0]!.allow!.score;
      const threshold = Math.min(await score(nikola), await score(truck)) - SCORING.transcriptBand - 0.01;
      const cfg = config({ threshold });
      // Added, "Tesla" would show both videos; only one is about Tesla the company.
      for (const video of [nikola, truck]) {
        expect((await classifier.classify([video], { ...cfg, allow: [...cfg.allow, 'Tesla'] }))[0]!.allowed).toBe(true);
      }
      expect(await classifier.suggestTopics(truck, cfg)).toEqual(['Tesla']);
      expect(await classifier.suggestTopics(nikola, cfg)).toEqual([]);
      // A term that only repeats the name ("Tesla Autopilot") is no support.
      const autopilot: VideoMeta = { videoId: 'aaaaaaaaaab', title: 'Tesla Autopilot of the mind: Nikola Tesla', channel: 'Biographics' };
      expect(await classifier.suggestTopics(autopilot, config({ threshold: (await score(autopilot)) - SCORING.transcriptBand - 0.01 }))).toEqual([]);
    });

    it('is offered as before when every related term repeats the name: there is nothing to check it against', async () => {
      const classifier = await withKnowledgeBase([{ name: 'TOPIK', terms: ['TOPIK II', 'TOPIK reading'] }, { name: 'kubernetes networking' }]);
      const exam: VideoMeta = { videoId: 'kkkkkkkkkkk', title: 'TOPIK study plan', channel: 'Korean' };
      const own = (await classifier.classify([exam], config({ allow: ['TOPIK'], threshold: -1e9 })))[0]!.allow!.score;
      expect(await classifier.suggestTopics(exam, config({ threshold: own - SCORING.transcriptBand - 0.01 }))).toEqual(['TOPIK']);
    });
  });
});
