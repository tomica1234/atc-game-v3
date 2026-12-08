/**
 * Runway controller: occupancy, sequencing and conflict detection.
 *
 * This is the module that makes "don't let two aircraft on the same runway" true.
 * It tracks who is on each runway, maintains the landing sequence, and reports
 * conflicts for the safety checker to raise.
 *
 * Like the rest of core it is headless and deterministic: no clock reads, no
 * randomness, and every method takes explicit inputs.
 */

import type { AircraftId, AircraftState, RunwayId } from '../domain/aircraft-types';
import { isGroundPhase } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';
import type { AirportData, RunwayData } from './airport-data';
import { getActiveRunway, getRunway } from './airport-data';
import { isPositionOverRunway } from './runway-geometry';

/** Minimum spacing between successive landings, seconds. */
export const MIN_LANDING_SPACING_SECONDS = 180;

/** Spacing below which a landing interval violation is severe, seconds. */
export const SEVERE_SPACING_SECONDS = 60;

/** Phases in which an aircraft is physically on the runway surface. */
const RUNWAY_OPERATION_PHASES: readonly string[] = ['TAKEOFF_ROLL', 'LANDING_ROLL'];

/** Occupancy state for one runway. */
export interface RunwayOccupancyState {
  readonly runwayId: RunwayId;
  readonly isOccupied: boolean;
  readonly occupyingAircraftId: AircraftId | null;

  /** Aircraft cleared to land, in order. */
  readonly landingSequence: readonly AircraftId[];
  /** Aircraft waiting to depart. */
  readonly departureQueue: readonly AircraftId[];

  /** Simulation time at which the current occupant took the runway. */
  readonly occupiedSinceSeconds: Seconds | null;
}

/** A detected runway conflict. */
export interface RunwayConflict {
  readonly type:
    'LANDING_SPACING_VIOLATION' | 'MIXED_OPERATION_CONFLICT' | 'UNAUTHORIZED_RUNWAY_ENTRY';
  readonly runway: RunwayId;
  readonly aircraft1: AircraftId;
  readonly aircraft2?: AircraftId;
  readonly spacingSeconds?: number;
  readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
}

/** Events the controller reports outward. */
export type RunwayEvent =
  | { readonly type: 'RUNWAY_OCCUPIED'; readonly runway: RunwayId; readonly aircraftId: AircraftId }
  | { readonly type: 'RUNWAY_VACATED'; readonly runway: RunwayId; readonly aircraftId: AircraftId };

/** Controller options. */
export interface RunwayControllerOptions {
  readonly airport: AirportData;
  readonly onEvent?: (event: RunwayEvent) => void;
}

/**
 * Tracks runway occupancy and enforces spacing.
 *
 * Occupancy is derived from aircraft state each tick rather than maintained
 * incrementally, which means a missed update cannot leave stale occupancy behind —
 * the controller always reflects what the aircraft are actually doing.
 */
export class RunwayController {
  private airport: AirportData;
  private readonly onEvent: ((event: RunwayEvent) => void) | undefined;

  /** Occupancy per runway, rebuilt each tick. */
  private readonly occupancy = new Map<RunwayId, AircraftId | null>();
  private readonly occupiedSince = new Map<RunwayId, Seconds>();

  /** Landing sequence per runway: aircraft cleared to land, in order. */
  private readonly landingSequences = new Map<RunwayId, AircraftId[]>();
  private readonly departureQueues = new Map<RunwayId, AircraftId[]>();

  /** Time each aircraft last touched down, for spacing measurement. */
  private readonly touchdownTimes = new Map<AircraftId, Seconds>();

  constructor(options: RunwayControllerOptions) {
    this.airport = options.airport;
    this.onEvent = options.onEvent;
  }

  /** The runway in use. */
  get activeRunway(): RunwayData {
    return getActiveRunway(this.airport);
  }

  /** Look up a runway by id. */
  runway(runwayId: RunwayId): RunwayData {
    return getRunway(this.airport, runwayId);
  }

  /** True when the active runway is free for another operation. */
  isRunwayClear(runwayId?: RunwayId): boolean {
    const id = runwayId ?? this.activeRunway.id;
    // Map.get returns undefined for an untracked runway, and null once vacated;
    // both mean "free".
    return this.occupancy.get(id) === undefined || this.occupancy.get(id) === null;
  }

  /** The aircraft currently on a runway, if any. */
  occupant(runwayId?: RunwayId): AircraftId | null {
    const id = runwayId ?? this.activeRunway.id;
    return this.occupancy.get(id) ?? null;
  }

  /** Full occupancy snapshot for one runway. */
  getOccupancy(runwayId?: RunwayId): RunwayOccupancyState {
    const id = runwayId ?? this.activeRunway.id;
    const occupant = this.occupancy.get(id) ?? null;

    return {
      runwayId: id,
      isOccupied: occupant !== null,
      occupyingAircraftId: occupant,
      landingSequence: [...(this.landingSequences.get(id) ?? [])],
      departureQueue: [...(this.departureQueues.get(id) ?? [])],
      occupiedSinceSeconds: this.occupiedSince.get(id) ?? null,
    };
  }

  /** The landing sequence for a runway, in order. */
  getLandingSequence(runwayId?: RunwayId): readonly AircraftId[] {
    const id = runwayId ?? this.activeRunway.id;
    return [...(this.landingSequences.get(id) ?? [])];
  }

  /** The departure queue for a runway, in order. */
  getDepartureQueue(runwayId?: RunwayId): readonly AircraftId[] {
    const id = runwayId ?? this.activeRunway.id;
    return [...(this.departureQueues.get(id) ?? [])];
  }

  /** Time an aircraft last touched down, if recorded. */
  getTouchdownTime(aircraftId: AircraftId): Seconds | null {
    return this.touchdownTimes.get(aircraftId) ?? null;
  }

  /**
   * Rebuild occupancy from the current aircraft states and report changes.
   *
   * Called once per tick by the engine before conflict detection, so that the
   * checker sees a runway state consistent with the positions it is inspecting.
   */
  updateOccupancy(aircraft: readonly AircraftState[], now: Seconds): void {
    for (const runway of this.airport.runways) {
      const previous = this.occupancy.get(runway.id) ?? null;

      // The aircraft on this runway is the one in a runway operation phase, or the
      // one geometrically over the surface while taxiing.
      const occupant = this.findOccupant(aircraft, runway);

      this.occupancy.set(runway.id, occupant);

      if (occupant !== null && previous === null) {
        this.occupiedSince.set(runway.id, now);
        this.onEvent?.({ type: 'RUNWAY_OCCUPIED', runway: runway.id, aircraftId: occupant });
      } else if (occupant === null && previous !== null) {
        this.occupiedSince.delete(runway.id);
        this.onEvent?.({ type: 'RUNWAY_VACATED', runway: runway.id, aircraftId: previous });
      }
    }

    this.refreshQueues(aircraft);
  }

  /** Find the aircraft occupying a runway, if any. */
  private findOccupant(aircraft: readonly AircraftState[], runway: RunwayData): AircraftId | null {
    // An aircraft in a runway operation phase occupies the runway only while it is actually on the
    // paved surface. The phase alone is not enough: an aircraft that has rolled out through an exit
    // and is taxiing clear of the pavement is still in LANDING_ROLL for a tick or two, and holding
    // the runway open behind it would block every following movement for no reason. Geometry is the
    // authority on whether pavement is taken.
    for (const ac of aircraft) {
      if (!RUNWAY_OPERATION_PHASES.includes(ac.phase)) continue;
      if (ac.assignedRunway !== runway.id) continue;

      // An aircraft that has been flagged as clear of the runway has vacated by definition, even
      // if a stale position still projects onto the surface.
      if (ac.vacatedRunway) continue;

      if (!isPositionOverRunway(ac.position, runway)) continue;

      return ac.id;
    }

    // Otherwise fall back to geometry, but only for aircraft actually committed to
    // the runway. An aircraft parked at a gate is not an occupant even when its
    // position happens to overlap the paved surface — which matters because the
    // airport reference point sits on the centreline, so any test fixture placed at
    // the origin would otherwise read as a runway incursion.
    for (const ac of aircraft) {
      if (!isGroundPhase(ac.phase)) continue;
      if (RUNWAY_OPERATION_PHASES.includes(ac.phase)) continue;

      // Only an aircraft moving toward or holding on the runway can occupy it.
      const isCommitted = ac.phase === 'TAXI_OUT' || ac.phase === 'WAITING_BEFORE_RUNWAY';
      if (!isCommitted) continue;

      // And only once it has actually reached the surface, not while taxiing to it.
      if (!isPositionOverRunway(ac.position, runway)) continue;

      return ac.id;
    }

    return null;
  }

  /** Rebuild the landing sequence and departure queue from aircraft state. */
  private refreshQueues(aircraft: readonly AircraftState[]): void {
    for (const runway of this.airport.runways) {
      const landings: AircraftId[] = [];
      const departures: AircraftId[] = [];

      for (const ac of aircraft) {
        if (ac.assignedRunway !== runway.id) continue;

        // Cleared to land and still arriving.
        if (
          ac.clearance?.type === 'LANDING' &&
          ['DESCENT', 'APPROACH', 'FINAL_APPROACH'].includes(ac.phase)
        ) {
          landings.push(ac.id);
        }

        // Waiting for takeoff clearance.
        if (ac.phase === 'WAITING_BEFORE_RUNWAY') {
          departures.push(ac.id);
        }
      }

      this.landingSequences.set(runway.id, landings);
      this.departureQueues.set(runway.id, departures);
    }
  }

  /**
   * Record a touchdown so landing spacing can be measured against it.
   * Called by the engine when an aircraft transitions into LANDING_ROLL.
   */
  recordTouchdown(aircraftId: AircraftId, now: Seconds): void {
    this.touchdownTimes.set(aircraftId, now);
  }

  /** Seconds since an aircraft touched down. Null if it has not landed. */
  secondsSinceTouchdown(aircraftId: AircraftId, now: Seconds): number | null {
    const touchdown = this.touchdownTimes.get(aircraftId);
    if (touchdown === undefined) return null;
    return now - touchdown;
  }

  /**
   * Detect conflicts among the current aircraft.
   *
   * Three cases matter: two aircraft on final too close together, a landing and a
   * departure conflicting on the same runway, and an aircraft taxiing onto an active
   * runway without clearance.
   */
  detectConflicts(aircraft: readonly AircraftState[]): readonly RunwayConflict[] {
    const conflicts: RunwayConflict[] = [];

    for (const runway of this.airport.runways) {
      const onRunway = aircraft.filter((ac) => ac.assignedRunway === runway.id);

      // Case 1: two aircraft on final for the same runway.
      const onFinal = onRunway.filter((ac) => ac.phase === 'FINAL_APPROACH');
      for (let i = 0; i < onFinal.length; i++) {
        for (let j = i + 1; j < onFinal.length; j++) {
          const spacing = this.landingSpacing(onFinal[i]!, onFinal[j]!);
          if (spacing !== null && spacing < MIN_LANDING_SPACING_SECONDS) {
            conflicts.push({
              type: 'LANDING_SPACING_VIOLATION',
              runway: runway.id,
              aircraft1: onFinal[i]!.id,
              aircraft2: onFinal[j]!.id,
              spacingSeconds: spacing,
              severity: spacing < SEVERE_SPACING_SECONDS ? 'SEVERE' : 'MODERATE',
            });
          }
        }
      }

      // Case 2: a landing and a departure conflicting on the same runway.
      const departing = onRunway.find((ac) => ac.phase === 'TAKEOFF_ROLL');
      if (departing && onFinal.length > 0) {
        conflicts.push({
          type: 'MIXED_OPERATION_CONFLICT',
          runway: runway.id,
          aircraft1: onFinal[0]!.id,
          aircraft2: departing.id,
          severity: 'SEVERE',
        });
      }

      // Case 3: taxiing onto the active runway without a clearance.
      for (const ac of onRunway) {
        const isTaxiing = ac.phase === 'TAXI_OUT' || ac.phase === 'TAXI_IN';
        if (!isTaxiing) continue;
        if (!isPositionOverRunway(ac.position, runway)) continue;

        // A taxi clearance whose route ends at this runway's holding point authorises the crossing
        // too: the aircraft is cleared to that point and every path from the parallel taxiway to it
        // crosses the paved surface. Without this, a routine gate-to-holding-point taxi scored an
        // incursion on every tick of the crossing, which floored the safety component at zero even
        // for a flawless shift. The route's last node is the authority — a taxi clearance bound for
        // somewhere else still crosses unauthorised.
        const taxiToThisRunway =
          ac.clearance?.type === 'TAXI' &&
          (ac.clearance.destination === `RWY${runway.designation}_HOLDING_RIGHT` ||
            ac.clearance.destination === `RWY${runway.designation}_HOLDING_LEFT`);

        const hasClearance =
          ac.clearance?.type === 'TAKEOFF' ||
          ac.clearance?.type === 'LANDING' ||
          ac.clearance?.type === 'HOLD_SHORT' ||
          ac.clearance?.type === 'LINE_UP' ||
          ac.clearance?.type === 'CROSS_RUNWAY' ||
          taxiToThisRunway;

        if (!hasClearance) {
          conflicts.push({
            type: 'UNAUTHORIZED_RUNWAY_ENTRY',
            runway: runway.id,
            aircraft1: ac.id,
            severity: 'SEVERE',
          });
        }
      }
    }

    return conflicts;
  }

  /**
   * Time separation between two aircraft on final.
   *
   * Estimated from the difference in distance to threshold divided by approach
   * speed, which is what a controller actually does mentally. Returns null when
   * either speed is too low for the estimate to mean anything.
   */
  landingSpacing(lead: AircraftState, trailing: AircraftState): number | null {
    const runway = this.runway(lead.assignedRunway ?? this.activeRunway.id);

    const leadDistance = distanceTo(runway, lead.position);
    const trailingDistance = distanceTo(runway, trailing.position);

    // The gap is measured between the two aircraft; the speed used to convert that
    // gap into time is whichever of the two is actually flying. Preferring the lead
    // alone meant a stationary or newly-cleared lead made the estimate meaningless,
    // which is exactly when spacing matters most.
    const approachSpeed = lead.speed > 0 ? lead.speed : trailing.speed;
    if (approachSpeed <= 0) return null;

    // Metres to nautical miles, then divide by speed in knots for seconds.
    const gapNM = Math.abs(trailingDistance - leadDistance) / 1852;
    return (gapNM / approachSpeed) * 3600;
  }

  /** Clear all recorded state. Used when restarting a scenario. */
  /** Point the controller at a different airport, clearing per-runway state. */
  reconfigure(options: { airport: AirportData }): void {
    this.airport = options.airport;
    this.reset();
  }

  reset(): void {
    this.occupancy.clear();
    this.occupiedSince.clear();
    this.landingSequences.clear();
    this.departureQueues.clear();
    this.touchdownTimes.clear();
  }
}

/** Distance from a position to the runway threshold, in metres. */
function distanceTo(runway: RunwayData, position: { x: number; y: number }): number {
  const dx = position.x - runway.thresholdPosition.x;
  const dy = position.y - runway.thresholdPosition.y;
  return Math.hypot(dx, dy);
}
