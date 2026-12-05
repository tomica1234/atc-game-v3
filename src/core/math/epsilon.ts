/**
 * Floating-point comparison helpers.
 *
 * Never use `===` on computed values: accumulated IEEE 754 error makes exact
 * equality unreliable across tick counts and platforms. Compare with a
 * tolerance appropriate to the physical quantity instead.
 */

/** Default tolerance for dimensionless comparisons. */
export const DEFAULT_EPSILON = 1e-9;

/** True when `a` and `b` differ by less than `epsilon`. */
export function nearlyEqual(a: number, b: number, epsilon: number = DEFAULT_EPSILON): boolean {
  return Math.abs(a - b) < epsilon;
}

/**
 * Tolerance for altitude comparisons in feet. 0.1 ft is well below any
 * operational threshold (touchdown detection uses 50 ft).
 */
export const ALTITUDE_EPSILON_FT = 0.1;

/** True when two altitudes are equal within `ALTITUDE_EPSILON_FT`. */
export function altitudesEqual(a: number, b: number): boolean {
  return nearlyEqual(a, b, ALTITUDE_EPSILON_FT);
}

/** Clamp `value` into the inclusive range [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (max < min) throw new RangeError(`clamp: max (${max}) must be >= min (${min})`);
  return Math.min(max, Math.max(min, value));
}

/** True when `value` lies within [min, max], inclusive. */
export function inRange(value: number, min: number, max: number): boolean {
  return value >= min && value <= max;
}

/** Round to a fixed number of decimal places without float artifacts leaking. */
export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
