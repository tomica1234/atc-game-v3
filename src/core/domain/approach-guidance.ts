/**
 * Approach guidance: intercept logic for acquiring the final approach path.
 *
 * This module handles the lateral and vertical guidance needed for an aircraft to
 * transition from en-route or procedure-turn flight onto the runway's extended
 * centreline and then down the glide path. It is separated from the aircraft manager
 * to keep the turn/intercept math testable in isolation.
 *
 * Design principles:
 * - No teleportation: all corrections are expressed as target headings/speeds/altitudes.
 * - Turn-radius aware: the intercept heading accounts for the aircraft's speed and bank limit.
 * - Stable tracking: once established on final, corrections are gentle proportional terms.
 * - Re-intercept: if the aircraft overshoots or diverges, it gets a clean recovery path.
 */

import type { AircraftState } from './aircraft-types';
import type { RunwayData } from '../airport/airport-data';
import { normalizeHeading, degreesToRadians, type HeadingDegrees } from '../units/angle';
import { shortestDiff } from '../physics/flight-model';
import { knots } from '../units/speed';
import { aglToMsl, altitudeAGL, type AirportElevationFT } from '../units/altitude';
import { glidePathAltitude, turnRadius } from '../physics/flight-model';
import type { AircraftPerformanceProfile } from './performance-profile';

/** Maximum lateral correction in degrees (prevents snap turns). */
const MAX_INTERCEPT_CORRECTION_DEG = 30;

/** Distance at which the intercept heading calculation becomes unreliable (< this, use proportional). */
const INTERCEPT_CALC_MIN_DISTANCE_M = 1500;

/** Cross-track tolerance for "established on final" in metres. */
export const ESTABLISHED_ON_FINAL_CROSS_TRACK_M = 40;

/** Heading alignment tolerance for "established on final" in degrees. */
export const ESTABLISHED_ON_FINAL_HEADING_TOL_DEG = 10;

/** Altitude tolerance for glide path capture in feet. */
export const GLIDE_PATH_CAPTURE_TOLERANCE_FT = 150;

/** Result of computing the approach guidance for one tick. */
export interface ApproachGuidanceResult {
  readonly targetHeading: number | null;
  readonly targetSpeed: number | null;
  readonly targetAltitude: number | null;
  readonly stabilisedOnFinal: boolean;
  readonly phase: 'INTERCEPT' | 'TRACKING' | 'FINAL';
}

/**
 * Compute the approach guidance for an aircraft relative to its assigned runway.
 *
 * Returns target heading, speed, and altitude that the physics model should pursue.
 * Never changes position directly — only sets targets.
 */
export function computeApproachGuidance(
  state: AircraftState,
  runway: RunwayData,
  profile: AircraftPerformanceProfile,
  airportElevationFT: number,
): ApproachGuidanceResult {
  const finalTrack = normalizeHeading(runway.physicalHeadingTrue);
  const threshold = runway.thresholdPosition;

  // Compute position relative to the runway axis.
  const axisRad = degreesToRadians(finalTrack);
  const dx = state.position.x - threshold.x;
  const dy = state.position.y - threshold.y;

  // Along-axis distance (positive = past threshold, negative = short of it).
  const alongAxis = dx * Math.sin(axisRad) + dy * Math.cos(axisRad);

  // Cross-track distance (positive = right of centreline).
  const crossTrack = dx * Math.cos(axisRad) - dy * Math.sin(axisRad);

  // Distance to threshold (always positive for guidance purposes).
  const distToThreshold = Math.max(0, -alongAxis);

  // --- Determine approach phase ---
  const isEstablished =
    Math.abs(crossTrack) < ESTABLISHED_ON_FINAL_CROSS_TRACK_M &&
    Math.abs(shortestDiff(state.heading, finalTrack)) < ESTABLISHED_ON_FINAL_HEADING_TOL_DEG &&
    distToThreshold < 10_000;

  if (isEstablished) {
    return computeFinalTracking(
      state,
      runway,
      finalTrack,
      alongAxis,
      crossTrack,
      airportElevationFT,
    );
  }

  // --- Intercept phase: turn toward the extended centreline ---
  return computeIntercept(
    state,
    runway,
    profile,
    finalTrack,
    alongAxis,
    crossTrack,
    distToThreshold,
    airportElevationFT,
  );
}

/**
 * Compute guidance while intercepting the final approach path.
 *
 * Uses a predictive intercept heading that accounts for turn radius at current speed.
 * Falls back to proportional control when too close for reliable prediction.
 */
function computeIntercept(
  state: AircraftState,
  runway: RunwayData,
  profile: AircraftPerformanceProfile,
  finalTrack: number,
  alongAxis: number,
  crossTrack: number,
  distToThreshold: number,
  airportElevationFT: number,
): ApproachGuidanceResult {
  // Slow to approach speed during intercept.
  const approachSpeed = knots(180);
  const targetSpeed = state.speed > approachSpeed ? approachSpeed : null;

  // Glide path altitude at current distance.
  const thresholdElevation = aglToMsl(altitudeAGL(0), airportElevationFT as AirportElevationFT);
  const glideAlt = glidePathAltitude(distToThreshold, thresholdElevation, runway.glidePathAngle);

  // Compute intercept heading.
  let targetHeading: ReturnType<typeof normalizeHeading>;

  if (distToThreshold > INTERCEPT_CALC_MIN_DISTANCE_M && Math.abs(crossTrack) > 200) {
    // Predictive intercept: aim for a point on the centreline ahead of the aircraft,
    // accounting for the turn radius at current speed.
    const radius = turnRadius(state.speed, profile.turn.maxBankAngle);

    // The look-ahead distance is proportional to the turn radius and the cross-track error.
    // A larger offset requires a longer lead to avoid overshooting.
    const lookAhead = Math.min(radius * 2, distToThreshold * 0.5);

    // Target point on the centreline at `lookAhead` metres before the threshold.
    const targetAlongAxis = -Math.max(lookAhead, 1000);
    const targetX =
      runway.thresholdPosition.x +
      Math.sin(degreesToRadians(finalTrack as HeadingDegrees)) * targetAlongAxis;
    const targetY =
      runway.thresholdPosition.y +
      Math.cos(degreesToRadians(finalTrack as HeadingDegrees)) * targetAlongAxis;

    // Bearing from current position to target point.
    const bearingToTarget = normalizeHeading(
      (Math.atan2(targetX - state.position.x, targetY - state.position.y) * 180) / Math.PI,
    );

    // Clamp the correction to prevent excessive banking.
    const correction = shortestDiff(state.heading, bearingToTarget);
    const clampedCorrection = Math.max(
      -MAX_INTERCEPT_CORRECTION_DEG,
      Math.min(MAX_INTERCEPT_CORRECTION_DEG, correction),
    );
    targetHeading = normalizeHeading(state.heading + clampedCorrection);
  } else {
    // Close range or small offset: use proportional control.
    const proportionalCorrection = Math.max(
      -MAX_INTERCEPT_CORRECTION_DEG,
      Math.min(
        MAX_INTERCEPT_CORRECTION_DEG,
        (-crossTrack / Math.max(1000, Math.abs(alongAxis))) * (180 / Math.PI),
      ),
    );
    targetHeading = normalizeHeading(finalTrack + proportionalCorrection);
  }

  return {
    targetHeading: targetHeading,
    targetSpeed,
    targetAltitude: glideAlt,
    stabilisedOnFinal: false,
    phase: 'INTERCEPT',
  };
}

/**
 * Compute guidance while tracking the final approach path (established on final).
 *
 * Gentle proportional corrections only. The aircraft should already be aligned and
 * descending on the glide path.
 */
function computeFinalTracking(
  state: AircraftState,
  runway: RunwayData,
  finalTrack: number,
  alongAxis: number,
  crossTrack: number,
  airportElevationFT: number,
): ApproachGuidanceResult {
  const distToThreshold = Math.max(0, -alongAxis);

  // Slow to final approach speed.
  const finalSpeed = knots(140);
  const targetSpeed = state.speed > finalSpeed ? finalSpeed : null;

  // Glide path altitude.
  const thresholdElevation = aglToMsl(altitudeAGL(0), airportElevationFT as AirportElevationFT);
  const glideAlt = glidePathAltitude(distToThreshold, thresholdElevation, runway.glidePathAngle);

  // Gentle lateral correction to keep the aircraft centred on the runway.
  // Even when established, small cross-track errors accumulate. A proportional term
  // keeps the aircraft within the paved surface width (half-width ~23m).
  const lateralCorrection = Math.max(
    -5,
    Math.min(5, (-crossTrack / Math.max(500, Math.abs(alongAxis))) * (180 / Math.PI)),
  );
  const correctedHeading = normalizeHeading(finalTrack + lateralCorrection);

  // Only count as stabilised on final if ALSO on the glide path.
  const onGlidePath = Math.abs(state.altitude - glideAlt) < GLIDE_PATH_CAPTURE_TOLERANCE_FT;

  return {
    targetHeading: correctedHeading,
    targetSpeed,
    targetAltitude: glideAlt,
    stabilisedOnFinal: onGlidePath,
    phase: 'FINAL',
  };
}
