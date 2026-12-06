/**
 * Aircraft performance profiles.
 *
 * Values are taken from docs/FLIGHT_MODEL.md §2.2, which in turn draws on the
 * published performance figures collected in docs/RESEARCH.md. They are written
 * as plain data so a scenario or mod can supply its own profile without touching
 * physics code.
 */

import type { DistanceFeet, DistanceNauticalMiles } from '../units/distance';
import type { SpeedKnots, VerticalSpeedFPM } from '../units/speed';
import { feet, nauticalMiles, knots, verticalSpeedFPM } from '../units';
import type { AircraftType, WakeCategory } from './aircraft-types';

/** Acceleration expressed in m/s². */
export type AccelerationMPS2 = number;

/** Turn rate expressed in degrees per second. */
export type TurnRateDegPerSec = number;

/** Bank angle in degrees. */
export type BankAngleDegrees = number;

/** Gravitational acceleration, m/s². Used by the turn model. */
export const GRAVITY_MPS2 = 9.81;

export interface TakeoffPerformance {
  /** Rotation speed. */
  readonly vrSpeed: SpeedKnots;
  /** Takeoff safety speed. */
  readonly v2Speed: SpeedKnots;
  /** Reference takeoff roll duration, seconds. */
  readonly typicalTakeoffRollTime: number;
  /** Average acceleration during the roll, m/s². */
  readonly accelerationRate: AccelerationMPS2;
}

export interface ApproachPerformance {
  /** Reference landing speed. */
  readonly vrefSpeed: SpeedKnots;
  /** Typical speed on approach. */
  readonly typicalApproachSpeed: SpeedKnots;
  /** Glide path angle in degrees (standard is 3°). */
  readonly glidePathAngle: number;
}

export interface ClimbPerformance {
  /** Rate at sea level in takeoff configuration, FPM. */
  readonly initialRate: VerticalSpeedFPM;
  /** Rate at cruise altitude, FPM. */
  readonly cruiseRate: VerticalSpeedFPM;
  /** Typical climb speed, knots. */
  readonly normalClimbSpeed: SpeedKnots;
}

export interface DescentPerformance {
  /** Initial descent rate from cruise, FPM (positive magnitude). */
  readonly initialRate: VerticalSpeedFPM;
  /** Descent rate on approach, FPM (positive magnitude). */
  readonly approachRate: VerticalSpeedFPM;
  /** Typical descent speed, knots. */
  readonly normalDescentSpeed: SpeedKnots;
}

export interface TurnPerformance {
  /** Maximum bank angle, degrees. */
  readonly maxBankAngle: BankAngleDegrees;
  /** Speed at which a 3°/s standard-rate turn is flown, knots. */
  readonly standardRateTurnSpeed: SpeedKnots;
  /** Turn radius at cruise, NM. */
  readonly minTurnRadiusAtCruise: DistanceNauticalMiles;
}

export interface GroundPerformance {
  /** Normal taxi speed limit, knots. */
  readonly maxTaxiSpeed: SpeedKnots;
  /** Pushback tug speed, knots. */
  readonly pushbackSpeed: SpeedKnots;
  /** Maximum turn rate while taxiing, degrees/second. */
  readonly maxTurnRateOnGround: TurnRateDegPerSec;
  /** Acceleration/deceleration rate on the ground, m/s^2. Used for ramping speed changes. */
  readonly groundAccelerationRate: number;
}

export interface FuelBurnRates {
  /** Gallons/hour at idle. */
  readonly idlePerHour: number;
  readonly climbPerHour: number;
  readonly cruisePerHour: number;
  readonly approachPerHour: number;
}

export interface AircraftPerformanceProfile {
  readonly type: AircraftType;
  readonly name: string;

  // Dimensions, for rendering and runway compatibility checks.
  readonly length: DistanceFeet;
  readonly wingspan: DistanceFeet;
  readonly height: DistanceFeet;

  readonly wakeCategory: WakeCategory;

  // Speed limits (indicated airspeed).
  readonly vfeMax: SpeedKnots;
  readonly vaMax: SpeedKnots;
  readonly vneMax: SpeedKnots;

  readonly takeoff: TakeoffPerformance;
  readonly approach: ApproachPerformance;
  readonly climb: ClimbPerformance;
  readonly descent: DescentPerformance;
  readonly turn: TurnPerformance;
  readonly ground: GroundPerformance;
  readonly fuelBurn: FuelBurnRates;
}

/**
 * Narrow-body, A320-like. The reference aircraft for the MVP: medium wake,
 * brisk acceleration, 25° maximum bank.
 */
export const A320_PROFILE: AircraftPerformanceProfile = {
  type: 'A320',
  name: 'Airbus A320-200',
  length: feet(123),
  wingspan: feet(117),
  height: feet(49),
  wakeCategory: 'MEDIUM',

  vfeMax: knots(180),
  vaMax: knots(250),
  vneMax: knots(350),

  takeoff: {
    vrSpeed: knots(140),
    v2Speed: knots(150),
    typicalTakeoffRollTime: 35,
    accelerationRate: 3.5,
  },

  approach: {
    vrefSpeed: knots(135),
    typicalApproachSpeed: knots(140),
    glidePathAngle: 3.0,
  },

  climb: {
    initialRate: verticalSpeedFPM(1800),
    cruiseRate: verticalSpeedFPM(2200),
    normalClimbSpeed: knots(250),
  },

  descent: {
    initialRate: verticalSpeedFPM(1500),
    approachRate: verticalSpeedFPM(1000),
    normalDescentSpeed: knots(280),
  },

  turn: {
    maxBankAngle: 25,
    standardRateTurnSpeed: knots(200),
    minTurnRadiusAtCruise: nauticalMiles(1.5),
  },

  ground: {
    maxTaxiSpeed: knots(25),
    pushbackSpeed: knots(4),
    maxTurnRateOnGround: 15,
    groundAccelerationRate: 2.0,
  },

  fuelBurn: {
    idlePerHour: 200,
    climbPerHour: 1200,
    cruisePerHour: 1100,
    approachPerHour: 400,
  },
};

/** Wide-body, B777-like. Heavy wake, slower acceleration, higher speeds. */
export const B777_PROFILE: AircraftPerformanceProfile = {
  type: 'B777',
  name: 'Boeing 777-200ER',
  length: feet(209),
  wingspan: feet(195),
  height: feet(60),
  wakeCategory: 'HEAVY',

  vfeMax: knots(185),
  vaMax: knots(280),
  vneMax: knots(375),

  takeoff: {
    vrSpeed: knots(160),
    v2Speed: knots(170),
    typicalTakeoffRollTime: 45,
    // Heavier, so it accelerates more slowly than a narrowbody.
    accelerationRate: 3.0,
  },

  approach: {
    vrefSpeed: knots(145),
    typicalApproachSpeed: knots(150),
    glidePathAngle: 3.0,
  },

  climb: {
    initialRate: verticalSpeedFPM(1500),
    cruiseRate: verticalSpeedFPM(2000),
    normalClimbSpeed: knots(280),
  },

  descent: {
    initialRate: verticalSpeedFPM(1800),
    approachRate: verticalSpeedFPM(1100),
    normalDescentSpeed: knots(300),
  },

  turn: {
    maxBankAngle: 25,
    standardRateTurnSpeed: knots(220),
    minTurnRadiusAtCruise: nauticalMiles(2.5),
  },

  ground: {
    maxTaxiSpeed: knots(20),
    pushbackSpeed: knots(3),
    maxTurnRateOnGround: 12,
    groundAccelerationRate: 2.5,
  },

  fuelBurn: {
    idlePerHour: 400,
    climbPerHour: 3500,
    cruisePerHour: 3000,
    approachPerHour: 900,
  },
};

/** Regional jet, E190-like. Light wake and the quickest acceleration of the three. */
export const E190_PROFILE: AircraftPerformanceProfile = {
  type: 'E190',
  name: 'Embraer E190',
  length: feet(115),
  wingspan: feet(92),
  height: feet(34),
  wakeCategory: 'LIGHT',

  vfeMax: knots(175),
  vaMax: knots(240),
  vneMax: knots(330),

  takeoff: {
    vrSpeed: knots(130),
    v2Speed: knots(140),
    typicalTakeoffRollTime: 30,
    // Lightest of the three.
    accelerationRate: 4.0,
  },

  approach: {
    vrefSpeed: knots(120),
    typicalApproachSpeed: knots(125),
    glidePathAngle: 3.0,
  },

  climb: {
    initialRate: verticalSpeedFPM(1600),
    cruiseRate: verticalSpeedFPM(1800),
    normalClimbSpeed: knots(240),
  },

  descent: {
    initialRate: verticalSpeedFPM(1400),
    approachRate: verticalSpeedFPM(900),
    normalDescentSpeed: knots(260),
  },

  turn: {
    maxBankAngle: 25,
    standardRateTurnSpeed: knots(180),
    minTurnRadiusAtCruise: nauticalMiles(1.2),
  },

  ground: {
    maxTaxiSpeed: knots(25),
    pushbackSpeed: knots(4),
    maxTurnRateOnGround: 18,
    groundAccelerationRate: 1.8,
  },

  fuelBurn: {
    idlePerHour: 150,
    climbPerHour: 700,
    cruisePerHour: 650,
    approachPerHour: 250,
  },
};

/** All profiles the MVP ships with. */
export const MVP_PROFILES: readonly AircraftPerformanceProfile[] = [
  A320_PROFILE,
  B777_PROFILE,
  E190_PROFILE,
];

const PROFILE_BY_TYPE: ReadonlyMap<AircraftType, AircraftPerformanceProfile> = new Map<
  AircraftType,
  AircraftPerformanceProfile
>([
  ...MVP_PROFILES.map((profile) => [profile.type, profile] as const),
  // Aliases for common ICAO type designators used in scenarios and the renderer.
  ['B77W', B777_PROFILE],
]);

/** Look up a profile by aircraft type. Throws for an unknown type. */
export function getPerformanceProfile(type: AircraftType): AircraftPerformanceProfile {
  const profile = PROFILE_BY_TYPE.get(type);
  if (!profile) {
    throw new Error(
      `Unknown aircraft type "${type}". Known types: ${[...PROFILE_BY_TYPE.keys()].join(', ')}`,
    );
  }
  return profile;
}

/** True when a profile exists for the given type. */
export function hasPerformanceProfile(type: AircraftType): boolean {
  return PROFILE_BY_TYPE.has(type);
}
