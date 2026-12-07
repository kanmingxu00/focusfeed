/**
 * The topic knowledge base: about 1,500 topics people commonly type, each with other
 * names for it and distinctive related terms. It is static data shipped with the
 * extension (kb/kb.json, packaged by scripts/build-kb.mjs) and serves two purposes:
 *
 *  - understanding a typed topic: "mukbang" comes with "seafood boil", "eating sounds", …
 *  - knowing what else a piece of text could be about: how close it sits to topics in general
 *    (its "crowd"), which is what makes one threshold work across very different topics.
 */
export interface KbTopic {
  name: string;
  aliases: string[];
  terms: string[];
}

export interface KnowledgeBaseData {
  dims: number;
  /** One per topic: multiply that topic's packed components by it to get the real values. */
  nameScales: ArrayLike<number>;
  topics: KbTopic[];
  /** One L2-normalised embedding per topic name, packed as 8-bit integers, topic after topic. */
  names: Int8Array;
}

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Case, whitespace, apostrophe and ampersand differences never matter when matching a label. */
export function normLabel(text: string): string {
  return collapse(text).toLowerCase().replace(/[’']/g, "'").replace(/&/g, 'and');
}

/** normLabel plus a plural fold: "eating shows" and "eating show" are the same label. */
export function foldLabel(text: string): string {
  return normLabel(text)
    .split(' ')
    .map((word) => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word))
    .join(' ');
}

export class KnowledgeBase {
  private readonly exact = new Map<string, KbTopic>();
  private readonly folded = new Map<string, KbTopic>();

  constructor(private readonly data: KnowledgeBaseData) {
    if (data.names.length !== data.topics.length * data.dims || data.nameScales.length !== data.topics.length) {
      throw new Error(
        `Knowledge base is inconsistent: ${data.topics.length} topics, ${data.names.length / data.dims} name vectors, ${data.nameScales.length} scales`,
      );
    }
    for (const topic of data.topics) {
      for (const label of [topic.name, ...topic.aliases]) {
        const key = normLabel(label);
        if (!this.exact.has(key)) this.exact.set(key, topic);
      }
    }
    // A folded key never overrides a true name or alias.
    for (const topic of data.topics) {
      for (const label of [topic.name, ...topic.aliases]) {
        const key = foldLabel(label);
        if (!this.folded.has(key)) this.folded.set(key, topic);
      }
    }
  }

  /** A knowledge base that knows nothing; scoring then relies on the typed words alone. */
  static empty(dims = 384): KnowledgeBase {
    return new KnowledgeBase({ dims, nameScales: [], topics: [], names: new Int8Array(0) });
  }

  get size(): number {
    return this.data.topics.length;
  }

  /** The topic whose name or alias is exactly what was typed (ignoring case, spacing and plurals). */
  lookup(phrase: string): KbTopic | null {
    return this.exact.get(normLabel(phrase)) ?? this.folded.get(foldLabel(phrase)) ?? null;
  }

  /**
   * How crowded the neighbourhood of a text is: the mean of its k largest cosine similarities
   * to the topic names. Generic, "about everything" text scores high and is discounted for it.
   * Returns 0 for an empty knowledge base.
   */
  crowd(vector: Float32Array, k: number): number {
    const { names, dims, nameScales } = this.data;
    const count = this.size;
    if (count === 0 || k <= 0) return 0;
    const top = new Float64Array(Math.min(k, count)).fill(-Infinity); // ascending: top[0] is the smallest kept
    for (let t = 0, offset = 0; t < count; t++, offset += dims) {
      let sum = 0;
      for (let i = 0; i < dims; i++) sum += names[offset + i]! * vector[i]!;
      const similarity = sum * nameScales[t]!;
      if (similarity > top[0]!) {
        let j = 1;
        while (j < top.length && similarity > top[j]!) {
          top[j - 1] = top[j]!;
          j++;
        }
        top[j - 1] = similarity;
      }
    }
    let total = 0;
    for (const value of top) total += value;
    return total / top.length;
  }

  /**
   * The k topics whose names sit closest to any of the given texts, closest first: a topic's
   * similarity is its best cosine to one of them.
   */
  nearest(vectors: readonly Float32Array[], k: number): { topic: KbTopic; similarity: number }[] {
    const { names, dims, nameScales, topics } = this.data;
    if (vectors.length === 0 || k <= 0) return [];
    const scored: { topic: KbTopic; similarity: number }[] = [];
    for (let t = 0, offset = 0; t < topics.length; t++, offset += dims) {
      let best = -Infinity;
      for (const vector of vectors) {
        let sum = 0;
        for (let i = 0; i < dims; i++) sum += names[offset + i]! * vector[i]!;
        if (sum > best) best = sum;
      }
      scored.push({ topic: topics[t]!, similarity: best * nameScales[t]! });
    }
    return scored.sort((a, b) => b.similarity - a.similarity).slice(0, k);
  }
}

/** Builds a knowledge base from the two packaged files (public/kb/topics.json and names.i8). */
export function knowledgeBaseFromFiles(
  topicsJson: { dims: number; nameScales: number[]; topics: KbTopic[] },
  names: ArrayBuffer | Int8Array,
): KnowledgeBase {
  return new KnowledgeBase({
    dims: topicsJson.dims,
    nameScales: topicsJson.nameScales,
    topics: topicsJson.topics,
    names: names instanceof Int8Array ? names : new Int8Array(names),
  });
}
