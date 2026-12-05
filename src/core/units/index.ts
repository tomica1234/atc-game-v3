/**
 * Physical unit system.
 *
 * Import from here rather than the individual files so that every consumer
 * sees the same constructors and conversions.
 */

export {
  METERS_PER_NAUTICAL_MILE,
  METERS_PER_FOOT,
  type DistanceMeters,
  type DistanceNauticalMiles,
  type DistanceFeet,
  meters,
  nauticalMiles,
  feet,
  metersToNM,
  nmToMeters,
  feetToMeters,
  metersToFeet,
  nmToFeet,
  feetToNM,
  SEPARATION_LATERAL_3NM,
  SEPARATION_LATERAL_1_5NM,
  TOUCHDOWN_AGL_THRESHOLD_FT,
} from './distance';

export {
  MPS_PER_KNOT,
  type SpeedKnots,
  type SpeedMPS,
  type VerticalSpeedFPM,
  knots,
  metersPerSecond,
  verticalSpeedFPM,
  knotsToMPS,
  mpsToKnots,
  knotsToFPM,
  fpmToKnots,
  fpmToMPS,
  mpsToFPM,
  distanceTraveled,
  REFERENCE_SPEEDS,
} from './speed';

export {
  type HeadingDegrees,
  type AngleRadians,
  DEGREES_PER_CIRCLE,
  degrees,
  radians,
  degreesToRadians,
  radiansToDegrees,
  normalizeHeading,
  shortestAngleDifference,
  calculateTurnDirection,
  approachHeading,
  trueToMagnetic,
  magneticToTrue,
  runwayNumberFromMagneticHeading,
  reciprocalHeading,
} from './angle';

export {
  type AltitudeFeetMSL,
  type AltitudeFeetAGL,
  type VerticalDistanceFeet,
  type AirportElevationFT,
  altitudeMSL,
  altitudeAGL,
  verticalFeet,
  airportElevationFT,
  mslToAgl,
  aglToMsl,
  altitudeDifference,
  absoluteVerticalSeparation,
  formatAltitude,
  TRANSITION_ALTITUDE_FT,
} from './altitude';

export {
  type Seconds,
  seconds,
  msToSeconds,
  secondsToMs,
  minutesToSeconds,
  secondsToMinutes,
  hoursToSeconds,
  formatClockTime,
} from './time';
