import { describe, expect, it } from 'vitest';
import { cosineSimilarity, dot, fingerprint, mean, stddev } from '@/engine/math';

describe('math', () => {
  it('computes cosine similarity', () => {
    const a = new Float32Array([1, 0, 0]);
    expect(cosineSimilarity(a, new Float32Array([2, 0, 0]))).toBeCloseTo(1);
    expect(cosineSimilarity(a, new Float32Array([0, 3, 0]))).toBeCloseTo(0);
    expect(cosineSimilarity(a, new Float32Array([-1, 0, 0]))).toBeCloseTo(-1);
    expect(cosineSimilarity(a, new Float32Array(3))).toBe(0);
  });

  it('dot equals cosine for unit vectors', () => {
    const a = new Float32Array([0.6, 0.8]);
    const b = new Float32Array([0.8, 0.6]);
    expect(dot(a, b)).toBeCloseTo(cosineSimilarity(a, b));
  });

  it('fingerprints are stable and sensitive to content', () => {
    expect(fingerprint('hello')).toBe(fingerprint('hello'));
    expect(fingerprint('hello')).not.toBe(fingerprint('hellp'));
    expect(fingerprint('ab')).not.toBe(fingerprint('ba'));
    expect(fingerprint('')).toMatch(/^[0-9a-f]{16}$/);
  });

  it('mean and stddev', () => {
    expect(mean([1, 2, 3])).toBe(2);
    expect(stddev([2, 2, 2])).toBe(0);
    expect(stddev([1, 3])).toBe(1);
  });
});
