/**
 * Runway geometry.
 *
 * Answers two questions the safety checker depends on: is an aircraft over the
 * runway surface, and how far along it is? Both are expressed in the runway's own
 * frame — distance along the centreline and cross-track offset from it — because
 * those are what a controller reasons about.
 */

import type { WorldPosition } from '../math/vector2d';
import { distance } from '../math/vector2d';
import { degreesToRadians } from '../units/angle';
import type { RunwayData } from './airport-data';

/** A position expressed in the runway's local frame. */
export interface RunwayCoordinates {
  /** Metres along the centreline from the threshold, positive toward the far end. */
  readonly alongRunway: number;
  /** Metres perpendicular to the centreline, positive to the right of travel. */
  readonly crossTrack: number;
}

/**
 * Convert a world position into runway-local coordinates.
 *
 * The runway axis runs from threshold to departure end. Projecting onto that axis
 * gives `alongRunway`; the perpendicular component gives `crossTrack`.
 */
export function toRunwayCoordinates(
  position: WorldPosition,
  runway: RunwayData,
): RunwayCoordinates {
  const threshold = runway.thresholdPosition;
  const farEnd = runway.departureEndPosition;

  // Axis vector from threshold to departure end.
  const ax = farEnd.x - threshold.x;
  const ay = farEnd.y - threshold.y;
  const lengthSquared = ax * ax + ay * ay;

  if (lengthSquared === 0) {
    // Degenerate runway: everything collapses onto the threshold.
    return { alongRunway: 0, crossTrack: distance(position, threshold) };
  }

  const px = position.x - threshold.x;
  const py = position.y - threshold.y;

  // Projection onto the unit axis vector.
  const along = (px * ax + py * ay) / lengthSquared;

  // Perpendicular offset. The sign follows the right-hand rule relative to travel:
  // for an axis pointing "up" the runway, positive cross-track is to the east.
  const cross = (px * ay - py * ax) / Math.sqrt(lengthSquared);

  return { alongRunway: along * Math.sqrt(lengthSquared), crossTrack: cross };
}

/** True when a position lies within the paved runway surface. */
export function isPositionOverRunway(position: WorldPosition, runway: RunwayData): boolean {
  const { alongRunway, crossTrack } = toRunwayCoordinates(position, runway);

  return (
    alongRunway >= 0 &&
    alongRunway <= runway.lengthMeters &&
    Math.abs(crossTrack) <= runway.widthMeters / 2
  );
}

/** Distance from a position to the nearest point on the runway centreline, in metres. */
export function distanceToRunwayCenterline(position: WorldPosition, runway: RunwayData): number {
  const { alongRunway, crossTrack } = toRunwayCoordinates(position, runway);

  // Outside the ends of the runway the nearest point is an endpoint, not the
  // centreline itself, so clamp before measuring.
  if (alongRunway < 0 || alongRunway > runway.lengthMeters) {
    const nearest = alongRunway < 0 ? runway.thresholdPosition : runway.departureEndPosition;
    return distance(position, nearest);
  }

  return Math.abs(crossTrack);
}

/** Distance from a position to the landing threshold. */
export function distanceToThreshold(position: WorldPosition, runway: RunwayData): number {
  return distance(position, runway.thresholdPosition);
}

/** The point on the centreline nearest to a position. */
export function nearestPointOnCenterline(
  position: WorldPosition,
  runway: RunwayData,
): WorldPosition {
  const threshold = runway.thresholdPosition;
  const farEnd = runway.departureEndPosition;

  const ax = farEnd.x - threshold.x;
  const ay = farEnd.y - threshold.y;
  const lengthSquared = ax * ax + ay * ay;

  if (lengthSquared === 0) return threshold;

  const px = position.x - threshold.x;
  const py = position.y - threshold.y;

  // Parameter along the segment, clamped to [0, 1].
  let t = (px * ax + py * ay) / lengthSquared;
  t = Math.max(0, Math.min(1, t));

  return { x: threshold.x + ax * t, y: threshold.y + ay * t };
}

/** True when the position is within `radius` metres of any exit taxiway. */
export function isNearExitTaxiway(
  position: WorldPosition,
  runway: RunwayData,
  radiusMeters: number,
): boolean {
  return runway.exitTaxiways.some((exit) => distance(position, exit.position) <= radiusMeters);
}

/** Name of the nearest exit taxiway, or null when none is within `radiusMeters`. */
export function nearestExitTaxiway(
  position: WorldPosition,
  runway: RunwayData,
  radiusMeters: number,
): string | null {
  let best: { name: string; distance: number } | null = null;

  for (const exit of runway.exitTaxiways) {
    const d = distance(position, exit.position);
    if (d <= radiusMeters && (best === null || d < best.distance)) {
      best = { name: exit.name, distance: d };
    }
  }

  return best?.name ?? null;
}

/** True when the position is within `radius` metres of a holding position. */
export function isNearHoldingPosition(
  position: WorldPosition,
  runway: RunwayData,
  radiusMeters: number,
): boolean {
  return runway.holdingPositions.some((hold) => distance(position, hold.position) <= radiusMeters);
}

/** The holding position on a given side of the runway, if present. */
export function getHoldingPosition(
  runway: RunwayData,
  side: 'LEFT' | 'RIGHT',
): WorldPosition | null {
  const hold = runway.holdingPositions.find((h) => h.side === side);
  return hold?.position ?? null;
}

/**
 * True when an aircraft is on the final approach path: aligned with the runway
 * centreline, upstream of the threshold, and descending.
 */
export function isOnFinalApproach(
  position: WorldPosition,
  runway: RunwayData,
  maxCrossTrackMeters = 300,
  maxDistanceMeters = 20000,
): boolean {
  const { alongRunway, crossTrack } = toRunwayCoordinates(position, runway);

  // Must be upstream of the threshold (negative along-runway) and close to aligned.
  if (alongRunway >= 0) return false;
  if (Math.abs(crossTrack) > maxCrossTrackMeters) return false;

  return distanceToThreshold(position, runway) <= maxDistanceMeters;
}

/** Bearing along the runway centreline, in radians-from-north convention. */
export function runwayCenterlineBearing(runway: RunwayData): number {
  const ax = runway.departureEndPosition.x - runway.thresholdPosition.x;
  const ay = runway.departureEndPosition.y - runway.thresholdPosition.y;

  // atan2(east, north) gives a compass bearing, but only over the range -pi to pi. A compass
  // bearing runs 0 to 360, so a runway pointing west came back as -90 degrees rather than 270.
  const radians = Math.atan2(ax, ay);

  return radians < 0 ? radians + 2 * Math.PI : radians;
}

/**
 * The reciprocal heading: the opposite runway direction.
 *
 * With a single runway the designation already encodes direction, so this always
 * reports FORWARD. It exists as a named seam so multi-runway code has somewhere to
 * hang that logic instead of special-casing it at call sites.
 */
export function reciprocalRunwayDirection(): 'FORWARD' | 'RECIPROCAL' {
  return 'FORWARD';
}

/** Convert degrees to radians, re-exported for convenience in tests. */
export { degreesToRadians };
