import { describe, expect, it } from 'vitest';
import { foldLabel, KnowledgeBase, normLabel } from '@/engine/kb';

/** A tiny knowledge base with 4-dimensional name vectors. */
function tiny() {
  const topics = [
    { name: 'mukbang', aliases: ['eating show', 'eating videos'], terms: ['seafood boil'] },
    { name: 'rock & roll', aliases: ["rock 'n' roll"], terms: ['guitar riff'] },
    { name: 'glass', aliases: [], terms: ['glassblowing'] },
  ];
  // unit vectors along the first three axes, packed with one scale per vector
  const names = new Int8Array([100, 0, 0, 0, 0, 50, 0, 0, 0, 0, 127, 0]);
  return new KnowledgeBase({ dims: 4, nameScales: [0.01, 0.02, 1 / 127], topics, names });
}

describe('label normalisation', () => {
  it('ignores case, spacing, apostrophe style and ampersands', () => {
    expect(normLabel('  Rock  &  Roll ')).toBe('rock and roll');
    expect(normLabel('Rock ’n’ Roll')).toBe("rock 'n' roll");
  });

  it('folds plurals but leaves short words and double-s endings alone', () => {
    expect(foldLabel('Eating Shows')).toBe('eating show');
    expect(foldLabel('glass')).toBe('glass');
    expect(foldLabel('gas bus')).toBe('gas bus');
  });
});

describe('KnowledgeBase', () => {
  it('finds a topic by name or alias, ignoring case and plurals', () => {
    const kb = tiny();
    expect(kb.lookup('Mukbang')?.name).toBe('mukbang');
    expect(kb.lookup('eating shows')?.name).toBe('mukbang');
    expect(kb.lookup('Rock and Roll')?.name).toBe('rock & roll');
    expect(kb.lookup('glasses')).toBeNull(); // "glasse" is not "glass"
    expect(kb.lookup('eating')).toBeNull(); // no partial or fuzzy matches
  });

  it('measures how crowded a vector’s neighbourhood is', () => {
    const kb = tiny();
    const v = new Float32Array([0.8, 0.6, 0, 0]); // cosines to the three names: 0.8, 0.6, 0
    expect(kb.crowd(v, 1)).toBeCloseTo(0.8);
    expect(kb.crowd(v, 2)).toBeCloseTo(0.7);
    expect(kb.crowd(v, 3)).toBeCloseTo(1.4 / 3);
    expect(kb.crowd(v, 10)).toBeCloseTo(1.4 / 3); // k larger than the knowledge base
  });

  it('lists the topics nearest any of several texts, nearest first', () => {
    const kb = tiny();
    const v = new Float32Array([0.8, 0.6, 0, 0]); // cosines 0.8, 0.6, 0
    expect(kb.nearest([v], 2).map((n) => [n.topic.name, Number(n.similarity.toFixed(2))])).toEqual([
      ['mukbang', 0.8],
      ['rock & roll', 0.6],
    ]);
    // A topic counts with its best text: the second text is exactly "glass".
    expect(kb.nearest([v, new Float32Array([0, 0, 1, 0])], 3).map((n) => n.topic.name)).toEqual(['glass', 'mukbang', 'rock & roll']);
    expect(kb.nearest([v], 0)).toEqual([]);
    expect(kb.nearest([], 3)).toEqual([]);
    expect(KnowledgeBase.empty(4).nearest([v], 3)).toEqual([]);
  });

  it('an empty knowledge base matches nothing and adds no crowd', () => {
    const kb = KnowledgeBase.empty();
    expect(kb.lookup('anything')).toBeNull();
    expect(kb.crowd(new Float32Array(384), 10)).toBe(0);
  });

  it('rejects inconsistent data', () => {
    expect(() => new KnowledgeBase({ dims: 4, nameScales: [1], topics: [{ name: 'a', aliases: [], terms: [] }], names: new Int8Array(3) })).toThrow();
    expect(() => new KnowledgeBase({ dims: 4, nameScales: [], topics: [{ name: 'a', aliases: [], terms: [] }], names: new Int8Array(4) })).toThrow();
  });
});
