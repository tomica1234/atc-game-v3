import { describe, it, expect } from 'vitest';
import {
  DEFAULT_EPSILON,
  ALTITUDE_EPSILON_FT,
  nearlyEqual,
  altitudesEqual,
  clamp,
  inRange,
  roundTo,
} from '../../src/core/math/epsilon';

describe('floating-point helpers', () => {
  describe('nearlyEqual', () => {
    it('treats identical values as equal', () => {
      expect(nearlyEqual(1, 1)).toBe(true);
      expect(nearlyEqual(-0.5, -0.5)).toBe(true);
    });

    it('tolerates tiny accumulated error', () => {
      // The classic case: 0.1 + 0.2 !== 0.3 in IEEE 754.
      expect(0.1 + 0.2).not.toBe(0.3);
      expect(nearlyEqual(0.1 + 0.2, 0.3)).toBe(true);
    });

    it('rejects differences beyond the tolerance', () => {
      expect(nearlyEqual(1, 1.001)).toBe(false);
      expect(nearlyEqual(0, 1e-6)).toBe(false);
    });

    it('honours a custom epsilon', () => {
      expect(nearlyEqual(1, 1.05, 0.1)).toBe(true);
      expect(nearlyEqual(1, 1.05, 0.01)).toBe(false);
    });

    it('uses the documented default epsilon', () => {
      expect(DEFAULT_EPSILON).toBe(1e-9);
      // Just inside and just outside the default tolerance.
      expect(nearlyEqual(0, 9e-10)).toBe(true);
      expect(nearlyEqual(0, 2e-9)).toBe(false);
    });
  });

  describe('altitudesEqual', () => {
    it('uses a tenth-of-a-foot tolerance', () => {
      expect(ALTITUDE_EPSILON_FT).toBe(0.1);
      expect(altitudesEqual(5000, 5000)).toBe(true);
      expect(altitudesEqual(5000, 5000.05)).toBe(true);
      expect(altitudesEqual(5000, 5001)).toBe(false);
    });

    it('is asymmetric-safe in both directions', () => {
      expect(altitudesEqual(3000.02, 3000)).toBe(true);
      expect(altitudesEqual(3000, 3000.02)).toBe(true);
    });
  });

  describe('clamp', () => {
    it('clamps into the inclusive range', () => {
      expect(clamp(5, 0, 10)).toBe(5);
      expect(clamp(-5, 0, 10)).toBe(0);
      expect(clamp(15, 0, 10)).toBe(10);
    });

    it('passes the boundaries through untouched', () => {
      expect(clamp(0, 0, 10)).toBe(0);
      expect(clamp(10, 0, 10)).toBe(10);
    });

    it('works with negative ranges', () => {
      expect(clamp(-20, -10, -5)).toBe(-10);
      expect(clamp(-1, -10, -5)).toBe(-5);
    });

    it('rejects an inverted range rather than returning nonsense', () => {
      expect(() => clamp(5, 10, 0)).toThrow(RangeError);
    });
  });

  describe('inRange', () => {
    it('includes both endpoints', () => {
      expect(inRange(5, 0, 10)).toBe(true);
      expect(inRange(0, 0, 10)).toBe(true);
      expect(inRange(10, 0, 10)).toBe(true);
    });

    it('rejects values outside the range', () => {
      expect(inRange(-0.1, 0, 10)).toBe(false);
      expect(inRange(10.1, 0, 10)).toBe(false);
    });
  });

  describe('roundTo', () => {
    it('rounds to the requested number of decimals', () => {
      expect(roundTo(3.14159, 2)).toBe(3.14);
      expect(roundTo(3.14159, 0)).toBe(3);
      expect(roundTo(3.14159, 4)).toBe(3.1416);
    });

    it('handles negative values', () => {
      expect(roundTo(-3.14159, 2)).toBe(-3.14);
    });

    it('avoids float artifacts leaking into the result', () => {
      // 0.1 + 0.2 rounds cleanly instead of yielding 0.30000000000000004.
      expect(roundTo(0.1 + 0.2, 10)).toBe(0.3);
    });

    it('is a no-op at zero decimals for whole numbers', () => {
      expect(roundTo(42, 0)).toBe(42);
    });
  });
});
