/**
 * The block screen's topic suggestions (an opt-in setting), measured on real YouTube videos.
 *
 * Needs the evaluation corpus, like corpus.test.ts; skipped without it. For every video a persona
 * wants but the watch page hides for matching nothing on its "show me" list (after looking closer,
 * exactly as the watch guard does), the engine is asked for suggestions. Then, for each suggestion,
 * the persona's whole set of videos is judged again with that topic added, which says:
 *
 *   works        the video really is shown once the topic is added (every suggestion must)
 *   lets in      how many videos the persona does not want are shown because of it (the price)
 *   brings back  how many wanted videos it shows that were hidden, this one included (the gain)
 *
 * A "miss" is one persona phrasing and one video, so the same video can count more than once. Every
 * video is judged as an opened watch page, so the price is the price on watch pages.
 *
 * Then namesakes: hand-written watch pages whose words belong to a one-word topic of another meaning.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { Classifier } from '@/engine/classifier';
import { EmbeddingService } from '@/engine/embedding-service';
import { knowledgeBaseFromFiles } from '@/engine/kb';
import { MemoryVectorCache } from '@/engine/memory-cache';
import { DEFAULT_THRESHOLD } from '@/engine/params';
import type { ClassifierConfig, EvidenceKind, Verdict, VideoMeta } from '@/engine/types';
import { loadChannels, loadTopics, loadVideos, type CorpusVideo } from '../../eval/lib/data.mjs';
import { ROOT } from '../../eval/lib/embed.mjs';
import { pct } from '../../eval/lib/metrics.mjs';
import { DEV_PERSONAS, expected, HOLDOUT_PERSONAS, withPhrasings } from '../../eval/lib/personas.mjs';
import { CachedNodeEmbedder } from '../helpers/cached-embedder';

const hasCorpus = existsSync(join(ROOT, 'eval/corpus/dev.jsonl')) && existsSync(join(ROOT, 'public/kb/topics.json'));
const hasHoldout = Boolean(process.env.FOCUSFEED_HOLDOUT_DIR) && existsSync(join(process.env.FOCUSFEED_HOLDOUT_DIR ?? '', 'all.jsonl'));

interface Tried {
  topic: string;
  works: boolean;
  letsIn: number;
  bringsBack: number;
}

interface Miss {
  persona: string;
  allow: string[];
  title: string;
  suggestions: Tried[];
}

interface Measured {
  misses: Miss[];
  /** Per persona variant: how many videos it should hide, for putting "lets in" in proportion. */
  shouldHide: number;
}

function loadClassifier(): Classifier {
  const topics = JSON.parse(readFileSync(join(ROOT, 'public/kb/topics.json'), 'utf8'));
  const names = readFileSync(join(ROOT, 'public/kb/names.i8'));
  const kb = knowledgeBaseFromFiles(topics, new Int8Array(names.buffer, names.byteOffset, names.byteLength));
  return new Classifier(new EmbeddingService(new CachedNodeEmbedder(), new MemoryVectorCache(), { memoryLimit: 200_000 }), async () => kb);
}

async function measure(split: 'dev' | 'holdout'): Promise<Measured> {
  const classifier = loadClassifier();
  const videos = loadVideos(split === 'dev' ? 'dev' : 'all');
  const channels = loadChannels(split === 'dev' ? 'dev' : 'all');
  const topics = loadTopics(split);
  const personas = withPhrasings(split === 'dev' ? DEV_PERSONAS : HOLDOUT_PERSONAS, topics).filter((p) => p.allowPhrases.length > 0);

  const watch = (v: CorpusVideo): VideoMeta => ({
    videoId: v.videoId,
    title: v.title,
    channel: v.channel,
    surface: 'watch',
    description: v.description,
    tags: v.tags,
    category: v.category,
    hashtags: v.hashtags,
  });
  const uploads = (v: CorpusVideo) => (channels[v.channelId]?.recent ?? []).filter((r) => r.videoId !== v.videoId).map((r) => ({ title: r.title }));
  const supply = (meta: VideoMeta, v: CorpusVideo, kinds: EvidenceKind[]): VideoMeta => ({
    ...meta,
    ...(kinds.includes('channel') ? { channelRecent: uploads(v) } : {}),
    ...(kinds.includes('transcript') ? { transcript: v.transcript ?? '' } : {}),
  });

  /** The watch page with "look closer" on: what the watch guard decides, and the evidence it ends with. */
  const judge = async (config: ClassifierConfig): Promise<{ verdicts: Verdict[]; metas: VideoMeta[] }> => {
    const metas = videos.map(watch);
    const verdicts = await classifier.classify(metas, config);
    const tried = metas.map(() => new Set<EvidenceKind>());
    for (let round = 0; round < 2; round++) {
      const pending = verdicts.map((verdict, i) => (verdict.wants ?? []).filter((kind) => !tried[i]!.has(kind)));
      const asking = pending.flatMap((kinds, i) => (kinds.length > 0 ? [i] : []));
      if (asking.length === 0) break;
      for (const i of asking) {
        pending[i]!.forEach((kind) => tried[i]!.add(kind));
        metas[i] = supply(metas[i]!, videos[i]!, pending[i]!);
      }
      const again = await classifier.classify(asking.map((i) => metas[i]!), config);
      asking.forEach((i, k) => (verdicts[i] = again[k]!));
    }
    return { verdicts, metas };
  };

  const misses: Miss[] = [];
  let shouldHide = 0;
  for (const persona of personas) {
    const config: ClassifierConfig = { allow: persona.allowPhrases, block: persona.blockPhrases, threshold: DEFAULT_THRESHOLD, channelOverrides: [], videoOverrides: [] };
    const want = videos.map((video) => expected(video, persona));
    shouldHide += want.filter((w) => w === 'hide').length;
    const before = await judge(config);
    const withTopic = new Map<string, Verdict[]>();

    for (const [i, video] of videos.entries()) {
      const verdict = before.verdicts[i]!;
      if (want[i] !== 'show' || verdict.allowed || verdict.reason !== 'no-match') continue;
      const topics = await classifier.suggestTopics(before.metas[i]!, config);
      const suggestions: Tried[] = [];
      for (const topic of topics) {
        if (!withTopic.has(topic)) withTopic.set(topic, (await judge({ ...config, allow: [...config.allow, topic] })).verdicts);
        const after = withTopic.get(topic)!;
        const flipped = after.flatMap((v, k) => (v.allowed && !before.verdicts[k]!.allowed ? [k] : []));
        suggestions.push({
          topic,
          works: after[i]!.allowed,
          letsIn: flipped.filter((k) => want[k] === 'hide').length,
          bringsBack: flipped.filter((k) => want[k] === 'show').length,
        });
      }
      misses.push({ persona: `${persona.name} [${persona.allowPhrases.join(', ')}]`, allow: persona.allowPhrases, title: video.title, suggestions });
    }
  }
  return { misses, shouldHide: shouldHide / Math.max(1, personas.length) };
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);

function summarise({ misses, shouldHide }: Measured) {
  const offered = misses.filter((m) => m.suggestions.length > 0);
  const all = misses.flatMap((m) => m.suggestions);
  const first = offered.map((m) => m.suggestions[0]!);
  return {
    misses: misses.length,
    offered: offered.length / Math.max(1, misses.length),
    perMiss: all.length / Math.max(1, offered.length),
    works: all.filter((s) => s.works).length / Math.max(1, all.length),
    letsIn: mean(all.map((s) => s.letsIn)),
    letsInFirst: mean(first.map((s) => s.letsIn)),
    /** "Lets in" as a share of what a persona should hide: the rise in its wrongly-shown rate. */
    wronglyShownRise: mean(all.map((s) => s.letsIn)) / shouldHide,
    bringsBack: mean(all.map((s) => s.bringsBack)),
    harmless: all.filter((s) => s.letsIn === 0).length / Math.max(1, all.length),
  };
}

function report(title: string, measured: Measured): string {
  const s = summarise(measured);
  const lines = [
    title,
    `wanted videos hidden for matching nothing: ${s.misses}`,
    `  with at least one suggestion: ${pct(s.offered)} (${s.perMiss.toFixed(1)} each on average)`,
    `  suggestions that show the video once added: ${pct(s.works)}`,
    `  per suggestion: lets in ${s.letsIn.toFixed(2)} unwanted videos (first suggestion ${s.letsInFirst.toFixed(2)}), ` +
      `wrongly shown rate +${pct(s.wronglyShownRise)}; brings back ${s.bringsBack.toFixed(2)} wanted videos`,
    `  suggestions that let in nothing unwanted: ${pct(s.harmless)}`,
    '',
    ...measured.misses
      .slice(0, 60)
      .map(
        (m) =>
          `${m.title.slice(0, 58).padEnd(58)} | ${m.allow.join(', ').slice(0, 30).padEnd(30)} | ` +
          (m.suggestions.map((t) => `${t.topic}${t.works ? '' : ' ✗'} (+${t.bringsBack}/−${t.letsIn})`).join(' · ') || '—'),
      ),
  ];
  return lines.join('\n');
}

describe.skipIf(!hasCorpus)('topic suggestions on the block screen (development topics)', () => {
  let measured: Measured;
  beforeAll(async () => {
    measured = await measure('dev');
    console.log(report('Suggestions, development topics', measured));
  }, 1_200_000);

  it('every suggestion gets the video shown once it is added', () => {
    expect(summarise(measured).works).toBe(1);
  });

  // Measured when this was written: 55 misses (25 distinct videos), every one with a suggestion (1.3 each);
  // each suggestion lets in 1.6 unwanted videos on average (+0.8% wrongly shown) and brings back 2.2 wanted ones.
  it('suggests something for nearly every wanted video that was hidden, and lets little in', () => {
    const s = summarise(measured);
    expect(s.offered).toBeGreaterThanOrEqual(0.9);
    expect(s.perMiss).toBeLessThanOrEqual(2);
    expect(s.wronglyShownRise).toBeLessThan(0.012);
    expect(s.bringsBack).toBeGreaterThan(s.letsIn);
  });
});

describe.skipIf(!hasCorpus || !hasHoldout)('topic suggestions on topics they were never tuned on', () => {
  it('hold up', async () => {
    const measured = await measure('holdout');
    console.log(report('Suggestions, held-out topics', measured));
    const s = summarise(measured);
    expect(s.works).toBe(1);
    expect(s.offered).toBeGreaterThanOrEqual(0.8);
    expect(s.wronglyShownRise).toBeLessThan(0.02);
    expect(s.bringsBack).toBeGreaterThan(s.letsIn);
  }, 1_200_000);
});

/** Watch pages with only a title, channel and category, as a video looks before anything else is read. */
interface Probe {
  title: string;
  channel: string;
  category: string;
}

/** A one-word topic of another meaning that the page only shares a word with. */
const NAMESAKES: (Probe & { not: string })[] = [
  { title: 'Nikola Tesla: the genius who lit the world', channel: 'Biographics', category: 'Education', not: 'Tesla' },
  { title: 'Netflix system design: how it scales to millions of users', channel: 'ByteByteGo', category: 'Science & Technology', not: 'Netflix' },
  { title: 'Swift river rafting adventure in Colorado', channel: 'Outdoor Adventures', category: 'Travel & Events', not: 'Swift' },
  { title: 'How to grow an apple tree from seed', channel: 'Garden Answer', category: 'Howto & Style', not: 'Apple' },
  { title: 'Sumo deadlift form guide', channel: 'Jeff Nippard', category: 'Sports', not: 'sumo' },
  { title: 'Best blender for smoothies in 2024', channel: 'Consumer Reports', category: 'Howto & Style', not: 'Blender' },
];

/** A one-word topic the page is about: still offered. */
const MEANT: (Probe & { offers: string })[] = [
  { title: 'Java coffee beans: tasting notes and brewing', channel: 'Coffee Corner', category: 'Howto & Style', offers: 'coffee' },
  { title: 'Bass fishing tips: catching largemouth bass in summer', channel: 'Googan Squad', category: 'Sports', offers: 'fishing' },
  { title: 'Sumo deadlift form guide', channel: 'Jeff Nippard', category: 'Sports', offers: 'powerlifting' },
  { title: 'TypeScript in 100 seconds', channel: 'Fireship', category: 'Science & Technology', offers: 'TypeScript' },
  { title: 'Why Bitcoin dropped 20% this week', channel: 'Coin Bureau', category: 'Education', offers: 'Bitcoin' },
  { title: 'Fish tank setup for beginners', channel: 'Aquarium Co-Op', category: 'Pets & Animals', offers: 'aquarium' },
  { title: 'Mercury: the planet closest to the sun', channel: 'Astrum', category: 'Science & Technology', offers: 'astronomy' },
];

/**
 * Namesakes known to get through: the related terms of these topics happen to fit the page too ("Rust" through
 * "rustc compiler", whose first word is the name with a letter added). Reported only.
 */
const LIMITS: Probe[] = [
  { title: 'How to remove rust from old hand tools', channel: 'Hand Tool Rescue', category: 'Howto & Style' },
  { title: 'Utah Jazz vs Lakers full game highlights', channel: 'NBA', category: 'Sports' },
  { title: 'Shark Tank: the best pitches ever', channel: 'Shark Tank Global', category: 'Entertainment' },
  { title: 'How to hammer nails without bending them', channel: 'Essential Craftsman', category: 'Howto & Style' },
  { title: 'Kids react to old computers', channel: 'REACT', category: 'Entertainment' },
  { title: 'Nuclear fallout explained: what happens after a blast', channel: 'Kurzgesagt', category: 'Education' },
];

describe.skipIf(!hasCorpus)('topic suggestions and namesakes', () => {
  it('a one-word topic is not offered for a page that only shares its word, and is offered for one about it', async () => {
    const classifier = loadClassifier();
    // Someone whose topics have nothing to do with any of these pages.
    const config: ClassifierConfig = { allow: ['chess openings', 'piano performances'], block: [], threshold: DEFAULT_THRESHOLD, channelOverrides: [], videoOverrides: [] };
    const suggest = (probe: Probe, i: number) =>
      classifier.suggestTopics({ videoId: `probe${String(i).padStart(6, '0')}`, ...probe, surface: 'watch' }, config);
    const run = (probes: Probe[], set: number) => Promise.all(probes.map((probe, i) => suggest(probe, set * 100 + i)));
    const [namesakes, meant, limits] = await Promise.all([run(NAMESAKES, 0), run(MEANT, 1), run(LIMITS, 2)]);
    const line = (probe: Probe, topics: string[]) => `${probe.title.slice(0, 58).padEnd(58)} | ${topics.join(' · ') || '—'}`;
    console.log(
      [
        'Suggestions and namesakes (show me: chess openings, piano performances)',
        ...NAMESAKES.map((probe, i) => `${line(probe, namesakes[i]!)}   (not "${probe.not}")`),
        ...MEANT.map((probe, i) => `${line(probe, meant[i]!)}   (wants "${probe.offers}")`),
        'Known to get through:',
        ...LIMITS.map((probe, i) => line(probe, limits[i]!)),
      ].join('\n'),
    );
    NAMESAKES.forEach((probe, i) => expect(namesakes[i], probe.title).not.toContain(probe.not));
    MEANT.forEach((probe, i) => expect(meant[i], probe.title).toContain(probe.offers));
  }, 600_000);
});
