/**
 * 2D vector operations in world space.
 *
 * World space is meters, X = East, Y = North (see docs/COORDINATE_SYSTEM.md).
 * These functions are pure: they allocate new objects and never mutate inputs,
 * which keeps the simulation snapshot immutable and easy to diff for replay.
 */

import type { DistanceMeters } from '../units/distance';
import type { HeadingDegrees } from '../units/angle';
import type { SpeedKnots, SpeedMPS } from '../units/speed';
import { knots, knotsToMPS, metersPerSecond, mpsToKnots } from '../units/speed';
import { degreesToRadians, normalizeHeading } from '../units/angle';

/** A point in world space: meters East (x) and North (y) of the reference point. */
export interface WorldPosition {
  readonly x: number;
  readonly y: number;
}

/** A velocity vector in world space, meters per second. */
export interface WorldVelocity {
  readonly vx: number;
  readonly vy: number;
}

/** Create a world position. */
export function position(x: number, y: number): WorldPosition {
  return { x, y };
}

/** The airport reference point (world origin). */
export const ORIGIN: WorldPosition = { x: 0, y: 0 };

/** Euclidean distance between two world positions, in meters. */
export function distance(a: WorldPosition, b: WorldPosition): DistanceMeters {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return Math.sqrt(dx * dx + dy * dy) as DistanceMeters;
}

/** Squared distance — cheaper than `distance` when only comparing magnitudes. */
export function distanceSquared(a: WorldPosition, b: WorldPosition): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

/** Add two vectors. */
export function add(a: WorldPosition, b: WorldPosition): WorldPosition {
  return { x: a.x + b.x, y: a.y + b.y };
}

/** Subtract `b` from `a`. */
export function subtract(a: WorldPosition, b: WorldPosition): WorldPosition {
  return { x: a.x - b.x, y: a.y - b.y };
}

/** Scale a vector by a scalar factor. */
export function scale(v: WorldPosition, factor: number): WorldPosition {
  return { x: v.x * factor, y: v.y * factor };
}

/** Magnitude (length) of a vector, in meters when the vector is a position delta. */
export function magnitude(v: WorldPosition): number {
  return Math.sqrt(v.x * v.x + v.y * v.y);
}

/** Magnitude of a velocity vector, in meters per second. */
export function velocityMagnitude(v: WorldVelocity): SpeedMPS {
  return metersPerSecond(Math.sqrt(v.vx * v.vx + v.vy * v.vy));
}

/** Unit vector in the direction of `v`, or the origin if `v` is zero-length. */
export function normalize(v: WorldPosition): WorldPosition {
  const len = magnitude(v);
  if (len === 0) return ORIGIN;
  return { x: v.x / len, y: v.y / len };
}

/**
 * Compass bearing from `from` to `to`, in degrees [0, 360).
 * 0° = north (+Y), 90° = east (+X). This is the aviation convention, not the
 * math `atan2(y, x)` convention — note the swapped arguments.
 */
export function bearing(from: WorldPosition, to: WorldPosition): HeadingDegrees {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const theta = Math.atan2(dx, dy);
  return normalizeHeading(((theta * 180) / Math.PI + 360) % 360);
}

/** Convert speed + heading into a velocity vector (m/s). */
export function speedHeadingToVelocity(speed: SpeedKnots, heading: HeadingDegrees): WorldVelocity {
  const mps = knotsToMPS(speed);
  const rad = degreesToRadians(heading);
  return {
    vx: mps * Math.sin(rad), // East component
    vy: mps * Math.cos(rad), // North component
  };
}

/**
 * Inverse of `speedHeadingToVelocity`.
 *
 * Note the unit change: velocity components are m/s, but the returned speed is
 * in knots, because that is the unit aircraft state stores. The conversion is
 * explicit here rather than implicit so callers cannot miss it.
 */
export function velocityToSpeedHeading(v: WorldVelocity): {
  speed: SpeedKnots;
  heading: HeadingDegrees;
} {
  const speedMPS = velocityMagnitude(v);

  // A stationary vector has no direction. Returning north keeps the result
  // finite instead of poisoning downstream state with NaN.
  if (speedMPS === 0) {
    return { speed: knots(0), heading: normalizeHeading(0) };
  }

  const theta = Math.atan2(v.vx, v.vy);
  const headingDeg = (((theta * 180) / Math.PI + 360) % 360) as HeadingDegrees;

  return { speed: mpsToKnots(speedMPS), heading: normalizeHeading(headingDeg) };
}

/** Advance a position by a velocity over `dt` seconds. */
export function integratePosition(
  current: WorldPosition,
  velocity: WorldVelocity,
  dt: number,
): WorldPosition {
  return {
    x: current.x + velocity.vx * dt,
    y: current.y + velocity.vy * dt,
  };
}

/** Perpendicular distance from a point to the infinite line through `a`–`b`. */
export function crossTrackDistance(
  point: WorldPosition,
  a: WorldPosition,
  b: WorldPosition,
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return distance(point, a);
  // Signed area of the parallelogram, normalized by segment length.
  return Math.abs(abx * (a.y - point.y) - (a.x - point.x) * aby) / Math.sqrt(lenSq);
}

/** Projection parameter `t` of `point` onto segment `a`–`b` (0 at a, 1 at b). */
export function projectOntoSegment(
  point: WorldPosition,
  a: WorldPosition,
  b: WorldPosition,
): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return 0;
  return ((point.x - a.x) * abx + (point.y - a.y) * aby) / lenSq;
}

/** Point at parameter `t` along segment `a`–`b`. */
export function pointAlongSegment(a: WorldPosition, b: WorldPosition, t: number): WorldPosition {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/** Rotate a point about the origin by `angleDegrees` (counter-clockwise in math terms). */
export function rotate(point: WorldPosition, angleDegrees: number): WorldPosition {
  const rad = (angleDegrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  };
}
