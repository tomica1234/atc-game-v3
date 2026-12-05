/**
 * Angle units and heading conventions.
 *
 * Conventions used throughout the project:
 *  - Headings are **true** bearings in degrees, normalized to [0, 360).
 *  - Magnetic heading is a display-only concern (see `trueToMagnetic`).
 *  - Radians follow the math convention used by `Math.sin`/`Math.cos`, but
 *    compass-style conversion (0° = north, increasing clockwise) lives here so
 *    physics code never re-derives it.
 */

/** Full circle in degrees. */
export const DEGREES_PER_CIRCLE = 360;

declare const angleBrand: unique symbol;

type Brand<B extends string> = { readonly [angleBrand]: B };

/** A compass heading or angle in degrees, normalized to [0, 360). */
export type HeadingDegrees = number & Brand<'HeadingDegrees'>;

/** An angle in radians (math convention, any magnitude). */
export type AngleRadians = number & Brand<'AngleRadians'>;

/**
 * Create a heading in degrees, normalizing into [0, 360).
 * `degrees(370)` → 10, `degrees(-10)` → 350.
 */
export function degrees(value: number): HeadingDegrees {
  return (((value % DEGREES_PER_CIRCLE) + DEGREES_PER_CIRCLE) %
    DEGREES_PER_CIRCLE) as HeadingDegrees;
}

/** Create an angle in radians without normalization. */
export function radians(value: number): AngleRadians {
  return value as AngleRadians;
}

/** Degrees to radians. */
export function degreesToRadians(d: HeadingDegrees): AngleRadians {
  return radians((d * Math.PI) / 180);
}

/** Radians to a normalized heading in degrees. */
export function radiansToDegrees(r: AngleRadians): HeadingDegrees {
  return degrees((r * 180) / Math.PI);
}

/** Normalize any number of degrees into [0, 360). Alias of `degrees`. */
export function normalizeHeading(heading: HeadingDegrees | number): HeadingDegrees {
  return degrees(heading);
}

/**
 * Signed difference `target - current` folded into (-180, 180].
 * Positive means turn clockwise (right), negative means counter-clockwise.
 */
export function shortestAngleDifference(current: HeadingDegrees, target: HeadingDegrees): number {
  let diff = (target - current) % DEGREES_PER_CIRCLE;
  if (diff > 180) diff -= DEGREES_PER_CIRCLE;
  if (diff <= -180) diff += DEGREES_PER_CIRCLE;
  return diff;
}

/** Which way is the shortest turn from `current` to `target`? */
export function calculateTurnDirection(
  current: HeadingDegrees,
  target: HeadingDegrees,
): 'LEFT' | 'RIGHT' {
  const clockwise = (target - current + DEGREES_PER_CIRCLE) % DEGREES_PER_CIRCLE;
  const counterClockwise = (current - target + DEGREES_PER_CIRCLE) % DEGREES_PER_CIRCLE;
  // Ties (exactly 180° apart) resolve to RIGHT for reproducibility.
  return clockwise <= counterClockwise ? 'RIGHT' : 'LEFT';
}

/**
 * Apply a signed angle difference to a heading, clamped by `maxDelta`.
 * Used by turn-rate-limited heading updates.
 */
export function approachHeading(
  current: HeadingDegrees,
  target: HeadingDegrees,
  maxDelta: number,
): HeadingDegrees {
  const diff = shortestAngleDifference(current, target);
  if (Math.abs(diff) <= maxDelta) return target;
  return degrees(current + Math.sign(diff) * maxDelta);
}

/** Convert a true heading to magnetic using the local variation. */
export function trueToMagnetic(trueHeading: HeadingDegrees, variation: number): HeadingDegrees {
  return degrees(trueHeading + variation);
}

/** Convert a magnetic heading back to true. */
export function magneticToTrue(magneticHeading: HeadingDegrees, variation: number): HeadingDegrees {
  return degrees(magneticHeading - variation);
}

/**
 * Derive the displayed runway number from a **magnetic** heading.
 * 274° → "27", 092° → "09", 355° → "36".
 *
 * The result is always two digits, because that is how runways are written on
 * charts and read out on frequency ("runway niner").
 */
export function runwayNumberFromMagneticHeading(magneticHeading: HeadingDegrees): string {
  const normalized = normalizeHeading(magneticHeading);
  // Round to the nearest ten; a value that rounds to 0 or 36 is runway 36.
  const number = Math.round(normalized / 10) % 36;
  return (number === 0 ? 36 : number).toString().padStart(2, '0');
}

/** The reciprocal heading (e.g. runway 34 ↔ runway 16). */
export function reciprocalHeading(heading: HeadingDegrees): HeadingDegrees {
  return degrees(heading + 180);
}
