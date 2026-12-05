/**
 * Flight model: the continuous physics that moves an aircraft each tick.
 *
 * Everything here is a pure function of (state, dt) → state. There is no clock,
 * no randomness and no I/O, which is what makes the simulation replayable.
 *
 * Conventions worth stating explicitly because they are easy to get wrong:
 *  - Speeds in and out are knots; internal rate math uses m/s.
 *  - Headings are true bearings, 0° = north, increasing clockwise.
 *  - Vertical speed is FPM, positive climbing.
 *  - Altitude is always MSL in feet.
 */

import type { WorldPosition } from '../math/vector2d';
import { integratePosition } from '../math/vector2d';
import {
  approachHeading,
  calculateTurnDirection,
  degrees,
  degreesToRadians,
  normalizeHeading,
  radians,
  type HeadingDegrees,
} from '../units/angle';
import { altitudeMSL, mslToAgl, airportElevationFT, type AltitudeFeetMSL } from '../units/altitude';
import {
  knots,
  knotsToMPS,
  metersPerSecond,
  mpsToKnots,
  negateVerticalSpeed,
  verticalSpeedFPM,
} from '../units/speed';
import type { SpeedKnots, SpeedMPS, VerticalSpeedFPM } from '../units/speed';
import { clamp } from '../math/epsilon';
import { GRAVITY_MPS2, type AircraftPerformanceProfile } from '../domain/performance-profile';
import type { FlightPhase } from '../domain/aircraft-types';

/** Heading tolerance for "turn complete", in degrees. */
export const HEADING_TOLERANCE_DEG = 1.0;

/** Altitude band within which the vertical rate is reduced for smooth capture, feet. */
export const ALTITUDE_CAPTURE_BAND_FT = 100;

/** Reduced vertical rate used while capturing a target altitude, FPM. */
export const CAPTURE_RATE_FPM = 500;

/** Deceleration applied during the landing roll, m/s². */
export const LANDING_ROLL_DECEL_MPS2 = 4.0;

/** Speed at or below which an aircraft is considered stopped on the ground, knots. */
export const STOPPED_SPEED_KT = 5;

/** In-flight acceleration/deceleration limit, m/s². Gentler than on the ground. */
export const IN_FLIGHT_ACCEL_MPS2 = 1.5;

/** Absolute ceiling for the simulation, feet MSL. */
export const SERVICE_CEILING_FT = 45000;

/** Standard-rate turn target used by the bank-angle model, degrees/second. */
export const STANDARD_RATE_TURN_DEG = 3;

/** Meters per foot, used to convert horizontal distance into feet for glide math. */
const METERS_PER_FOOT = 0.3048;

/** Seconds per minute, used to convert FPM into feet per second. */
const SECONDS_PER_MINUTE = 60;

/**
 * Acceleration limit for a given phase.
 *
 * Takeoff uses the type-specific rate from the profile; the landing roll uses
 * spoilers and reverse thrust; everything else is limited by the gentler
 * in-flight figure.
 */
export function accelerationLimitForPhase(
  phase: FlightPhase,
  profile: AircraftPerformanceProfile,
): number {
  switch (phase) {
    case 'TAKEOFF_ROLL':
      return profile.takeoff.accelerationRate;
    case 'LANDING_ROLL':
      return LANDING_ROLL_DECEL_MPS2;
    default:
      return IN_FLIGHT_ACCEL_MPS2;
  }
}

/**
 * Move a speed toward `target`, rate-limited, then clamp to physical limits.
 * Returns the current speed unchanged when no target is set.
 */
export function updateSpeed(
  currentSpeed: SpeedKnots,
  targetSpeed: SpeedKnots | null,
  phase: FlightPhase,
  profile: AircraftPerformanceProfile,
  dt: number,
): SpeedKnots {
  if (targetSpeed === null) return currentSpeed;

  const currentMPS = knotsToMPS(currentSpeed);
  const targetMPS = knotsToMPS(targetSpeed);

  const maxChange = metersPerSecond(accelerationLimitForPhase(phase, profile) * dt);
  const diff = targetMPS - currentMPS;

  // Snap onto the target once it is within one step's reach, so the value never
  // oscillates around it.
  const newMPS = Math.abs(diff) <= maxChange ? targetMPS : currentMPS + Math.sign(diff) * maxChange;

  const vneLimit = knotsToMPS(profile.vneMax);
  // A branded numeric type is structurally a number, so clamp accepts it directly.
  const clamped: SpeedMPS = clamp(newMPS, 0, vneLimit) as SpeedMPS;

  return mpsToKnots(clamped);
}

/**
 * Advance altitude toward `targetAltitude` using a phase-appropriate rate.
 * Returns both the new altitude and the vertical speed that produced it, so
 * callers can report climb/descent rates to the pilot.
 */
export function updateVerticalSpeed(
  currentAltitude: AltitudeFeetMSL,
  targetAltitude: AltitudeFeetMSL | null,
  phase: FlightPhase,
  profile: AircraftPerformanceProfile,
  dt: number,
): { newAltitude: AltitudeFeetMSL; verticalSpeed: VerticalSpeedFPM } {
  if (targetAltitude === null) {
    // Level flight.
    return { newAltitude: currentAltitude, verticalSpeed: verticalSpeedFPM(0) };
  }

  const diff = targetAltitude - currentAltitude;

  let rate: VerticalSpeedFPM;
  if (Math.abs(diff) < ALTITUDE_CAPTURE_BAND_FT) {
    // Near the target: ease in to avoid overshoot and altitude hunting.
    rate = verticalSpeedFPM(Math.sign(diff) * CAPTURE_RATE_FPM);
  } else if (phase === 'INITIAL_CLIMB' || phase === 'GO_AROUND') {
    rate = profile.climb.initialRate;
  } else if (
    (phase === 'DESCENT' || phase === 'APPROACH' || phase === 'FINAL_APPROACH') &&
    // An approach whose assigned altitude is above the aircraft must climb, not keep descending.
    // Without this check a go-around issued on final would hold the descent rate and drive the
    // aircraft into the runway, which is the opposite of what the clearance means.
    diff < 0
  ) {
    // Descent rates are stored as positive magnitudes.
    rate = negateVerticalSpeed(profile.descent.approachRate);
  } else {
    rate = diff > 0 ? profile.climb.cruiseRate : negateVerticalSpeed(profile.descent.initialRate);
  }

  const feetPerSecond = rate / SECONDS_PER_MINUTE;
  const newAltitude = altitudeMSL(currentAltitude + feetPerSecond * dt);

  return { newAltitude, verticalSpeed: rate };
}

/**
 * Keep an aircraft within physically meaningful altitudes for its phase.
 * On the ground it cannot go below field level; in flight the service ceiling
 * applies.
 */
export function clampAltitude(altitude: AltitudeFeetMSL, phase: FlightPhase): AltitudeFeetMSL {
  if (phase === 'TAKEOFF_ROLL' || phase === 'LANDING_ROLL') {
    return altitudeMSL(Math.max(0, altitude));
  }
  if (phase === 'FINAL_APPROACH') {
    // Glide path tracking owns the altitude on final; do not interfere.
    return altitude;
  }
  return altitudeMSL(clamp(altitude, 0, SERVICE_CEILING_FT));
}

/**
 * Turn toward `targetHeading` at a rate implied by coordinated-flight physics.
 *
 * The bank angle is derived from the desired turn rate and current speed via
 * tan(φ) = V·ω/g, then capped at the type's maximum bank. At high speed that cap
 * binds, so fast aircraft cannot turn as tightly — which is the behaviour that
 * makes vectoring decisions matter.
 */
export function updateHeadingDuringTurn(
  currentHeading: HeadingDegrees,
  targetHeading: HeadingDegrees | null,
  speed: SpeedKnots,
  profile: AircraftPerformanceProfile,
  dt: number,
): HeadingDegrees {
  if (targetHeading === null) return normalizeHeading(currentHeading);

  const direction = calculateTurnDirection(
    normalizeHeading(currentHeading),
    normalizeHeading(targetHeading),
  );

  const speedMPS = knotsToMPS(speed);
  // A stationary aircraft has no meaningful turn rate; hold heading.
  if (speedMPS <= 0) return normalizeHeading(currentHeading);

  // Aim for a standard-rate turn, then back out the bank angle needed.
  const desiredTurnRateRadPerSec = degreesToRadians(degrees(STANDARD_RATE_TURN_DEG));
  const tanBank = (speedMPS * desiredTurnRateRadPerSec) / GRAVITY_MPS2;

  const maxBankRad = degreesToRadians(degrees(profile.turn.maxBankAngle));
  const bankRad = Math.min(Math.atan(tanBank), maxBankRad);

  // Achieved rate given the (possibly capped) bank angle.
  const achievedRateRadPerSec = (GRAVITY_MPS2 * Math.tan(bankRad)) / speedMPS;
  const achievedRateDegPerSec = (achievedRateRadPerSec * 180) / Math.PI;

  const change = achievedRateDegPerSec * dt;
  const signedChange = direction === 'RIGHT' ? change : -change;

  return normalizeHeading(currentHeading + signedChange);
}

/** Turn rate actually achievable at a given speed and maximum bank, degrees/second. */
export function achievableTurnRate(speed: SpeedKnots, profile: AircraftPerformanceProfile): number {
  const speedMPS = knotsToMPS(speed);
  if (speedMPS <= 0) return 0;

  const maxBankRad = degreesToRadians(degrees(profile.turn.maxBankAngle));
  const desiredRateRadPerSec = degreesToRadians(degrees(STANDARD_RATE_TURN_DEG));
  const tanBankNeeded = (speedMPS * desiredRateRadPerSec) / GRAVITY_MPS2;

  // Below the standard-rate speed the bank limit does not bind; above it, it does.
  const effectiveTanBank = Math.min(tanBankNeeded, Math.tan(maxBankRad));
  const rateRadPerSec = (GRAVITY_MPS2 * effectiveTanBank) / speedMPS;

  return (rateRadPerSec * 180) / Math.PI;
}

/** Turn radius in meters for a given speed and bank angle. R = V²/(g·tan φ). */
export function turnRadius(speed: SpeedKnots, bankAngleDegrees: number): number {
  const speedMPS = knotsToMPS(speed);
  const tanBank = Math.tan(degreesToRadians(degrees(bankAngleDegrees)));
  if (tanBank <= 0) return Number.POSITIVE_INFINITY;
  return (speedMPS * speedMPS) / (GRAVITY_MPS2 * tanBank);
}

/** Signed shortest difference from `a` to `b`, in (-180, 180]. */
export function shortestDiff(a: HeadingDegrees, b: HeadingDegrees): number {
  let diff = (b - a) % 360;
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return diff;
}

/** True when the aircraft is within `tolerance` degrees of its target heading. */
export function hasReachedTargetHeading(
  currentHeading: HeadingDegrees,
  targetHeading: HeadingDegrees,
  tolerance: number = HEADING_TOLERANCE_DEG,
): boolean {
  return Math.abs(shortestDiff(currentHeading, targetHeading)) <= tolerance;
}

/**
 * Advance horizontal position along the current heading.
 * This is the only place position changes, so there is no way to teleport.
 */
export function updateHorizontalPosition(
  currentPosition: WorldPosition,
  speed: SpeedKnots,
  heading: HeadingDegrees,
  dt: number,
): WorldPosition {
  const rad = degreesToRadians(heading);
  const mps = knotsToMPS(speed);

  return integratePosition(
    currentPosition,
    {
      vx: mps * Math.sin(rad), // East component
      vy: mps * Math.cos(rad), // North component
    },
    dt,
  );
}

/**
 * Turn toward a taxiway bearing on the ground.
 * Ground turns are limited by nose-gear geometry rather than bank angle, so this
 * uses a fixed rate cap from the profile instead of the flight model.
 */
export function updateGroundTurn(
  currentHeading: HeadingDegrees,
  targetBearing: HeadingDegrees,
  profile: AircraftPerformanceProfile,
  dt: number,
): HeadingDegrees {
  const maxChange = profile.ground.maxTurnRateOnGround * dt;
  return approachHeading(
    normalizeHeading(currentHeading),
    normalizeHeading(targetBearing),
    maxChange,
  );
}

/**
 * Altitude on the glide path at a given distance from the threshold.
 * Horizontal distance is in meters; it is converted to feet before applying the
 * slope so the result composes correctly with an MSL elevation.
 */
export function glidePathAltitude(
  distanceToThresholdMeters: number,
  thresholdElevation: AltitudeFeetMSL,
  glidePathAngleDegrees: number,
): AltitudeFeetMSL {
  const distanceFeet = distanceToThresholdMeters / METERS_PER_FOOT;
  const descentFeet = distanceFeet * Math.tan(degreesToRadians(degrees(glidePathAngleDegrees)));
  return altitudeMSL(thresholdElevation + descentFeet);
}

/**
 * Touchdown test: close to the ground, over the runway surface, and not climbing.
 * The vertical-speed check matters — an aircraft bouncing back up must not be
 * counted as landed.
 */
export function checkTouchdown(
  altitude: AltitudeFeetMSL,
  verticalSpeed: VerticalSpeedFPM,
  isOverRunwaySurface: boolean,
  runwayElevation: number,
  touchdownThresholdAGLFt = 50,
): boolean {
  const agl = mslToAgl(altitude, airportElevationFT(runwayElevation));
  if (agl > touchdownThresholdAGLFt) return false;
  if (!isOverRunwaySurface) return false;
  // Reject anything with a meaningful climb rate.
  if (verticalSpeed > verticalSpeedFPM(100)) return false;
  return true;
}

/** True when the aircraft has effectively stopped on the ground. */
export function isStopped(speed: SpeedKnots): boolean {
  return speed <= knots(STOPPED_SPEED_KT);
}

/**
 * Vertical rate in FPM that holds a given glide path angle at the current speed.
 * Negative, because an approach descends.
 */
export function glidePathVerticalRate(
  speed: SpeedKnots,
  glidePathAngleDegrees: number,
): VerticalSpeedFPM {
  const groundSpeedMPS = knotsToMPS(speed);
  const verticalMPS = groundSpeedMPS * Math.tan(degreesToRadians(degrees(glidePathAngleDegrees)));
  return verticalSpeedFPM(-(verticalMPS / METERS_PER_FOOT) * SECONDS_PER_MINUTE);
}

/** Convert an angle in degrees to radians, exposed for tests that check the model. */
export { radians };
