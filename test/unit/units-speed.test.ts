import { describe, it, expect } from 'vitest';
import type { SpeedKnots } from '../../src/core/units/speed';
import {
  MPS_PER_KNOT,
  knots,
  metersPerSecond,
  verticalSpeedFPM,
  knotsToMPS,
  mpsToKnots,
  knotsToFPM,
  fpmToKnots,
  fpmToMPS,
  mpsToFPM,
  distanceTraveled,
  REFERENCE_SPEEDS,
  negateVerticalSpeed,
  absoluteVerticalSpeed,
  isLevel,
} from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';

describe('speed units', () => {
  it('defines one knot as exactly 1852/3600 m/s', () => {
    expect(MPS_PER_KNOT).toBeCloseTo(0.5144444, 7);
    // Exact form: 1 kt is one nautical mile per hour.
    expect(knotsToMPS(knots(3600))).toBeCloseTo(1852, 9);
  });

  it('converts knots to m/s', () => {
    expect(knotsToMPS(knots(100))).toBeCloseTo(metersPerSecond(51.4444), 3);
    expect(knotsToMPS(knots(0))).toBe(0);
  });

  it('converts m/s to knots', () => {
    expect(mpsToKnots(metersPerSecond(51.4444))).toBeCloseTo(100, 3);
  });

  it('round-trips knots → m/s → knots', () => {
    for (const value of [0, 80, 140, 250, 320, 500]) {
      expect(mpsToKnots(knotsToMPS(knots(value)))).toBeCloseTo(value, 9);
    }
  });

  it('converts vertical speeds between FPM and knots', () => {
    // A standard 1000 fpm climb is about 164 ft/min per 100 kt of groundspeed;
    // the direct conversion factor is ~101.27 ft/min per knot.
    expect(knotsToFPM(knots(10))).toBeCloseTo(verticalSpeedFPM(1012.69), 1);
    expect(fpmToKnots(verticalSpeedFPM(1012.69))).toBeCloseTo(10, 3);
  });

  it('converts vertical speeds between FPM and m/s', () => {
    // 1000 fpm = 1000 * 0.3048 / 60 ≈ 5.08 m/s
    expect(fpmToMPS(verticalSpeedFPM(1000))).toBeCloseTo(metersPerSecond(5.08), 2);
    expect(mpsToFPM(metersPerSecond(5.08))).toBeCloseTo(verticalSpeedFPM(1000), 0);
  });

  it('computes distance traveled over a time step', () => {
    // 200 kt for 60 s: 200 * 1852/3600 * 60 ≈ 6173.3 m
    const dist = distanceTraveled(knots(200), seconds(60));
    expect(dist).toBeCloseTo(6173.33, 1);

    // One tick at 200 kt is about 1.71 m (200 × 1852/3600 / 60).
    const oneTick = distanceTraveled(knots(200), seconds(1 / 60));
    expect(oneTick).toBeCloseTo(1.7148, 3);
  });

  it('provides sane reference speeds', () => {
    expect(REFERENCE_SPEEDS.TAXI_MAX).toBe(25);
    expect(REFERENCE_SPEEDS.PUSHBACK).toBe(4);
    expect(REFERENCE_SPEEDS.APPROACH_NARROWBODY).toBe(140);
  });

  describe('vertical rate sign helpers', () => {
    it('negates a vertical rate while preserving the brand', () => {
      expect(negateVerticalSpeed(verticalSpeedFPM(1500))).toBe(verticalSpeedFPM(-1500));
      expect(negateVerticalSpeed(verticalSpeedFPM(-1500))).toBe(verticalSpeedFPM(1500));
      expect(negateVerticalSpeed(verticalSpeedFPM(0))).toBe(verticalSpeedFPM(0));
    });

    it('returns the magnitude of a vertical rate', () => {
      expect(absoluteVerticalSpeed(verticalSpeedFPM(-1800))).toBe(verticalSpeedFPM(1800));
      expect(absoluteVerticalSpeed(verticalSpeedFPM(1800))).toBe(verticalSpeedFPM(1800));
    });

    it('detects level flight', () => {
      expect(isLevel(verticalSpeedFPM(0))).toBe(true);
      expect(isLevel(verticalSpeedFPM(-1))).toBe(false);
      expect(isLevel(verticalSpeedFPM(1))).toBe(false);
    });

    it('round-trips a negation', () => {
      const rate = verticalSpeedFPM(2200);
      expect(negateVerticalSpeed(negateVerticalSpeed(rate))).toBe(rate);
    });
  });

  it('keeps knots and m/s distinct at the type level', () => {
    // @ts-expect-error a vertical rate is not a ground speed
    const wrong: SpeedKnots = verticalSpeedFPM(1000);
    expect(wrong).toBe(1000);
  });
});
