/**
 * Distance units.
 *
 * Branded types make it impossible to pass nautical miles where meters are
 * expected: the compiler rejects the assignment because the brand strings
 * differ. Every value must be created through a constructor below, and every
 * unit change must go through an explicit conversion function.
 */

/** 1 nautical mile in meters (exact, by international definition). */
export const METERS_PER_NAUTICAL_MILE = 1852;

/** 1 foot in meters (exact, by international definition). */
export const METERS_PER_FOOT = 0.3048;

declare const distanceBrand: unique symbol;

/** A branded numeric type. `B` distinguishes one unit from another. */
type Brand<B extends string> = { readonly [distanceBrand]: B };

export type DistanceMeters = number & Brand<'DistanceMeters'>;
export type DistanceNauticalMiles = number & Brand<'DistanceNauticalMiles'>;
export type DistanceFeet = number & Brand<'DistanceFeet'>;

/** Create a distance in meters. */
export function meters(value: number): DistanceMeters {
  return value as DistanceMeters;
}

/** Create a distance in nautical miles. */
export function nauticalMiles(value: number): DistanceNauticalMiles {
  return value as DistanceNauticalMiles;
}

/** Create a distance in feet. */
export function feet(value: number): DistanceFeet {
  return value as DistanceFeet;
}

/** Meters to nautical miles. */
export function metersToNM(m: DistanceMeters): DistanceNauticalMiles {
  return nauticalMiles(m / METERS_PER_NAUTICAL_MILE);
}

/** Nautical miles to meters. */
export function nmToMeters(nm: DistanceNauticalMiles): DistanceMeters {
  return meters(nm * METERS_PER_NAUTICAL_MILE);
}

/** Feet to meters. */
export function feetToMeters(ft: DistanceFeet): DistanceMeters {
  return meters(ft * METERS_PER_FOOT);
}

/** Meters to feet. */
export function metersToFeet(m: DistanceMeters): DistanceFeet {
  return feet(m / METERS_PER_FOOT);
}

/** Nautical miles to feet (used for altitude-adjacent distance readouts). */
export function nmToFeet(nm: DistanceNauticalMiles): DistanceFeet {
  return metersToFeet(nmToMeters(nm));
}

/** Feet to nautical miles. */
export function feetToNM(ft: DistanceFeet): DistanceNauticalMiles {
  return metersToNM(feetToMeters(ft));
}

/** Common separation and threshold distances, pre-branded for readability. */
export const SEPARATION_LATERAL_3NM = nauticalMiles(3);
export const SEPARATION_LATERAL_1_5NM = nauticalMiles(1.5);
export const TOUCHDOWN_AGL_THRESHOLD_FT = feet(50);
