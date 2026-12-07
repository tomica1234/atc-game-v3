/**
 * Runway entry path generation and alignment checks.
 *
 * Generates a continuous path from a holding position to the runway centerline,
 * suitable for following with the existing ground motion model (taxi-executor).
 * The path consists of straight segments and arc turns — no teleportation.
 */

import type { WorldPosition } from '../math/vector2d';
import type { RunwayData } from '../airport/airport-data';
import { distance } from '../math/vector2d';
import { normalizeHeading } from '../units/angle';

/** A waypoint along the runway entry path. */
export interface EntryWaypoint {
  readonly position: WorldPosition;
  /** Whether this is a turn point (slow down before turning). */
  readonly isTurnPoint: boolean;
  /** Target speed at this waypoint in knots, or null to maintain current. */
  readonly targetSpeedKt: number | null;
}

/** Result of generating an entry path. */
export interface EntryPath {
  readonly waypoints: readonly EntryWaypoint[];
  /** Total path length in meters. */
  readonly totalLengthM: number;
}

/**
 * Generate a continuous runway entry path from a holding position to the centerline.
 *
 * The path goes:
 * 1. Straight ahead from holding position toward the runway (short segment)
 * 2. Turn onto the runway heading (arc or sharp turn at low speed)
 * 3. Straight along the centerline to the alignment completion point
 *
 * @param holdingPosition - Current position at the hold-short point
 * @param runway - The target runway
 * @param options - Configuration for the entry path
 * @returns EntryPath with waypoints, or null if geometry is degenerate
 */
export function generateRunwayEntryPath(
  holdingPosition: WorldPosition,
  runway: RunwayData,
  options?: {
    /** Distance past the hold point before turning, meters. Default 30m. */
    turnLeadMeters?: number;
    /** Speed for the turn segment, knots. Default 10kt. */
    turnSpeedKt?: number;
    /** Speed after alignment, knots. Default 15kt. */
    alignSpeedKt?: number;
    /** Distance along centerline to consider "aligned", meters from threshold. Default 50m. */
    alignCompletionMeters?: number;
  },
): EntryPath | null {
  const turnLead = options?.turnLeadMeters ?? 30;
  const turnSpeed = options?.turnSpeedKt ?? 10;
  const alignSpeed = options?.alignSpeedKt ?? 15;
  const alignCompletion = options?.alignCompletionMeters ?? 50;

  // Runway direction unit vector (threshold → departure end)
  const dx = runway.departureEndPosition.x - runway.thresholdPosition.x;
  const dy = runway.departureEndPosition.y - runway.thresholdPosition.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return null;

  const ux = dx / len;
  const uy = dy / len;

  // Project holding position onto the runway axis to find where we are along it
  const relX = holdingPosition.x - runway.thresholdPosition.x;
  const relY = holdingPosition.y - runway.thresholdPosition.y;
  const alongRunway = relX * ux + relY * uy;
  // The entry point on the centerline: project forward from current position
  // by turnLead meters along the runway direction, then onto the centerline.
  const entryAlongRunway = alongRunway + turnLead;
  const entryPoint: WorldPosition = {
    x: runway.thresholdPosition.x + ux * entryAlongRunway,
    y: runway.thresholdPosition.y + uy * entryAlongRunway,
  };

  // Alignment completion point: further along the centerline
  const alignPoint: WorldPosition = {
    x: runway.thresholdPosition.x + ux * (entryAlongRunway + alignCompletion),
    y: runway.thresholdPosition.y + uy * (entryAlongRunway + alignCompletion),
  };

  // Build waypoints: hold position → entry point (turn start) → align point
  const waypoints: EntryWaypoint[] = [
    {
      position: holdingPosition,
      isTurnPoint: false,
      targetSpeedKt: null, // maintain current speed approaching
    },
    {
      position: entryPoint,
      isTurnPoint: true,
      targetSpeedKt: turnSpeed, // slow down for the turn
    },
    {
      position: alignPoint,
      isTurnPoint: false,
      targetSpeedKt: alignSpeed, // accelerate after alignment
    },
  ];

  // Calculate total length
  let totalLength = 0;
  for (let i = 1; i < waypoints.length; i++) {
    totalLength += distance(waypoints[i - 1]!.position, waypoints[i]!.position);
  }

  return { waypoints, totalLengthM: totalLength };
}

/**
 * Check whether an aircraft is aligned with the runway centerline.
 *
 * Alignment means:
 * - Cross-track distance to centerline is within tolerance
 * - Heading matches runway direction within tolerance
 *
 * @param position - Aircraft position
 * @param heading - Aircraft heading in degrees
 * @param runway - Target runway
 * @param options - Tolerances
 * @returns true if aligned
 */
export function isAlignedWithRunway(
  position: WorldPosition,
  heading: number,
  runway: RunwayData,
  options?: {
    /** Max cross-track distance in meters. Default 5m. */
    maxCrossTrackM?: number;
    /** Max heading difference in degrees. Default 3°. */
    maxHeadingDiffDeg?: number;
  },
): boolean {
  const maxCrossTrack = options?.maxCrossTrackM ?? 5;
  const maxHeadingDiff = options?.maxHeadingDiffDeg ?? 3;

  // Compute cross-track distance
  const dx = runway.departureEndPosition.x - runway.thresholdPosition.x;
  const dy = runway.departureEndPosition.y - runway.thresholdPosition.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return false;

  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const relX = position.x - runway.thresholdPosition.x;
  const relY = position.y - runway.thresholdPosition.y;
  const crossTrack = Math.abs(relX * px + relY * py);

  if (crossTrack > maxCrossTrack) return false;

  // Check heading alignment
  const runwayHeading = normalizeHeading(
    (Math.atan2(dx, dy) * 180) / Math.PI,
  );
  let hdgDiff = Math.abs(heading - runwayHeading);
  if (hdgDiff > 180) hdgDiff = 360 - hdgDiff;

  return hdgDiff <= maxHeadingDiff;
}

/**
 * Check whether an aircraft has entered the runway surface.
 *
 * @param position - Aircraft position
 * @param runway - Target runway
 * @returns true if over the runway surface
 */
export function isOnRunwaySurface(position: WorldPosition, runway: RunwayData): boolean {
  const dx = runway.departureEndPosition.x - runway.thresholdPosition.x;
  const dy = runway.departureEndPosition.y - runway.thresholdPosition.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return false;

  const ux = dx / len;
  const uy = dy / len;

  const relX = position.x - runway.thresholdPosition.x;
  const relY = position.y - runway.thresholdPosition.y;
  const alongRunway = relX * ux + relY * uy;

  // Must be between threshold and departure end (with small margin)
  if (alongRunway < -10 || alongRunway > len + 10) return false;

  // Check cross-track is within runway width / 2 + margin
  const px = -uy;
  const py = ux;
  const crossTrack = Math.abs(relX * px + relY * py);
  const halfWidth = runway.widthMeters / 2;

  return crossTrack <= halfWidth + 5; // 5m margin
}
