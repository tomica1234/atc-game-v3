import { describe, it, expect } from 'vitest';
import { SeededRandom, createSeededRandom } from '../../src/core/rng/seeded-random';

describe('SeededRandom', () => {
  describe('determinism', () => {
    it('produces the same sequence for the same seed', () => {
      const a = new SeededRandom(42);
      const b = new SeededRandom(42);

      const seqA = Array.from({ length: 100 }, () => a.next());
      const seqB = Array.from({ length: 100 }, () => b.next());

      expect(seqA).toEqual(seqB);
    });

    it('produces different sequences for different seeds', () => {
      const a = new SeededRandom(42);
      const b = new SeededRandom(43);

      const seqA = Array.from({ length: 50 }, () => a.next());
      const seqB = Array.from({ length: 50 }, () => b.next());

      expect(seqA).not.toEqual(seqB);
    });

    it('reproduces a sequence after reset', () => {
      const rng = new SeededRandom(12345);
      const first = Array.from({ length: 20 }, () => rng.next());

      rng.reset();
      const second = Array.from({ length: 20 }, () => rng.next());

      expect(second).toEqual(first);
    });

    it('reproduces a sequence after state save/restore', () => {
      const rng = new SeededRandom(777);
      for (let i = 0; i < 10; i++) rng.next();

      const savedState = rng.getState();
      const forward = Array.from({ length: 20 }, () => rng.next());

      rng.setState(savedState);
      const replayed = Array.from({ length: 20 }, () => rng.next());

      expect(replayed).toEqual(forward);
    });

    it('tracks how many values have been drawn', () => {
      const rng = new SeededRandom(1);
      expect(rng.getDrawCount()).toBe(0);
      rng.next();
      rng.nextInt(0, 10);
      expect(rng.getDrawCount()).toBe(2);
    });
  });

  describe('range guarantees', () => {
    it('keeps next() inside [0, 1)', () => {
      const rng = new SeededRandom(2024);
      for (let i = 0; i < 10_000; i++) {
        const v = rng.next();
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    });

    it('keeps nextInt() inside the inclusive bounds', () => {
      const rng = new SeededRandom(99);
      for (let i = 0; i < 2000; i++) {
        const v = rng.nextInt(3, 7);
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(3);
        expect(v).toBeLessThanOrEqual(7);
      }
    });

    it('can return both endpoints of nextInt', () => {
      const rng = new SeededRandom(5);
      const seen = new Set<number>();
      for (let i = 0; i < 500; i++) seen.add(rng.nextInt(1, 3));
      expect(seen.has(1)).toBe(true);
      expect(seen.has(3)).toBe(true);
    });

    it('keeps nextFloat() inside [min, max)', () => {
      const rng = new SeededRandom(31337);
      for (let i = 0; i < 2000; i++) {
        const v = rng.nextFloat(-5, 5);
        expect(v).toBeGreaterThanOrEqual(-5);
        expect(v).toBeLessThan(5);
      }
    });

    it('rejects an inverted integer range', () => {
      const rng = new SeededRandom(1);
      expect(() => rng.nextInt(10, 5)).toThrow(RangeError);
    });
  });

  describe('statistical properties', () => {
    it('produces a roughly uniform distribution', () => {
      const rng = new SeededRandom(4242);
      const samples = Array.from({ length: 20_000 }, () => rng.next());

      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      expect(mean).toBeCloseTo(0.5, 2);

      // Ten equal-sized buckets should each hold about 10% of the samples.
      const buckets = new Array<number>(10).fill(0);
      for (const s of samples) {
        const index = Math.min(9, Math.floor(s * 10));
        buckets[index] = (buckets[index] ?? 0) + 1;
      }
      for (const count of buckets) {
        expect((count ?? 0) / samples.length).toBeCloseTo(0.1, 2);
      }
    });

    it('produces a normal distribution with the requested mean and spread', () => {
      const rng = new SeededRandom(8080);
      const samples = Array.from({ length: 20_000 }, () => rng.nextNormal(100, 15));

      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      expect(mean).toBeCloseTo(100, 0);

      const variance = samples.reduce((acc, s) => acc + (s - mean) ** 2, 0) / (samples.length - 1);
      expect(Math.sqrt(variance)).toBeCloseTo(15, 0);
    });
  });

  describe('helpers', () => {
    it('returns a boolean with the requested bias', () => {
      const rng = new SeededRandom(64);
      let trues = 0;
      const trials = 5000;
      for (let i = 0; i < trials; i++) if (rng.nextBool(0.75)) trues++;

      expect(trues / trials).toBeCloseTo(0.75, 2);
    });

    it('picks elements from an array', () => {
      const rng = new SeededRandom(11);
      const items = ['a', 'b', 'c'];
      for (let i = 0; i < 200; i++) {
        expect(items).toContain(rng.pick(items));
      }
    });

    it('returns undefined when picking from an empty array', () => {
      const rng = new SeededRandom(1);
      expect(rng.pick([])).toBeUndefined();
    });

    it('shuffles without mutating the input and preserves membership', () => {
      const rng = new SeededRandom(2718);
      const original = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const shuffled = rng.shuffle(original);

      expect(original).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect([...shuffled].sort((a, b) => a - b)).toEqual(original);
    });

    it('actually reorders on shuffle', () => {
      const rng = new SeededRandom(1234);
      const original = Array.from({ length: 50 }, (_, i) => i);
      expect(rng.shuffle(original)).not.toEqual(original);
    });
  });

  describe('seed handling', () => {
    it('coerces seeds to unsigned 32-bit integers', () => {
      const negative = new SeededRandom(-1);
      const unsigned = new SeededRandom(4294967295);
      expect(negative.getSeed()).toBe(unsigned.getSeed());

      // Same first value, because the underlying state is identical.
      expect(new SeededRandom(-1).next()).toBe(new SeededRandom(4294967295).next());
    });

    it('reports the seed it was constructed with', () => {
      expect(createSeededRandom(42).getSeed()).toBe(42);
    });

    it('rejects non-finite seeds', () => {
      expect(() => new SeededRandom(Number.NaN)).toThrow(RangeError);
      expect(() => new SeededRandom(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    });
  });
});
