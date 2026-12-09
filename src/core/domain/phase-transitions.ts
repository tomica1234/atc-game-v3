/**
 * Flight phase state machine.
 *
 * Transitions are declared as data in an explicit table rather than scattered
 * through imperative code. That gives three properties the design requires:
 *
 *  1. Every legal transition is enumerable, so "did I miss a case?" is answerable.
 *  2. Guards are pure predicates evaluated against (aircraft, context).
 *  3. Illegal transitions are rejected loudly instead of silently corrupting state.
 */

import type { AircraftId, Clearance, FlightPhase } from './aircraft-types';
import type { Seconds } from '../units/time';
import { isOnRunwaySurface, isAlignedWithRunway } from '../ground/runway-entry';
import type { RunwayData } from '../airport/airport-data';
import type { AltitudeFeetMSL } from '../units/altitude';
import type { RunwayId } from './aircraft-types';

/** Context a guard may inspect beyond the aircraft itself. */
export interface TransitionContext {
  /** Current simulation time in seconds. */
  readonly now: Seconds;
  /** Aircraft that have already left the runway, by runway id. */
  readonly runwayVacated: ReadonlyMap<RunwayId, boolean>;
  /** Whether the runway ahead is clear for this aircraft. */
  readonly runwayClear: (runway: RunwayId, aircraftId?: AircraftId) => boolean;
  /** Look up runway geometry by id, for geometric transition guards (§3). */
  readonly runwayFor: (runwayId: RunwayId) => RunwayData | null;
}

/** A single declared transition between two phases. */
export interface PhaseTransition {
  readonly from: FlightPhase;
  readonly to: FlightPhase;
  /** Human-readable trigger, used in error messages and the debug overlay. */
  readonly reason: string;
  /** Guard: may this transition happen right now? */
  readonly condition: (aircraft: AircraftLike, context: TransitionContext) => boolean;
}

/** The subset of aircraft state a guard is allowed to see. */
export interface AircraftLike {
  readonly id: AircraftId;
  readonly phase: FlightPhase;
  readonly clearance: Clearance | null;
  readonly assignedRunway: RunwayId | null;
  readonly altitude: AltitudeFeetMSL;
  readonly targetAltitude: AltitudeFeetMSL | null;
  readonly pushbackElapsedSeconds: number;
  readonly distanceTravelledOnRunway: number;
  /** Current position, for runway entry alignment checks. */
  readonly position?: { readonly x: number; readonly y: number };
  /** Current heading in degrees, for runway alignment checks. */
  readonly heading?: number;

  // Progress markers maintained by the engine and consulted by guards.
  readonly taxiRouteExhausted?: boolean;
  readonly hasRotated?: boolean;
  readonly climbOutComplete?: boolean;
  readonly approachCleared?: boolean;
  readonly stabilisedOnFinal?: boolean;
  readonly touchdownDetected?: boolean;
  readonly vacatedRunway?: boolean;
  readonly stoppedOnRunway?: boolean;
  readonly gateArrived?: boolean;
  readonly holdingCleared?: boolean;
}

/** Pushback duration before the tug releases, seconds. */
export const PUSHBACK_DURATION_SECONDS = 45;

/**
 * Target altitude for a go-around climb-out, feet MSL.
 *
 * Set as the aircraft's targetAltitude when GO_AROUND is issued so that
 * updateVerticalSpeed sees a positive difference and applies the climb rate.
 * Also the minimum safe altitude for re-approach per the GO_AROUND→DESCENT
 * transition guard below. These two values must stay in sync: if the climb
 * target were lower than the transition threshold, the aircraft would never
 * satisfy the guard and remain stuck in GO_AROUND forever.
 */
export const GO_AROUND_TARGET_ALTITUDE_FT = 3000;

/**
 * The complete transition table for the MVP.
 *
 * Order matters only in that the first matching entry wins; the guards are
 * written so that at most one entry can match for any given phase.
 */
export const PHASE_TRANSITIONS: readonly PhaseTransition[] = [
  // --- Departure, ground -----------------------------------------------
  {
    from: 'AT_GATE',
    to: 'PUSHBACK',
    reason: 'pushback clearance issued',
    condition: (ac) => ac.clearance?.type === 'PUSHBACK',
  },
  {
    from: 'PUSHBACK',
    to: 'TAXI_OUT',
    reason: 'pushback complete',
    condition: (ac) => ac.pushbackElapsedSeconds >= PUSHBACK_DURATION_SECONDS,
  },
  {
    from: 'TAXI_OUT',
    to: 'WAITING_BEFORE_RUNWAY',
    reason: 'taxi route completed at the holding point',
    condition: (ac) => ac.clearance?.type === 'TAXI' && ac.taxiRouteExhausted === true,
  },

  // --- Departure, airborne ---------------------------------------------
  // WAITING_BEFORE_RUNWAY → ENTERING_RUNWAY: runway entry clearance issued (either TAKEOFF or
  // LINE_UP_AND_WAIT/HOLD_SHORT). The aircraft moves from the hold-short position toward the
  // runway using ground motion. §6: LINE_UP_AND_WAIT enters and aligns but does NOT take off;
  // only CLEAR_TAKEOFF (TAKEOFF clearance) triggers LINED_UP→TAKEOFF_ROLL.
  {
    from: 'WAITING_BEFORE_RUNWAY',
    to: 'ENTERING_RUNWAY',
    reason: 'runway entry clearance issued, entering runway',
    condition: (ac, ctx) =>
      (ac.clearance?.type === 'TAKEOFF' || ac.clearance?.type === 'LINE_UP') &&
      ac.assignedRunway !== null &&
      ctx.runwayClear(ac.assignedRunway, ac.id),
  },

  // ENTERING_RUNWAY → LINING_UP: aircraft has reached the runway surface and can begin alignment.
  // §3.1: Verify geometrically that the aircraft is on or near the runway, not just that it moved.
  {
    from: 'ENTERING_RUNWAY',
    to: 'LINING_UP',
    reason: 'reached runway entry point, beginning alignment turn',
    condition: (ac, ctx) => {
      if (!ac.position || ac.assignedRunway === null) return false;
      const runway = ctx.runwayFor(ac.assignedRunway);
      if (!runway) return false;
      // Aircraft must be on the runway surface or within 30m of it (entry tolerance).
      // isOnRunwaySurface checks along-runway and cross-track bounds.
      return isOnRunwaySurface(ac.position, runway);
    },
  },

  // LINING_UP → LINED_UP: aligned with runway centerline and heading.
  // §3.2: Use isAlignedWithRunway() to verify cross-track error ≤5m and heading diff ≤3°.
  // No direct position/heading change — the ground motion model achieves alignment naturally.
  {
    from: 'LINING_UP',
    to: 'LINED_UP',
    reason: 'aligned with runway centerline within tolerance',
    condition: (ac, ctx) => {
      if (!ac.position || ac.heading === undefined || ac.assignedRunway === null) return false;
      const runway = ctx.runwayFor(ac.assignedRunway);
      if (!runway) return false;
      return isAlignedWithRunway(ac.position, ac.heading, runway);
    },
  },

  // LINED_UP → TAKEOFF_ROLL: begin takeoff roll.
  // §3.3: Re-verify geometric conditions at the instant of takeoff start, not just relying on
  // the LINED_UP state name. Checks: valid clearance, on runway surface, aligned, runway clear.
  {
    from: 'LINED_UP',
    to: 'TAKEOFF_ROLL',
    reason: 'takeoff clearance active and geometrically verified on runway',
    condition: (ac, ctx) => {
      if (ac.clearance?.type !== 'TAKEOFF') return false;
      if (ac.assignedRunway === null) return false;
      if (!ctx.runwayClear(ac.assignedRunway, ac.id)) return false;
      if (!ac.position || ac.heading === undefined) return false;
      const runway = ctx.runwayFor(ac.assignedRunway);
      if (!runway) return false;
      // Must be on the runway surface AND aligned before committing to takeoff roll.
      return (
        isOnRunwaySurface(ac.position, runway) &&
        isAlignedWithRunway(ac.position, ac.heading, runway)
      );
    },
  },
  {
    from: 'TAKEOFF_ROLL',
    to: 'INITIAL_CLIMB',
    reason: 'rotation speed reached',
    condition: (ac) => ac.hasRotated === true,
  },
  {
    from: 'INITIAL_CLIMB',
    to: 'EN_ROUTE_DEPARTURE',
    reason: 'cleared by departure and climbing through the transition',
    condition: (ac) => ac.climbOutComplete === true,
  },
  {
    from: 'EN_ROUTE_DEPARTURE',
    to: 'EXITED_AIRSPACE',
    reason: 'left controlled airspace',
    condition: () => false, // Driven by the engine's boundary check, not a guard.
  },

  // --- Arrival ----------------------------------------------------------
  {
    from: 'EN_ROUTE_ARRIVAL',
    to: 'DESCENT',
    reason: 'descent clearance issued',
    condition: (ac) => ac.clearance?.type === 'CHANGE_ALTITUDE' && ac.targetAltitude !== null,
  },
  {
    from: 'DESCENT',
    to: 'APPROACH',
    reason: 'approach clearance issued',
    condition: (ac) => ac.approachCleared === true,
  },
  {
    from: 'APPROACH',
    to: 'FINAL_APPROACH',
    reason: 'intercepted the final approach track and stabilised',
    condition: (ac) => ac.stabilisedOnFinal === true,
  },
  {
    from: 'FINAL_APPROACH',
    to: 'TOUCHDOWN',
    reason: 'touchdown detected on the runway surface',
    condition: (ac) => ac.touchdownDetected === true,
  },
  {
    from: 'TOUCHDOWN',
    to: 'LANDING_ROLL',
    reason: 'main gear settled and reverse thrust selected',
    condition: () => false, // Immediate; handled by the engine on entry.
  },
  {
    from: 'LANDING_ROLL',
    to: 'TAXI_IN',
    reason: 'vacated the runway via an exit taxiway or came to a stop',
    condition: (ac) => ac.vacatedRunway === true || ac.stoppedOnRunway === true,
  },
  {
    from: 'TAXI_IN',
    to: 'AT_GATE_COMPLETED',
    reason: 'arrived at the gate and engines shut down',
    condition: (ac) => ac.gateArrived === true,
  },

  // --- Contingency ------------------------------------------------------
  {
    from: 'FINAL_APPROACH',
    to: 'GO_AROUND',
    reason: 'go-around clearance issued',
    condition: (ac) => ac.clearance?.type === 'GO_AROUND',
  },
  {
    from: 'APPROACH',
    to: 'GO_AROUND',
    reason: 'go-around clearance issued on approach',
    condition: (ac) => ac.clearance?.type === 'GO_AROUND',
  },
  {
    from: 'GO_AROUND',
    to: 'DESCENT',
    reason: 'go-around climb-out complete, re-cleared for approach',
    // After a go-around the aircraft climbs (physics uses climb rate for GO_AROUND phase).
    // Once it has reached a safe altitude above the airport elevation and is established,
    // it can be re-cleared for another approach. We use 3000 ft MSL as the minimum safe
    // altitude for re-approach, which matches the initial descent clearance altitude.
    condition: (ac) => ac.altitude >= GO_AROUND_TARGET_ALTITUDE_FT,
  },
  {
    from: 'DESCENT',
    to: 'HOLDING',
    reason: 'holding clearance issued',
    condition: (ac) => ac.holdingCleared === true,
  },
];

/** Find the first transition whose guard passes for this aircraft. */
export function findNextTransition(
  aircraft: AircraftLike,
  context: TransitionContext,
): PhaseTransition | null {
  for (const transition of PHASE_TRANSITIONS) {
    if (transition.from !== aircraft.phase) continue;
    if (transition.condition(aircraft, context)) return transition;
  }
  return null;
}

/** All transitions declared out of a given phase. */
export function transitionsFrom(phase: FlightPhase): readonly PhaseTransition[] {
  return PHASE_TRANSITIONS.filter((t) => t.from === phase);
}

/** True when `to` is reachable from `from` via a declared transition. */
export function isDeclaredTransition(from: FlightPhase, to: FlightPhase): boolean {
  return PHASE_TRANSITIONS.some((t) => t.from === from && t.to === to);
}

/**
 * Thrown when code attempts a phase change that the table does not authorise.
 * Surfacing this as an error is deliberate: silent illegal transitions are how
 * state machines rot.
 */
export class IllegalTransitionError extends Error {
  constructor(
    readonly from: FlightPhase,
    readonly to: FlightPhase,
    readonly aircraftId: AircraftId,
  ) {
    super(`Illegal phase transition for ${aircraftId}: ${from} → ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

/** Assert that a transition is declared, throwing otherwise. */
export function assertDeclaredTransition(aircraft: AircraftLike, to: FlightPhase): void {
  if (!isDeclaredTransition(aircraft.phase, to)) {
    throw new IllegalTransitionError(aircraft.phase, to, aircraft.id);
  }
}

/** Phases that can only be entered by an explicit engine action, not a guard. */
export const ENGINE_DRIVEN_TARGETS: readonly FlightPhase[] = [
  'EXITED_AIRSPACE',
  'TOUCHDOWN',
  'LANDING_ROLL',
];
