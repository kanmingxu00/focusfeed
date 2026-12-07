import type { EmbeddingService } from './embedding-service';
import { foldLabel, normLabel, type KnowledgeBase } from './kb';
import { LEXICON } from './lexicon';
import { resolveOverride } from './overrides';
import { SCORING, SUGGESTIONS } from './params';
import { REFERENCE_CORPUS } from './reference-corpus';
import { isShown, relevanceBar, resolveTopics } from './resolution';
import { bestOf, channelLift, inChannelBand, inTranscriptBand, quantile, scoreAnchors, scoreText, transcriptOpinion, type Score } from './scoring';
import { cacheKey, cardText, cleanText, transcriptChunks, uploadTitles, watchTexts, type WatchSource } from './text';
import { isOneWord, prepareSense, prepareTopic, type Anchor, type TopicModel } from './topic-model';
import type { ClassifierConfig, EvidenceKind, TextVerdict, TopicExplanation, TopicMatch, Verdict, VideoMeta } from './types';

export interface ClassifyOptions {
  /** Compute scores even when an override already decides the outcome (debug mode). */
  alwaysScore?: boolean;
}

export interface SuggestOptions {
  /**
   * Whether the caller looks closer at close calls (fetches the transcript a verdict asks for). Then a
   * candidate whose score still waits on the transcript is left out, since the transcript could lower it.
   * Default true.
   */
  deepCheck?: boolean;
  /** At most this many. Default SUGGESTIONS.count. */
  limit?: number;
}

/** A text, embedded: its vector, and how much more crowded than usual its neighbourhood is. */
interface Embedded {
  vector: Float32Array;
  excess: number;
}

/** Everything known about one video, embedded once and scored against any number of topics. */
interface Evidence {
  surface: 'card' | 'watch';
  card: Embedded;
  watch: { source: WatchSource; text: Embedded }[];
  /** Upload titles of the channel; null when the caller supplied none. */
  uploads: Embedded[] | null;
  /** The transcript as one vector; null when none was supplied or it was not usable speech. */
  transcript: Embedded | null;
  transcriptSupplied: boolean;
}

/** One topic's score for one video, and the missing evidence that would act on it. */
interface TopicScore {
  match: TopicMatch;
  awaits: EvidenceKind[];
}

interface DecisionOptions {
  whitelist: boolean;
  threshold: number;
}

/**
 * Decides whether videos should be shown, given the user's "show me" and "never show me" topics.
 *
 * Explicit overrides first, then topic scores, then whitelist/blacklist resolution. Both lists are
 * scored identically, on one scale. A video is judged on whatever evidence comes with it; when a
 * decision is close and more evidence could change it, the verdict names that evidence (`wants`) and
 * the caller may classify again with it attached.
 *
 * Embeddings come from the EmbeddingService, so nothing is embedded twice when topics or strictness
 * change, and a topic is prepared once whichever list it is on.
 */
export class Classifier {
  private readonly topics = new Map<string, Promise<TopicModel>>();
  /** Topics prepared only to be tried as suggestions, kept apart so they never push out the user's own. */
  private readonly candidates = new Map<string, Promise<TopicModel>>();
  /** A candidate's name-free terms, prepared when its name is a single word. */
  private readonly senses = new WeakMap<TopicModel, Promise<Anchor[]>>();
  private reference: Promise<Float32Array[]> | null = null;
  private kb: Promise<KnowledgeBase> | null = null;
  private crowding: Promise<(vector: Float32Array) => number> | null = null;

  constructor(
    private readonly embeddings: EmbeddingService,
    private readonly loadKnowledgeBase: () => Promise<KnowledgeBase>,
  ) {}

  async classify(videos: VideoMeta[], config: ClassifierConfig, options: ClassifyOptions = {}): Promise<Verdict[]> {
    const allow = cleanTopics(config.allow);
    const block = cleanTopics(config.block);
    const decision: DecisionOptions = { whitelist: allow.length > 0, threshold: config.threshold };

    return Promise.all(
      videos.map(async (video): Promise<Verdict> => {
        const override = resolveOverride(video, config);
        const base = { videoId: video.videoId, allow: null, block: null };
        // The model is only touched when a score is actually needed.
        const scored = !override || options.alwaysScore;
        const evidence = scored && (allow.length > 0 || block.length > 0) ? await this.evidence(video) : null;
        if (!evidence) {
          if (override) return { ...base, allowed: override.mode === 'allow', reason: override.reason };
          return { ...base, ...resolveTopics(null, null, decision) };
        }

        const [allowScores, blockScores] = await Promise.all([
          this.scoreList(evidence, allow, 'allow', relevanceBar('allow', decision)),
          this.scoreList(evidence, block, 'block', relevanceBar('block', decision)),
        ]);
        const matches = { allow: best(allowScores), block: best(blockScores) };
        if (override) return { videoId: video.videoId, ...matches, allowed: override.mode === 'allow', reason: override.reason };

        const resolution = resolveTopics(matches.allow, matches.block, decision);
        const wants = EVIDENCE_KINDS.filter((kind) => couldChange(kind, resolution.allowed, allowScores, blockScores, decision));
        return { videoId: video.videoId, ...matches, ...resolution, ...(wants.length > 0 ? { wants } : {}) };
      }),
    );
  }

  /** Judges free text against both lists, as if it were a video title (the "try a title" playground). */
  async scoreText(text: string, config: Pick<ClassifierConfig, 'allow' | 'block' | 'threshold'>): Promise<TextVerdict> {
    const cleaned = cleanText(text);
    const allow = cleanTopics(config.allow);
    const block = cleanTopics(config.block);
    const decision: DecisionOptions = { whitelist: allow.length > 0, threshold: config.threshold };
    if (!cleaned) return { ...resolveTopics(null, null, decision), allow: [], block: [] };

    const [card] = await this.embed([{ key: cacheKey('adhoc', cleaned), text: cleaned }]);
    const evidence: Evidence = { surface: 'card', card: card!, watch: [], uploads: null, transcript: null, transcriptSupplied: false };
    const rank = async (topics: string[], list: 'allow' | 'block') =>
      (await this.scoreList(evidence, topics, list, relevanceBar(list, decision))).map((s) => s.match).sort((a, b) => b.score - a.score);
    const [allowScores, blockScores] = await Promise.all([rank(allow, 'allow'), rank(block, 'block')]);
    return { ...resolveTopics(allowScores[0] ?? null, blockScores[0] ?? null, decision), allow: allowScores, block: blockScores };
  }

  /** How a typed topic is understood: the related terms that are matched alongside it. */
  async explainTopic(topic: string): Promise<TopicExplanation> {
    const name = cleanText(topic);
    if (!name) return { topic: name, matched: null, related: [] };
    const model = await this.topic(name);
    return { topic: name, matched: model.matched, related: model.related };
  }

  /**
   * Named topics that would get a hidden video shown: the block screen's one-tap suggestions, nearest first.
   *
   * Nothing is picked out of the video's words. Candidates are the knowledge-base topics whose names sit
   * nearest the video's own texts, about as near as the nearest one. Each is scored exactly as if the user
   * had typed it, on the same evidence, and kept only if adding it to "show me" would show the video on what
   * has been read so far. Once added it is an ordinary topic like any other (added soon after, it keeps the
   * vectors it was tried with). Left out:
   *  - anything already on a list: as typed, as the known topic it was recognised as, or as another name of
   *    the same lexicon entry ("entrepreneurship" when "startups" or "startup" is listed);
   *  - a never-show topic under another name;
   *  - with `deepCheck`, a candidate whose score still waits on the transcript, which could lower it;
   *  - a one-word name whose related terms, without the name, do not fit the video: most namesakes, not all
   *    (see SUGGESTIONS.senseSupport).
   *
   * Looking closer can still raise a never-show topic over an added one: the never-show list keeps the last
   * word. Empty unless the video is hidden for matching nothing on a non-empty "show me" list: a video hidden
   * by a never-show topic or an override stays the user's own decision.
   */
  async suggestTopics(video: VideoMeta, config: ClassifierConfig, options: SuggestOptions = {}): Promise<string[]> {
    const { deepCheck = true, limit = SUGGESTIONS.count } = options;
    const allow = cleanTopics(config.allow);
    const block = cleanTopics(config.block);
    if (allow.length === 0 || limit <= 0 || resolveOverride(video, config)) return [];
    const evidence = await this.evidence(video);
    if (!evidence) return [];

    const decision: DecisionOptions = { whitelist: true, threshold: config.threshold };
    const [kb, allowScores, blockScores, listed] = await Promise.all([
      this.knowledgeBase(),
      this.scoreList(evidence, allow, 'allow', relevanceBar('allow', decision)),
      this.scoreList(evidence, block, 'block', relevanceBar('block', decision)),
      Promise.all([...allow, ...block].map((topic) => this.topic(topic))),
    ]);
    const allowBest = best(allowScores);
    const blockBest = best(blockScores);
    if (resolveTopics(allowBest, blockBest, decision).reason !== 'no-match') return [];

    // Never what is already on a list: as typed, as the known topic it was recognised as, or under another
    // name of its lexicon entry (an entry's names are synonyms), however the listed topic was recognised:
    // "startup" is the knowledge base's "startups", and "entrepreneurship" is the same entry.
    const taken = new Set<string>();
    const take = (name: string) => {
      taken.add(normLabel(name));
      const known = kb.lookup(name);
      if (known) taken.add(normLabel(known.name));
    };
    const entryOf = new Map(LEXICON.flatMap((entry) => entry.names.map((name) => [foldLabel(name), entry] as const)));
    [...allow, ...block].forEach((typed, i) => {
      take(typed);
      for (const name of [typed, listed[i]!.matched, kb.lookup(typed)?.name]) {
        if (name) entryOf.get(foldLabel(name))?.names.forEach(take);
      }
    });

    const texts = [evidence.card, ...evidence.watch.map((w) => w.text), ...(evidence.transcript ? [evidence.transcript] : [])];
    const nearest = kb
      .nearest(
        texts.map((text) => text.vector),
        SUGGESTIONS.candidates + taken.size,
      )
      .filter(({ topic }) => !taken.has(normLabel(topic.name)))
      .slice(0, SUGGESTIONS.candidates);
    const closest = nearest[0]?.similarity ?? Infinity;
    const candidates = nearest.filter(({ similarity }) => similarity >= closest - SUGGESTIONS.window);

    const a = allowBest?.score ?? -Infinity;
    const b = blockBest?.score ?? -Infinity;
    const blockModels = listed.slice(allow.length);
    const excess = await this.crowdExcess();
    const tried = await Promise.all(
      candidates.map(async ({ topic }) => {
        const model = await this.candidate(topic.name);
        const name = model.anchors[0]!.vector;
        return {
          model,
          ...scoreTopic(evidence, model, 'allow', decision.threshold),
          // Read as a title, the topic's own name is clearly about a never-show topic: the same thing by another name.
          neverShown: blockModels.some((never) => scoreText(name, excess(name), never).score >= SUGGESTIONS.sameAsNeverShow),
        };
      }),
    );
    const shown = tried.filter(
      ({ match, awaits, neverShown }) => !neverShown && isShown(Math.max(a, match.score), b, decision) && !(deepCheck && awaits.includes('transcript')),
    );
    const meant = await Promise.all(
      shown.map(async ({ model }) => !isOneWord(model.topic) || (await this.senseSupport(evidence, model)) >= SUGGESTIONS.senseSupport),
    );
    return shown
      .filter((_, i) => meant[i])
      .slice(0, limit)
      .map(({ model }) => model.topic);
  }

  /** Embeds everything a video came with; null when it has no text at all. */
  private async evidence(video: VideoMeta): Promise<Evidence | null> {
    const surface = video.surface ?? 'card';
    const card = cardText(video);
    if (!card) return null;
    const watch = surface === 'watch' ? watchTexts(video) : [];
    const uploads = video.channelRecent ? uploadTitles(video) : null;
    const chunks = surface === 'watch' ? transcriptChunks(video.transcript) : [];

    const [cardVector, watchVectors, uploadVectors, chunkVectors] = await Promise.all([
      this.embed([{ key: cacheKey('video', card), text: card }]),
      this.embed(watch.map((t) => ({ key: cacheKey('video', t.text), text: t.text }))),
      this.embed((uploads ?? []).map((title) => ({ key: cacheKey('channel', title), text: title }))),
      this.embeddings.getMany(chunks.map((text) => ({ key: cacheKey('video', text), text }))),
    ]);

    let transcript: Embedded | null = null;
    if (chunkVectors.length > 0) {
      const vector = centroid(chunkVectors);
      transcript = { vector, excess: (await this.crowdExcess())(vector) };
    }
    return {
      surface,
      card: cardVector[0]!,
      watch: watch.map((t, i) => ({ source: t.source, text: watchVectors[i]! })),
      uploads: uploads ? uploadVectors : null,
      transcript,
      transcriptSupplied: surface === 'watch' && video.transcript !== undefined,
    };
  }

  private async scoreList(evidence: Evidence, topics: string[], list: 'allow' | 'block', bar: number): Promise<TopicScore[]> {
    const models = await Promise.all(topics.map((topic) => this.topic(topic)));
    return models.map((model) => scoreTopic(evidence, model, list, bar));
  }

  private async embed(requests: { key: string; text: string }[]): Promise<Embedded[]> {
    if (requests.length === 0) return [];
    const [vectors, excess] = await Promise.all([this.embeddings.getMany(requests), this.crowdExcess()]);
    return vectors.map((vector) => ({ vector, excess: excess(vector) }));
  }

  /**
   * How much more crowded than an ordinary title a text's neighbourhood in the knowledge base is.
   * The floor is a low quantile of the reference titles' own crowding, so text the knowledge base
   * knows nothing about is left alone rather than rewarded.
   */
  private crowdExcess(): Promise<(vector: Float32Array) => number> {
    this.crowding ??= (async () => {
      const [kb, reference] = await Promise.all([this.knowledgeBase(), this.referenceVectors()]);
      const floor = quantile(
        reference.map((title) => kb.crowd(title, SCORING.crowdK)),
        SCORING.crowdFloorQuantile,
      );
      const known = new WeakMap<Float32Array, number>();
      return (vector: Float32Array) => {
        let excess = known.get(vector);
        if (excess === undefined) {
          excess = Math.max(0, kb.crowd(vector, SCORING.crowdK) - floor);
          known.set(vector, excess);
        }
        return excess;
      };
    })().catch((error: unknown) => {
      this.crowding = null;
      throw error;
    });
    return this.crowding;
  }

  /** Prepares (once) everything needed to score evidence against a topic. */
  private topic(topic: string): Promise<TopicModel> {
    const existing = this.topics.get(topic);
    if (existing) return existing;

    const tried = this.candidates.get(topic);
    const promise = tried
      ? this.adopt(topic, tried)
      : (async () => {
          const [kb, reference] = await Promise.all([this.knowledgeBase(), this.referenceVectors()]);
          return prepareTopic(topic, { embeddings: this.embeddings, kb, reference });
        })();
    this.topics.set(topic, promise);
    promise.catch(() => this.topics.delete(topic));
    if (this.topics.size > 200) this.topics.delete(this.topics.keys().next().value!);
    return promise;
  }

  /**
   * A topic that was just tried as a suggestion (most likely the one the user tapped) keeps the vectors it
   * was tried with: embedded again, in another batch, its score could move by a few hundredths and miss the
   * bar it was offered on. Its vectors are also kept under its long-lived keys, for later sessions.
   */
  private async adopt(topic: string, tried: Promise<TopicModel>): Promise<TopicModel> {
    this.candidates.delete(topic);
    const model = await tried;
    this.embeddings.remember(model.anchors.map((anchor) => ({ key: cacheKey('topic', anchor.text), vector: anchor.vector })));
    return model;
  }

  /** Prepares (once) a knowledge-base topic that is only being tried as a suggestion. */
  private candidate(name: string): Promise<TopicModel> {
    const topic = cleanText(name);
    const own = this.topics.get(topic);
    if (own) return own;
    const existing = this.candidates.get(topic);
    if (existing) {
      // Most recently tried last: the cap drops the one unused longest.
      this.candidates.delete(topic);
      this.candidates.set(topic, existing);
      return existing;
    }

    const promise = (async () => {
      const [kb, reference] = await Promise.all([this.knowledgeBase(), this.referenceVectors()]);
      return prepareTopic(topic, { embeddings: this.embeddings, kb, reference, namespace: 'suggestion' });
    })();
    this.candidates.set(topic, promise);
    promise.catch(() => this.candidates.delete(topic));
    if (this.candidates.size > 64) this.candidates.delete(this.candidates.keys().next().value!);
    return promise;
  }

  /**
   * How well a video supports what a candidate means apart from its name: the best of its texts against the
   * candidate's name-free terms (see prepareSense), with the watch page's extra texts handicapped as usual.
   * Infinite for a topic whose every term repeats its name: there is nothing to check it against.
   */
  private async senseSupport(e: Evidence, model: TopicModel): Promise<number> {
    let sense = this.senses.get(model);
    if (!sense) {
      sense = this.referenceVectors().then((reference) => prepareSense(model, { embeddings: this.embeddings, reference, namespace: 'suggestion' }));
      this.senses.set(model, sense);
      sense.catch(() => this.senses.delete(model));
    }
    const anchors = await sense;
    if (anchors.length === 0) return Infinity;
    const score = (text: Embedded) => scoreAnchors(text.vector, text.excess, anchors) - model.termPenalty;
    return Math.max(score(e.card), ...e.watch.map((w) => score(w.text) - SCORING.watchHandicap), e.transcript ? score(e.transcript) : -Infinity);
  }

  private knowledgeBase(): Promise<KnowledgeBase> {
    this.kb ??= this.loadKnowledgeBase().catch((error: unknown) => {
      this.kb = null;
      throw error;
    });
    return this.kb;
  }

  private referenceVectors(): Promise<Float32Array[]> {
    this.reference ??= this.embeddings
      .getMany(REFERENCE_CORPUS.map((text) => ({ key: cacheKey('reference', text), text })))
      .catch((error: unknown) => {
        this.reference = null;
        throw error;
      });
    return this.reference;
  }
}

const EVIDENCE_KINDS: readonly EvidenceKind[] = ['channel', 'transcript'];

/**
 * Scores one video's evidence against one topic. `bar` is the score this topic is measured
 * against; both close-call bands are centred on it.
 *
 *  1. The title and channel name.
 *  2. A near miss is lifted by what the channel usually posts. This applies on the watch page too,
 *     so a video the feed showed because of its channel is judged the same way once opened.
 *  3. On the watch page, the category, tags and description can raise the score.
 *  4. A watch page close to the bar takes the transcript as a second opinion, either way.
 *
 * Evidence acts on the topics inside its band. Above the band it can still raise a never-show
 * topic, never lower one and never touch a show-me topic: otherwise a channel or a transcript that
 * supports a show-me topic could carry a video past a never-show topic it supports just as much.
 */
function scoreTopic(e: Evidence, model: TopicModel, list: 'allow' | 'block', bar: number): TopicScore {
  const awaits: EvidenceKind[] = [];
  const guarded = list === 'block';
  const title = scoreText(e.card.vector, e.card.excess, model);

  let card: Score = title;
  const channelClose = inChannelBand(title.score, bar);
  if (channelClose && !e.uploads) awaits.push('channel');
  if (e.uploads && (channelClose || (guarded && title.score >= bar))) {
    card = { ...title, score: channelLift(title.score, e.uploads.map((u) => scoreText(u.vector, u.excess, model).score)) };
  }
  const lifted = card.score > title.score ? 'channel uploads' : null;
  if (e.surface === 'card') return { match: toMatch(model, card, [lifted]), awaits };

  const page = bestOf(card, e.watch.map((w) => ({ source: w.source, score: scoreText(w.text.vector, w.text.excess, model) })));
  const pageVia = page.source ?? lifted;
  const transcriptClose = inTranscriptBand(page.score, bar);
  if (transcriptClose && !e.transcriptSupplied) awaits.push('transcript');
  if (e.transcript && (transcriptClose || (guarded && page.score >= bar))) {
    const opinion = transcriptOpinion(page.score, scoreText(e.transcript.vector, e.transcript.excess, model).score);
    const score = transcriptClose ? opinion : Math.max(page.score, opinion);
    if (score !== page.score) return { match: toMatch(model, { ...page, score }, [pageVia, 'transcript']), awaits };
  }
  return { match: toMatch(model, page, [pageVia]), awaits };
}

/**
 * Whether evidence of this kind could still change the outcome. The topics waiting for it may move
 * by amounts not known in advance (a channel lift only upwards, a transcript either way); every
 * other topic keeps its score. Asking for evidence that cannot change the outcome would only cost a
 * request and delay the decision.
 */
function couldChange(kind: EvidenceKind, shown: boolean, allow: TopicScore[], block: TopicScore[], options: DecisionOptions): boolean {
  const canFall = kind === 'transcript';
  const extreme = (scores: TopicScore[], direction: 'up' | 'down') =>
    Math.max(
      -Infinity,
      ...scores.map(({ match, awaits }) => {
        if (!awaits.includes(kind)) return match.score;
        if (direction === 'up') return Infinity;
        return canFall ? -Infinity : match.score;
      }),
    );
  return shown
    ? !isShown(extreme(allow, 'down'), extreme(block, 'up'), options)
    : isShown(extreme(allow, 'up'), extreme(block, 'down'), options);
}

function best(scores: TopicScore[]): TopicMatch | null {
  let top: TopicMatch | null = null;
  for (const { match } of scores) if (!top || match.score > top.score) top = match;
  return top;
}

function toMatch(model: TopicModel, score: Score, sources: (string | null)[]): TopicMatch {
  const via = [score.term, ...sources].filter((part): part is string => Boolean(part)).join(' · ');
  return { topic: model.topic, score: score.score, similarity: score.similarity, via };
}

/** L2-normalised mean of vectors. */
function centroid(vectors: Float32Array[]): Float32Array {
  const out = new Float32Array(vectors[0]!.length);
  for (const v of vectors) for (let i = 0; i < out.length; i++) out[i]! += v[i]!;
  let norm = 0;
  for (const x of out) norm += x * x;
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < out.length; i++) out[i]! /= norm;
  return out;
}

function cleanTopics(topics: string[]): string[] {
  return [...new Set(topics.map(cleanText).filter(Boolean))];
}
