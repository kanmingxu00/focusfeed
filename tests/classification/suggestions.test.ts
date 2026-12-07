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

  // Measured when this was written: suggestions for every one of 55 such videos (1.3 each); each lets in 1.6
  // unwanted videos on average (+0.8% wrongly shown) and brings back 2.2 wanted ones.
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
