import type { EmbeddingService } from './embedding-service';
import { foldLabel, normLabel, type KnowledgeBase } from './kb';
import { LEXICON } from './lexicon';
import { dot } from './math';
import { SCORING } from './params';
import { topMean } from './scoring';
import { cacheKey, cleanText, type CacheNamespace } from './text';

/** One phrase a video can be compared with: the topic as typed, or a related term. */
export interface Anchor {
  kind: 'name' | 'term';
  /** What to show a person: the typed topic, or the related term. */
  label: string;
  /** The exact text embedded for it: a knowledge-base term is embedded with the topic in front of it. */
  text: string;
  vector: Float32Array;
  /**
   * How well this phrase matches its best-matching generic titles. Abstract phrases
   * ("system design") have low ceilings, concrete ones ("piano") high ones; correcting for
   * it is part of what puts different topics on one scale.
   */
  ceiling: number;
}

/** Everything needed to score evidence against one typed topic. Prepared once per topic. */
export interface TopicModel {
  topic: string;
  anchors: Anchor[];
  /** Subtracted from every score of this topic: more related terms, more accidental matches. */
  termPenalty: number;
  /** Where the related terms came from. */
  source: 'lexicon' | 'knowledge-base' | null;
  /** The known topic the typed one was recognised as. */
  matched: string | null;
  related: string[];
}

interface Deps {
  embeddings: EmbeddingService;
  kb: KnowledgeBase;
  /** Embeddings of the reference titles. */
  reference: Float32Array[];
  /**
   * Cache namespace of the topic's own vectors. The default, 'topic', is kept for good (the user's topics
   * are few); a topic only tried out (a suggestion) goes elsewhere, where old entries are pruned.
   */
  namespace?: CacheNamespace;
}

interface Related {
  source: TopicModel['source'];
  matched: string | null;
  terms: string[];
  /** The text embedded for each term. */
  texts: string[];
}

/**
 * Related terms for a typed topic; the first source that knows the topic wins.
 *  1. The curated lexicon, when the topic is exactly one of its names. Its entries were written for
 *     the abstract topics where related terms matter most; consulting it before the knowledge base
 *     is worth 0.2 to 0.3 points of accuracy on the development videos.
 *  2. The knowledge base, when the topic is exactly one of its names or aliases (ignoring case,
 *     spacing and plurals). Its terms are entity-heavy ("Paul Sellers", "CAP theorem"), so each is
 *     embedded in the context of the typed topic ("woodworking: Paul Sellers"), which measurably
 *     beats embedding the bare term.
 *  3. The lexicon entry whose name is essentially the same phrase ("guitar playing" for "guitar").
 *     It comes after both exact lookups, so a topic the knowledge base knows precisely ("biking")
 *     never borrows a neighbour's terms.
 *  4. Otherwise none: the topic is matched by its own words. There is deliberately no
 *     nearest-neighbour step in the knowledge base: a near miss would silently give a topic its
 *     neighbour's vocabulary.
 */
async function relatedTerms(topic: string, deps: Deps): Promise<Related> {
  const fromLexicon = (entry: (typeof LEXICON)[number]): Related => ({
    source: 'lexicon',
    matched: entry.names[0]!,
    terms: [...entry.terms],
    texts: [...entry.terms],
  });

  const lower = topic.toLowerCase();
  const exact = LEXICON.find((e) => e.names.some((n) => n.toLowerCase() === lower));
  if (exact) return fromLexicon(exact);

  const known = deps.kb.lookup(topic);
  if (known) {
    const seen = new Set([normLabel(topic)]);
    const terms = known.terms.slice(0, SCORING.maxTerms).filter((term) => {
      const key = normLabel(term);
      return key && !seen.has(key) && seen.add(key);
    });
    return { source: 'knowledge-base', matched: known.name, terms, texts: terms.map((t) => `${topic}: ${t}`) };
  }

  const names = LEXICON.flatMap((e) => e.names.map((text) => ({ entry: e, text })));
  const [topicVector, ...nameVectors] = await deps.embeddings.getMany(
    [topic, ...names.map((n) => n.text)].map((text) => ({ key: cacheKey('topic', text), text })),
  );
  let nearest: (typeof LEXICON)[number] | null = null;
  let best: number = SCORING.lexiconMinSimilarity;
  nameVectors.forEach((vector, i) => {
    const similarity = dot(topicVector!, vector);
    if (similarity > best || (similarity === best && !nearest)) {
      best = similarity;
      nearest = names[i]!.entry;
    }
  });
  return nearest ? fromLexicon(nearest) : { source: null, matched: null, terms: [], texts: [] };
}

export async function prepareTopic(typed: string, deps: Deps): Promise<TopicModel> {
  const topic = cleanText(typed);
  const related = await relatedTerms(topic, deps);
  const texts = [topic, ...related.texts];
  const namespace = deps.namespace ?? 'topic';
  const vectors = await deps.embeddings.getMany(texts.map((text) => ({ key: cacheKey(namespace, text), text })));

  const anchors = vectors.map((vector, i): Anchor => ({
    kind: i === 0 ? 'name' : 'term',
    label: i === 0 ? topic : related.terms[i - 1]!,
    text: texts[i]!,
    vector,
    ceiling: ceilingOf(vector, deps.reference),
  }));
  return {
    topic,
    anchors,
    termPenalty: SCORING.termPenaltyPerLog2 * Math.log2(1 + related.terms.length),
    source: related.source,
    matched: related.matched,
    related: related.terms,
  };
}

/** How well a phrase matches its best-matching generic titles (see Anchor.ceiling). */
function ceilingOf(vector: Float32Array, reference: readonly Float32Array[]): number {
  return topMean(
    reference.map((title) => dot(vector, title)),
    SCORING.ceilingK,
  );
}

const NAME_STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'for', 'in', 'on', 'to', 'with', 'vs', 'my', 'your', 'how']);
const words = (text: string) => normLabel(text).split(/[^a-z0-9+#]+/);

/** The words of a topic's name that say something (no stopwords or single letters), plurals folded. */
export function nameWords(name: string): Set<string> {
  return new Set(
    words(name)
      .filter((word) => word.length > 1 && !NAME_STOPWORDS.has(word))
      .map(foldLabel),
  );
}

/** A name that is a single word ("Rust", "Netflix", "K-pop"): the kind most often shared by unrelated things. */
export function isOneWord(name: string): boolean {
  return !/\s/.test(name.trim()) && nameWords(name).size === 1;
}

/**
 * The topic without its name: its related terms, each embedded on its own, leaving out any that contain a
 * word of the name ("Tesla Autopilot" would only repeat it). Scored against a video, they tell whether the
 * video is about the topic or only uses the same word ("Tesla" the cars, or Nikola Tesla). Embedded under
 * `namespace` (default 'topic').
 */
export async function prepareSense(
  model: TopicModel,
  deps: { embeddings: EmbeddingService; reference: Float32Array[]; namespace?: CacheNamespace },
): Promise<Anchor[]> {
  const name = nameWords(model.topic);
  const terms = model.related.filter((term) => !words(term).some((word) => name.has(foldLabel(word))));
  const namespace = deps.namespace ?? 'topic';
  const vectors = await deps.embeddings.getMany(terms.map((text) => ({ key: cacheKey(namespace, text), text })));
  return vectors.map((vector, i): Anchor => ({ kind: 'term', label: terms[i]!, text: terms[i]!, vector, ceiling: ceilingOf(vector, deps.reference) }));
}
