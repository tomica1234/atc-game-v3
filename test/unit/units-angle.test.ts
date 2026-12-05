import { describe, it, expect } from 'vitest';
import {
  degrees,
  radians,
  degreesToRadians,
  radiansToDegrees,
  normalizeHeading,
  shortestAngleDifference,
  calculateTurnDirection,
  approachHeading,
  trueToMagnetic,
  magneticToTrue,
  runwayNumberFromMagneticHeading,
  reciprocalHeading,
} from '../../src/core/units/angle';

describe('angle units', () => {
  it('normalizes headings into [0, 360) on construction', () => {
    expect(degrees(370)).toBe(10);
    expect(degrees(-10)).toBe(350);
    expect(degrees(720)).toBe(0);
    expect(degrees(-360)).toBe(0);
    expect(degrees(359.9)).toBeCloseTo(359.9, 10);
  });

  it('converts between degrees and radians', () => {
    expect(degreesToRadians(degrees(180))).toBeCloseTo(radians(Math.PI), 12);
    expect(radiansToDegrees(radians(Math.PI / 2))).toBe(90);
    expect(radiansToDegrees(radians(-Math.PI / 2))).toBe(270);
  });

  it('folds angle differences into (-180, 180]', () => {
    expect(shortestAngleDifference(degrees(0), degrees(90))).toBeCloseTo(90, 10);
    expect(shortestAngleDifference(degrees(0), degrees(270))).toBeCloseTo(-90, 10);
    expect(shortestAngleDifference(degrees(350), degrees(10))).toBeCloseTo(20, 10);
    expect(shortestAngleDifference(degrees(10), degrees(350))).toBeCloseTo(-20, 10);
    // Exactly opposite: sign is arbitrary but must be consistent.
    expect(Math.abs(shortestAngleDifference(degrees(0), degrees(180)))).toBe(180);
  });

  it('picks the shortest turn direction', () => {
    expect(calculateTurnDirection(degrees(0), degrees(90))).toBe('RIGHT');
    expect(calculateTurnDirection(degrees(0), degrees(270))).toBe('LEFT');
    // The wrap-around case that trips up naive implementations.
    expect(calculateTurnDirection(degrees(350), degrees(10))).toBe('RIGHT');
    expect(calculateTurnDirection(degrees(10), degrees(350))).toBe('LEFT');
  });

  it('limits heading change per update', () => {
    // A 90° turn at 3°/s capped to 2° per step moves only 2°.
    expect(approachHeading(degrees(0), degrees(90), 2)).toBe(2);
    // Once within the cap, snap exactly onto the target.
    expect(approachHeading(degrees(89), degrees(90), 2)).toBe(90);
    // Negative direction is respected.
    expect(approachHeading(degrees(0), degrees(350), 5)).toBe(355);
  });

  it('applies magnetic variation consistently', () => {
    const variation = -5.2;
    // True 270° with -5.2° variation → magnetic ~264.8°
    expect(trueToMagnetic(degrees(270), variation)).toBeCloseTo(264.8, 9);
    // And the inverse recovers the original true heading.
    expect(magneticToTrue(trueToMagnetic(degrees(270), variation), variation)).toBeCloseTo(270, 9);
  });

  it('derives runway numbers from magnetic headings', () => {
    expect(runwayNumberFromMagneticHeading(degrees(274))).toBe('27');
    expect(runwayNumberFromMagneticHeading(degrees(92))).toBe('09');
    expect(runwayNumberFromMagneticHeading(degrees(355))).toBe('36');
    expect(runwayNumberFromMagneticHeading(degrees(344))).toBe('34');
  });

  it('computes reciprocal headings', () => {
    expect(reciprocalHeading(degrees(340))).toBe(160);
    expect(reciprocalHeading(degrees(160))).toBe(340);
    expect(reciprocalHeading(reciprocalHeading(degrees(123)))).toBeCloseTo(123, 9);
  });

  it('keeps heading normalization idempotent', () => {
    for (const value of [0, 45, 89.5, 180, 359]) {
      expect(normalizeHeading(normalizeHeading(degrees(value)))).toBe(
        normalizeHeading(degrees(value)),
      );
    }
  });
});
