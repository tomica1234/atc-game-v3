import { describe, it, expect } from 'vitest';
import {
  lerp,
  lerpPosition,
  lerpAngle,
  smoothstep,
  computeRenderAlpha,
} from '../../src/core/math/interpolation';
import { position } from '../../src/core/math/vector2d';

describe('interpolation', () => {
  describe('lerp', () => {
    it('interpolates linearly', () => {
      expect(lerp(0, 100, 0)).toBe(0);
      expect(lerp(0, 100, 0.5)).toBe(50);
      expect(lerp(0, 100, 1)).toBe(100);
      expect(lerp(-10, 10, 0.25)).toBe(-5);
    });

    it('interpolates positions', () => {
      const a = position(0, 0);
      const b = position(100, 200);
      expect(lerpPosition(a, b, 0.5)).toEqual({ x: 50, y: 100 });
    });
  });

  describe('lerpAngle', () => {
    it('takes the shortest arc rather than sweeping the long way', () => {
      // Naive lerp from 350 to 10 would travel backwards through 180.
      const result = lerpAngle(350, 10, 0.5);
      expect(result).toBeCloseTo(0, 9);
    });

    it('stays inside [0, 360)', () => {
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const result = lerpAngle(300, 60, t);
        expect(result).toBeGreaterThanOrEqual(0);
        expect(result).toBeLessThan(360);
      }
    });

    it('hits the endpoints exactly', () => {
      expect(lerpAngle(10, 80, 0)).toBeCloseTo(10, 9);
      expect(lerpAngle(10, 80, 1)).toBeCloseTo(80, 9);
    });

    it('handles the negative wrap-around branch', () => {
      // Going from 10 to 350 counter-clockwise: the raw difference is +340,
      // which must fold to -20 so the sweep does not cross 180.
      expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0, 9);
      // Exactly opposite headings resolve deterministically.
      expect(() => lerpAngle(0, 180, 0.5)).not.toThrow();
    });
  });

  describe('smoothstep', () => {
    it('eases at the endpoints and passes through 0.5 in the middle', () => {
      expect(smoothstep(0)).toBe(0);
      expect(smoothstep(1)).toBe(1);
      expect(smoothstep(0.5)).toBeCloseTo(0.5, 12);
    });

    it('clamps out-of-range input', () => {
      expect(smoothstep(-1)).toBe(0);
      expect(smoothstep(2)).toBe(1);
    });
  });

  describe('computeRenderAlpha', () => {
    it('maps leftover accumulator time into [0, 1)', () => {
      const fixedDt = 1 / 60;
      expect(computeRenderAlpha(0, fixedDt)).toBe(0);
      expect(computeRenderAlpha(fixedDt / 2, fixedDt)).toBeCloseTo(0.5, 12);
      expect(computeRenderAlpha(fixedDt * 0.999, fixedDt)).toBeCloseTo(0.999, 6);
    });

    it('clamps an over-full accumulator instead of overshooting', () => {
      const fixedDt = 1 / 60;
      expect(computeRenderAlpha(fixedDt * 3, fixedDt)).toBe(1);
    });

    it('rejects a non-positive tick size', () => {
      expect(() => computeRenderAlpha(0.01, 0)).toThrow(RangeError);
      expect(() => computeRenderAlpha(0.01, -1)).toThrow(RangeError);
    });
  });
});
