/**
 * Altitude units.
 *
 * Storage convention: aircraft altitude is **always MSL in feet**. AGL is a
 * derived value that requires the airport elevation, and it exists as its own
 * brand so the two can never be compared or assigned to each other by accident.
 */

declare const altitudeBrand: unique symbol;

type Brand<B extends string> = { readonly [altitudeBrand]: B };

/** Altitude in feet above mean sea level. The canonical stored form. */
export type AltitudeFeetMSL = number & Brand<'AltitudeFeetMSL'>;

/** Height in feet above ground level (derived, display/checks only). */
export type AltitudeFeetAGL = number & Brand<'AltitudeFeetAGL'>;

/** Vertical distance in feet, unsigned or signed by context. */
export type VerticalDistanceFeet = number & Brand<'VerticalDistanceFeet'>;

/** Create an MSL altitude. */
export function altitudeMSL(value: number): AltitudeFeetMSL {
  return value as AltitudeFeetMSL;
}

/** Create an AGL height. */
export function altitudeAGL(value: number): AltitudeFeetAGL {
  return value as AltitudeFeetAGL;
}

/** Create a vertical distance in feet. */
export function verticalFeet(value: number): VerticalDistanceFeet {
  return value as VerticalDistanceFeet;
}

/** Airport elevation expressed in feet MSL. */
export type AirportElevationFT = number & Brand<'AirportElevationFT'>;

/** Create an airport elevation value. */
export function airportElevationFT(value: number): AirportElevationFT {
  return value as AirportElevationFT;
}

/** MSL to AGL, given the airfield elevation. */
export function mslToAgl(msl: AltitudeFeetMSL, elevation: AirportElevationFT): AltitudeFeetAGL {
  return altitudeAGL(msl - elevation);
}

/** AGL to MSL, given the airfield elevation. */
export function aglToMsl(agl: AltitudeFeetAGL, elevation: AirportElevationFT): AltitudeFeetMSL {
  return altitudeMSL(agl + elevation);
}

/** Signed vertical difference between two MSL altitudes (b - a). */
export function altitudeDifference(a: AltitudeFeetMSL, b: AltitudeFeetMSL): VerticalDistanceFeet {
  return verticalFeet(b - a);
}

/** Absolute vertical separation between two MSL altitudes. */
export function absoluteVerticalSeparation(
  a: AltitudeFeetMSL,
  b: AltitudeFeetMSL,
): VerticalDistanceFeet {
  return verticalFeet(Math.abs(b - a));
}

/** Standard transition altitude used for flight-level formatting. */
export const TRANSITION_ALTITUDE_FT = altitudeMSL(18000);

/**
 * Format an MSL altitude the way a controller reads it: flight levels above
 * transition, otherwise the bare altitude. 35000 → "FL350", 5000 → "5000".
 */
export function formatAltitude(msl: AltitudeFeetMSL): string {
  if (msl >= TRANSITION_ALTITUDE_FT) {
    const thousands = Math.floor(msl / 100);
    return `FL${thousands.toString().padStart(3, '0')}`;
  }
  return Math.round(msl).toString();
}
