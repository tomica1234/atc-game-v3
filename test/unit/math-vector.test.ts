import { describe, it, expect } from 'vitest';
import {
  position,
  ORIGIN,
  distance,
  distanceSquared,
  add,
  subtract,
  scale,
  magnitude,
  normalize,
  bearing,
  speedHeadingToVelocity,
  velocityToSpeedHeading,
  integratePosition,
  crossTrackDistance,
  projectOntoSegment,
  pointAlongSegment,
  rotate,
} from '../../src/core/math/vector2d';
import { degrees, knots } from '../../src/core/units';

describe('vector2d', () => {
  describe('basic arithmetic', () => {
    it('adds, subtracts and scales vectors', () => {
      expect(add(position(1, 2), position(3, 4))).toEqual({ x: 4, y: 6 });
      expect(subtract(position(3, 4), position(1, 2))).toEqual({ x: 2, y: 2 });
      expect(scale(position(1, 2), 3)).toEqual({ x: 3, y: 6 });
    });

    it('computes Euclidean distance in meters', () => {
      expect(distance(position(0, 0), position(3, 4))).toBe(5);
      expect(distanceSquared(position(0, 0), position(3, 4))).toBe(25);
      expect(distance(position(10, 10), position(10, 10))).toBe(0);
    });

    it('computes magnitude and unit vectors', () => {
      expect(magnitude(position(3, 4))).toBe(5);
      expect(normalize(position(3, 4))).toEqual({ x: 0.6, y: 0.8 });
      // A zero vector has no direction; returning the origin avoids NaN.
      expect(normalize(position(0, 0))).toEqual(ORIGIN);
    });

    it('does not mutate its inputs', () => {
      const a = position(1, 2);
      const b = position(3, 4);
      add(a, b);
      subtract(a, b);
      scale(a, 5);
      expect(a).toEqual({ x: 1, y: 2 });
      expect(b).toEqual({ x: 3, y: 4 });
    });
  });

  describe('bearing (compass convention)', () => {
    it('treats north as 0° and east as 90°', () => {
      expect(bearing(ORIGIN, position(0, 100))).toBeCloseTo(0, 9);
      expect(bearing(ORIGIN, position(100, 0))).toBeCloseTo(90, 9);
      expect(bearing(ORIGIN, position(0, -100))).toBeCloseTo(180, 9);
      expect(bearing(ORIGIN, position(-100, 0))).toBeCloseTo(270, 9);
    });

    it('returns bearings in [0, 360)', () => {
      const b = bearing(ORIGIN, position(-100, -100));
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(360);
      expect(b).toBeCloseTo(225, 9);
    });

    it('is independent of distance', () => {
      expect(bearing(ORIGIN, position(1, 1))).toBeCloseTo(bearing(ORIGIN, position(1000, 1000)), 9);
    });
  });

  describe('speed/heading conversion', () => {
    it('converts north heading into a +Y velocity', () => {
      const v = speedHeadingToVelocity(knots(3600), degrees(0));
      expect(v.vx).toBeCloseTo(0, 9);
      expect(v.vy).toBeCloseTo(1852, 6);
    });

    it('converts east heading into a +X velocity', () => {
      const v = speedHeadingToVelocity(knots(3600), degrees(90));
      expect(v.vx).toBeCloseTo(1852, 6);
      expect(v.vy).toBeCloseTo(0, 9);
    });

    it('round-trips velocity → speed/heading', () => {
      const v = speedHeadingToVelocity(knots(250), degrees(47));
      const back = velocityToSpeedHeading(v);
      expect(back.speed).toBeCloseTo(250, 6);
      expect(back.heading).toBeCloseTo(47, 6);
    });

    it('handles a zero velocity without producing NaN', () => {
      const back = velocityToSpeedHeading({ vx: 0, vy: 0 });
      expect(back.speed).toBe(0);
      expect(Number.isNaN(back.heading)).toBe(false);
    });
  });

  describe('integration', () => {
    it('advances position along a heading for one minute', () => {
      // 200 kt north for 60 s ≈ 6173 m of northing.
      const v = speedHeadingToVelocity(knots(200), degrees(0));
      const next = integratePosition(position(0, 0), v, 60);
      expect(next.x).toBeCloseTo(0, 9);
      expect(next.y).toBeCloseTo(6173.33, 1);
    });

    it('is symmetric for opposite headings', () => {
      const east = integratePosition(ORIGIN, speedHeadingToVelocity(knots(200), degrees(90)), 30);
      const west = integratePosition(ORIGIN, speedHeadingToVelocity(knots(200), degrees(270)), 30);
      expect(east.x).toBeCloseTo(-west.x, 9);
    });
  });

  describe('geometry helpers', () => {
    it('computes cross-track distance from a line', () => {
      // Point 50 m off the east-west line through the origin.
      expect(crossTrackDistance(position(100, 50), position(0, 0), position(200, 0))).toBeCloseTo(
        50,
        9,
      );
      // A point on the line has zero cross-track distance.
      expect(crossTrackDistance(position(100, 0), position(0, 0), position(200, 0))).toBeCloseTo(
        0,
        9,
      );
    });

    it('projects points onto segments', () => {
      expect(projectOntoSegment(position(50, 0), ORIGIN, position(100, 0))).toBeCloseTo(0.5, 9);
      expect(projectOntoSegment(position(0, 0), ORIGIN, position(100, 0))).toBeCloseTo(0, 9);
      expect(projectOntoSegment(position(100, 0), ORIGIN, position(100, 0))).toBeCloseTo(1, 9);
    });

    it('interpolates along a segment', () => {
      expect(pointAlongSegment(ORIGIN, position(100, 200), 0.5)).toEqual({ x: 50, y: 100 });
      expect(pointAlongSegment(ORIGIN, position(100, 200), 0)).toEqual(ORIGIN);
    });

    it('handles a degenerate segment without dividing by zero', () => {
      // When a and b coincide there is no line, so fall back to point distance.
      expect(crossTrackDistance(position(3, 4), ORIGIN, ORIGIN)).toBeCloseTo(5, 9);
      expect(projectOntoSegment(position(10, 10), ORIGIN, ORIGIN)).toBe(0);
    });

    it('rotates points about the origin', () => {
      const quarter = rotate(position(1, 0), 90);
      expect(quarter.x).toBeCloseTo(0, 9);
      expect(quarter.y).toBeCloseTo(1, 9);

      // cos(180°) is not exactly -1 in floating point, so compare with a
      // tolerance rather than deep equality.
      const half = rotate(position(0, 1), 180);
      expect(half.x).toBeCloseTo(0, 9);
      expect(half.y).toBeCloseTo(-1, 9);

      // A full turn returns to the start.
      const full = rotate(position(3, 4), 360);
      expect(full.x).toBeCloseTo(3, 9);
      expect(full.y).toBeCloseTo(4, 9);
    });
  });
});
