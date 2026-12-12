/**
 * Core aircraft domain types.
 *
 * These are the vocabulary types the rest of the simulation speaks. They live in
 * `core` rather than `domain` so that both the headless engine and any future
 * tooling can depend on them without a cycle.
 */

import type { WorldPosition } from '../math/vector2d';
import type { AltitudeFeetMSL } from '../units/altitude';
import type { VerticalSpeedFPM } from '../units/speed';
import type { HeadingDegrees } from '../units/angle';
import type { SpeedKnots } from '../units/speed';
import type { Seconds } from '../units/time';

/**
 * Whether an aircraft is leaving or arriving at the scenario airport.
 *
 * Declared here rather than imported from the scenario schema: the domain layer must not depend on
 * the scenario layer, and a two-member union is not worth inverting that dependency for.
 */
export type AircraftOperation = 'DEPARTURE' | 'ARRIVAL';

/** Unique aircraft identifier within a scenario. */
export type AircraftId = string;

/** Runway identifier, e.g. "RWY27R". */
export type RunwayId = string;

/** Gate/stand identifier on the apron. */
export type GateId = string;

/**
 * Flight phase — the discrete state machine that drives autonomous behaviour.
 * Ordered roughly by the lifecycle of a flight; see docs/AIRCRAFT_STATE_MACHINE.md.
 */
export type FlightPhase =
  // Departure, ground
  | 'AT_GATE'
  | 'PUSHBACK'
  | 'TAXI_OUT'
  | 'WAITING_BEFORE_RUNWAY'
  | 'ENTERING_RUNWAY'
  | 'LINING_UP'
  | 'LINED_UP'
  // Departure, airborne
  | 'TAKEOFF_ROLL'
  | 'INITIAL_CLIMB'
  | 'EN_ROUTE_DEPARTURE'
  | 'EXITED_AIRSPACE'
  // Arrival
  | 'EN_ROUTE_ARRIVAL'
  | 'DESCENT'
  | 'APPROACH'
  | 'FINAL_APPROACH'
  | 'TOUCHDOWN'
  | 'LANDING_ROLL'
  | 'TAXI_IN'
  | 'AT_GATE_COMPLETED'
  // Contingency
  | 'GO_AROUND'
  | 'HOLDING'
  | 'CRASHED';

/** Wake turbulence category, which drives spacing requirements. */
export type WakeCategory = 'LIGHT' | 'MEDIUM' | 'HEAVY' | 'SUPER';

/** Which controller section currently owns the aircraft. */
export type ControlSection =
  'DELIVERY' | 'GROUND' | 'TOWER' | 'DEPARTURE' | 'APPROACH' | 'UNASSIGNED';

/** Fuel state, used for priority decisions and warnings. */
export type FuelState = 'FULL' | 'NORMAL' | 'LOW' | 'EMERGENCY';

/** An active clearance held by an aircraft. */
export type Clearance =
  | { readonly type: 'PUSHBACK'; readonly direction: 'LEFT' | 'RIGHT'; readonly issuedAt: Seconds }
  | {
      readonly type: 'TAXI';
      readonly destination: string;
      readonly routeNodeIds: readonly string[];
      readonly issuedAt: Seconds;
    }
  | { readonly type: 'TAKEOFF'; readonly runway: RunwayId; readonly issuedAt: Seconds }
  | { readonly type: 'LANDING'; readonly runway: RunwayId; readonly issuedAt: Seconds }
  | { readonly type: 'GO_AROUND'; readonly issuedAt: Seconds }
  | { readonly type: 'HOLD_SHORT'; readonly runway: RunwayId; readonly issuedAt: Seconds }
  | { readonly type: 'LINE_UP'; readonly runway: RunwayId; readonly issuedAt: Seconds }
  | {
      readonly type: 'CHANGE_HEADING';
      readonly heading: HeadingDegrees;
      readonly issuedAt: Seconds;
    }
  | {
      readonly type: 'CHANGE_ALTITUDE';
      readonly altitude: AltitudeFeetMSL;
      readonly issuedAt: Seconds;
    }
  | { readonly type: 'CHANGE_SPEED'; readonly speed: SpeedKnots; readonly issuedAt: Seconds }
  | { readonly type: 'CROSS_RUNWAY'; readonly runway: RunwayId; readonly issuedAt: Seconds }
  | { readonly type: 'APPROACH'; readonly issuedAt: Seconds };

/**
 * Full continuous + discrete state of one aircraft.
 *
 * Treated as immutable: every update produces a new object. That keeps snapshots
 * safe to diff for replay verification and avoids aliasing bugs across ticks.
 */
export interface AircraftState {
  // Identity
  readonly id: AircraftId;
  readonly callsign: string;
  readonly type: AircraftType;

  // Physical state (continuous)
  readonly position: WorldPosition;
  readonly altitude: AltitudeFeetMSL;
  readonly speed: SpeedKnots;
  readonly heading: HeadingDegrees;
  readonly verticalSpeed: VerticalSpeedFPM;

  // Target state (what the autopilot or controller is aiming for)
  readonly targetAltitude: AltitudeFeetMSL | null;
  readonly targetSpeed: SpeedKnots | null;
  readonly targetHeading: HeadingDegrees | null;

  // Discrete state machine
  readonly phase: FlightPhase;
  readonly controlSection: ControlSection;

  /**
   * Whether this aircraft is leaving or arriving at the scenario airport.
   *
   * Objectives and scoring both need to tell departures from arrivals, and the phase alone cannot:
   * a departure in INITIAL_CLIMB and an arrival in DESCENT are both "in the air". Stating it once at
   * spawn avoids re-deriving it from the schedule on every query.
   */
  readonly operation: AircraftOperation;

  // Clearances and assignments
  readonly clearance: Clearance | null;
  readonly assignedRunway: RunwayId | null;
  readonly taxiRouteNodeIds: readonly string[] | null;

  // Progress markers used by the state machine guards
  readonly pushbackElapsedSeconds: number;
  readonly distanceTravelledOnRunway: number;

  /**
   * Set once the aircraft has reached the end of its taxi route.
   *
   * The taxi executor signals arrival by clearing the route, but the transition table waits on this
   * flag rather than re-deriving it from a null route — an aircraft can legitimately have no route
   * while parked at a gate, so "route is null" cannot mean "arrived". It has to be stated.
   */
  readonly taxiRouteExhausted: boolean;

  /**
   * Set once a departing aircraft has climbed through the transition altitude.
   *
   * The transition table waits on this to move INITIAL_CLIMB to EN_ROUTE_DEPARTURE. Like
   * taxiRouteExhausted it is declared on AircraftLike but was never populated, so departures could
   * not leave the climb phase.
   */
  readonly climbOutComplete: boolean;

  /**
   * Set once rotation speed (Vr) has been reached during the takeoff roll.
   * This is what lets WAITING → TAKEOFF_ROLL → INITIAL_CLIMB happen as two
   * separate transitions rather than one, so the tower sees the aircraft commit
   * to flying before it leaves the runway.
   */
  readonly hasRotated: boolean;

  /** True once the aircraft has vacated the runway after landing. */
  readonly vacatedRunway: boolean;

  /** True once the aircraft has come to a full stop on the runway. */
  readonly stoppedOnRunway: boolean;

  /**
   * True while the player has ordered a taxi stop. The taxi executor halts
   * movement and ignores route progress until RESUME_TAXI clears it. Distinct
   * from hold-short, which is a position on the surface rather than a pause.
   */
  readonly taxiStopped: boolean;

  /**
   * Seconds this aircraft has been continuously taxi-stopped, or 0 when moving.
   * Used to suggest an alternative route when a hold lasts too long. Optional so
   * fixtures that predate the field keep compiling; readers treat undefined as 0.
   */
  readonly taxiStoppedSeconds?: number;

  /** True once the aircraft has reached its arrival gate. */
  readonly gateArrived: boolean;

  /**
   * Set the tick an aircraft touches down on the runway surface.
   *
   * The transition table waits for this flag rather than re-deriving touchdown from altitude, so
   * detection happens in one place and cannot disagree with the guard.
   */
  readonly touchdownDetected: boolean;

  /**
   * True once the aircraft has been cleared for the approach and is flying it.
   *
   * The transition table waits on this to move an aircraft from DESCENT to APPROACH. It was
   * declared as an optional field on AircraftLike but never existed on AircraftState, so the guard
   * could never fire and arrivals could not be sequenced onto a runway.
   */
  readonly approachCleared: boolean;
  /** An explicit continue-approach instruction without a landing clearance. */
  readonly awaitingLandingClearance?: boolean;

  /**
   * True once the aircraft is aligned with the final approach track and tracking the glide path.
   *
   * Set by the autonomy layer rather than by a command, because stabilisation is something the
   * aircraft achieves by flying, not something a controller instructs.
   */
  readonly stabilisedOnFinal: boolean;

  /**
   * The stand this aircraft is bound for, if any.
   *
   * Set on arrival so the landing coordinator can route the aircraft from the runway to a
   * specific gate rather than guessing. Null while airborne and for departures that have not
   * yet returned.
   */
  readonly assignedGate: GateId | null;

  // Metadata
  readonly departureAirport: string;
  readonly destinationAirport: string;
  readonly scheduledDeparture: Seconds;
  readonly scheduledArrival: Seconds;

  // Status
  readonly isSelected: boolean;
  readonly hasPendingRequest: boolean;
  readonly fuelState: FuelState;
}

/** The aircraft type key, e.g. "A320". */
export type AircraftType = string;

/** Convenience alias: an aircraft together with its resolved performance profile. */
export interface AircraftWithProfile {
  readonly state: AircraftState;
}

/** Phases in which the aircraft is on the ground and not airborne. */
export const GROUND_PHASES: readonly FlightPhase[] = [
  'AT_GATE',
  'PUSHBACK',
  'TAXI_OUT',
  'WAITING_BEFORE_RUNWAY',
  'ENTERING_RUNWAY',
  'LINING_UP',
  'LINED_UP',
  'TAKEOFF_ROLL',
  'LANDING_ROLL',
  'TAXI_IN',
];

/** Terminal phases: no further transitions are possible. */
export const TERMINAL_PHASES: readonly FlightPhase[] = [
  'EXITED_AIRSPACE',
  'AT_GATE_COMPLETED',
  'CRASHED',
];

/** True when the given phase is terminal. */
export function isTerminalPhase(phase: FlightPhase): boolean {
  return TERMINAL_PHASES.includes(phase);
}

/** True when the aircraft is on the ground (including takeoff/landing rolls). */
export function isGroundPhase(phase: FlightPhase): boolean {
  return GROUND_PHASES.includes(phase);
}

/** True when the aircraft is airborne and inside controlled airspace. */
export function isAirborneRelevant(phase: FlightPhase): boolean {
  return !isGroundPhase(phase) && !isTerminalPhase(phase);
}
