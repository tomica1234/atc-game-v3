import { describe, it, expect } from 'vitest';
import type { DistanceMeters, DistanceNauticalMiles } from '../../src/core/units/distance';
import {
  METERS_PER_NAUTICAL_MILE,
  METERS_PER_FOOT,
  meters,
  nauticalMiles,
  feet,
  metersToNM,
  nmToMeters,
  feetToMeters,
  metersToFeet,
  nmToFeet,
  feetToNM,
  SEPARATION_LATERAL_3NM,
} from '../../src/core/units/distance';

describe('distance units', () => {
  it('uses the exact international definitions', () => {
    expect(METERS_PER_NAUTICAL_MILE).toBe(1852);
    expect(METERS_PER_FOOT).toBe(0.3048);
  });

  it('converts meters to nautical miles', () => {
    expect(metersToNM(meters(1852))).toBeCloseTo(1, 10);
    expect(metersToNM(meters(5556))).toBeCloseTo(3, 9);
    expect(metersToNM(meters(0))).toBe(0);
  });

  it('converts nautical miles to meters', () => {
    expect(nmToMeters(nauticalMiles(1))).toBe(1852);
    expect(nmToMeters(nauticalMiles(3))).toBeCloseTo(5556, 9);
  });

  it('round-trips meters → NM → meters without meaningful loss', () => {
    const original = meters(12345.678);
    const recovered = nmToMeters(metersToNM(original));
    expect(recovered).toBeCloseTo(original, 6);
  });

  it('converts feet and meters both ways', () => {
    expect(feetToMeters(feet(1))).toBeCloseTo(0.3048, 10);
    expect(metersToFeet(meters(0.3048))).toBeCloseTo(1, 10);
    // A runway length sanity check: 3000 m ≈ 9842.5 ft
    expect(metersToFeet(meters(3000))).toBeCloseTo(9842.52, 2);
  });

  it('converts nautical miles to feet and back', () => {
    expect(nmToFeet(nauticalMiles(1))).toBeCloseTo(6076.12, 2);
    expect(feetToNM(nmToFeet(nauticalMiles(3)))).toBeCloseTo(3, 9);
  });

  it('exposes the 3 NM separation constant in the right unit', () => {
    expect(SEPARATION_LATERAL_3NM).toBe(3);
    // And it corresponds to roughly 5.5 km.
    expect(nmToMeters(SEPARATION_LATERAL_3NM)).toBeCloseTo(5556, 6);
  });

  it('keeps branded types distinct at the type level', () => {
    // Compile-time guarantee: these assignments must fail to type-check.
    // @ts-expect-error nautical miles are not meters
    const wrongUnit: DistanceMeters = nauticalMiles(3);
    // @ts-expect-error feet are not nautical miles
    const alsoWrong: DistanceNauticalMiles = feet(6076);

    expect(wrongUnit).toBe(3);
    expect(alsoWrong).toBe(6076);
  });
});
