/**
 * Speed units.
 *
 * Aviation speaks knots; physics integrates in meters per second. Keeping the
 * two behind separate brands means a knots value can never silently leak into
 * an m/s calculation.
 */

import type { DistanceMeters } from './distance';
import type { Seconds } from './time';

/** 1 knot = 1 nautical mile per hour, in meters per second (exact). */
export const MPS_PER_KNOT = 1852 / 3600; // 0.514444...

declare const speedBrand: unique symbol;

type Brand<B extends string> = { readonly [speedBrand]: B };

export type SpeedKnots = number & Brand<'SpeedKnots'>;
export type SpeedMPS = number & Brand<'SpeedMPS'>;

/** Create a speed in knots. */
export function knots(value: number): SpeedKnots {
  return value as SpeedKnots;
}

/** Create a speed in meters per second. */
export function metersPerSecond(value: number): SpeedMPS {
  return value as SpeedMPS;
}

/** Knots to meters per second. */
export function knotsToMPS(k: SpeedKnots): SpeedMPS {
  return metersPerSecond(k * MPS_PER_KNOT);
}

/** Meters per second to knots. */
export function mpsToKnots(mps: SpeedMPS): SpeedKnots {
  return knots(mps / MPS_PER_KNOT);
}

/** Knots to feet per minute (vertical speed readouts). */
export function knotsToFPM(k: SpeedKnots): VerticalSpeedFPM {
  // 1 knot = 6076.12 ft/h = 101.2686 ft/min
  return verticalSpeedFPM(k * 101.268595601);
}

/** Feet per minute to knots. */
export function fpmToKnots(fpm: VerticalSpeedFPM): SpeedKnots {
  return knots(fpm / 101.268595601);
}

declare const verticalBrand: unique symbol;

type VerticalBrand<B extends string> = { readonly [verticalBrand]: B };

/** Vertical speed in feet per minute (the FPM used in climb/descent rates). */
export type VerticalSpeedFPM = number & VerticalBrand<'VerticalSpeedFPM'>;

/** Create a vertical speed in feet per minute. Positive = climbing. */
export function verticalSpeedFPM(value: number): VerticalSpeedFPM {
  return value as VerticalSpeedFPM;
}

/**
 * Negate a vertical rate, preserving the brand.
 *
 * Descent rates are stored in profiles as positive magnitudes ("1500 fpm"), so
 * turning one into an actual descent needs an explicit sign flip. Doing that with
 * `-rate` on a branded number is a type error, which is the point: it forces the
 * intent to be written down.
 *
 * Zero maps to zero rather than -0. Negated zero compares equal but formats and
 * serialises differently, which would show up as "-0" in a readout.
 */
export function negateVerticalSpeed(fpm: VerticalSpeedFPM): VerticalSpeedFPM {
  const negated = -fpm;
  return verticalSpeedFPM(negated === 0 ? 0 : negated);
}

/** Magnitude of a vertical rate, as a positive value. */
export function absoluteVerticalSpeed(fpm: VerticalSpeedFPM): VerticalSpeedFPM {
  return verticalSpeedFPM(Math.abs(fpm));
}

/** True when the vertical rate is zero (level flight). */
export function isLevel(verticalSpeed: VerticalSpeedFPM): boolean {
  return verticalSpeed === 0;
}

/** Feet per minute to meters per second. */
export function fpmToMPS(fpm: VerticalSpeedFPM): SpeedMPS {
  return metersPerSecond((fpm * 0.3048) / 60);
}

/** Meters per second of vertical rate to feet per minute. */
export function mpsToFPM(mps: SpeedMPS): VerticalSpeedFPM {
  return verticalSpeedFPM((mps / 0.3048) * 60);
}

/**
 * Convert a speed to a distance covered over `dt`. This is the bridge between
 * the knots domain and the meters domain used by position integration.
 */
export function distanceTraveled(speed: SpeedKnots, dt: Seconds): DistanceMeters {
  const mps = knotsToMPS(speed);
  return (mps * dt) as DistanceMeters;
}

/** Common reference speeds used across scenarios. */
export const REFERENCE_SPEEDS = {
  /** Standard-rate turn reference speed for a jet. */
  TURN_REFERENCE: knots(200),
  /** Typical taxi speed limit on the movement area. */
  TAXI_MAX: knots(25),
  /** Pushback tug speed. */
  PUSHBACK: knots(4),
  /** Approach speed for a narrowbody at landing weight. */
  APPROACH_NARROWBODY: knots(140),
} as const;
