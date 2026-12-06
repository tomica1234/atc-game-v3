/**
 * Ground yield: resolves taxiway conflicts automatically the way a real ground
 * controller would — by holding one aircraft until the other clears.
 *
 * When two taxiing aircraft come within the conflict distance, exactly one of them is
 * stopped (via the same STOP_TAXI path the player uses) and the other continues. The
 * choice follows three rules, in order:
 *
 *  1. A departure has priority over an arrival taxiing to its stand: departures are
 *     usually on a tighter schedule and an arrival can wait at a gate approach.
 *  2. Between two departures, the one with the earlier scheduled departure goes first.
 *  3. Ties break on aircraft id so the outcome is deterministic.
 *
 * The yielded aircraft is released automatically once the conflict clears, so the pair
 * never deadlocks. This is advisory automation: the player can still override it with
 * RESUME_TAXI, and every stop and release goes through the normal command path, so it
 * is radio-logged and scored like any other instruction.
 */

import type { AircraftId, AircraftState } from '../domain/aircraft-types';
import type { ATCCommand } from '../commands/atc-command';
import type { GroundConflict } from '../safety/safety-checker';
import type { Seconds } from '../units/time';

/** The command surface the yield manager needs; SimulationEngine.issueCommand satisfies it. */
export interface YieldCommandSink {
  issueCommand(command: ATCCommand): { accepted: boolean };
}

/** Which aircraft in a conflicting pair should wait, and why. */
export type YieldDecision =
  | { readonly yieldAircraftId: AircraftId; readonly reason: 'ARRIVAL_YIELDS' }
  | { readonly yieldAircraftId: AircraftId; readonly reason: 'LATER_SCHEDULE' }
  | { readonly yieldAircraftId: AircraftId; readonly reason: 'ID_TIEBREAK' };

/**
 * Decide which aircraft of a conflicting pair yields. Pure and exported so it can be
 * tested without an engine.
 */
export function decideYield(a: AircraftState, b: AircraftState): YieldDecision {
  const aIsDeparture = a.operation === 'DEPARTURE';
  const bIsDeparture = b.operation === 'DEPARTURE';

  // Rule 1: arrival yields to departure.
  if (aIsDeparture && !bIsDeparture) return { yieldAircraftId: b.id, reason: 'ARRIVAL_YIELDS' };
  if (!aIsDeparture && bIsDeparture) return { yieldAircraftId: a.id, reason: 'ARRIVAL_YIELDS' };

  // Rule 2: earlier scheduled departure goes first.
  if (a.scheduledDeparture !== b.scheduledDeparture) {
    const later = a.scheduledDeparture > b.scheduledDeparture ? a : b;
    return { yieldAircraftId: later.id, reason: 'LATER_SCHEDULE' };
  }

  // Rule 3: deterministic tiebreak on id.
  const later = a.id > b.id ? a : b;
  return { yieldAircraftId: later.id, reason: 'ID_TIEBREAK' };
}

/** Configuration for the yield manager. */
export interface GroundYieldOptions {
  /** Distance below which two ground aircraft are in conflict, metres. */
  readonly conflictDistanceMeters?: number;
}

/**
 * Watches ground conflicts and holds the yielding aircraft until the pair separates.
 *
 * Call `tick` once per simulation tick with the current findings and fleet. The manager
 * remembers which aircraft it stopped so it releases exactly that one when the conflict
 * clears — never a different aircraft, which would shuffle priority mid-conflict.
 */
export class GroundYieldManager {
  private readonly options: Required<GroundYieldOptions>;

  /** The aircraft currently held by an automatic yield, and the pair it belongs to. */
  private held: { aircraftId: AircraftId; pairKey: string } | null = null;

  constructor(options: GroundYieldOptions = {}) {
    this.options = {
      conflictDistanceMeters: options.conflictDistanceMeters ?? 150,
    };
  }

  /** The aircraft id currently held, for tests and UI. */
  get heldAircraftId(): AircraftId | null {
    return this.held?.aircraftId ?? null;
  }

  /**
   * Resolve conflicts for this tick. Returns the number of commands issued (stops and
   * releases), for tests and metrics.
   */
  tick(
    findings: readonly GroundConflict[],
    fleet: readonly AircraftState[],
    sink: YieldCommandSink,
    _now: Seconds,
  ): number {
    void _now;
    let issued = 0;

    const byId = new Map(fleet.map((a) => [a.id, a]));

    // Find the conflict involving the held aircraft, if any.
    const heldConflict =
      this.held !== null
        ? findings.find(
            (f) => f.aircraft1 === this.held!.aircraftId || f.aircraft2 === this.held!.aircraftId,
          )
        : undefined;

    if (this.held !== null && heldConflict === undefined) {
      // The conflict cleared: release the held aircraft.
      const result = sink.issueCommand({ type: 'RESUME_TAXI', aircraftId: this.held.aircraftId });
      if (result.accepted) this.held = null;
      issued += result.accepted ? 1 : 0;
      return issued;
    }

    if (this.held !== null && heldConflict !== undefined) {
      // Still conflicting: keep the hold, do not re-issue.
      return 0;
    }

    // No hold in place: look for a new conflict to resolve. Only the closest pair acts,
    // so a pile-up resolves one conflict at a time instead of stopping half the field.
    const active = findings
      .filter((f) => f.distanceMeters <= this.options.conflictDistanceMeters)
      .sort((x, y) => x.distanceMeters - y.distanceMeters);

    if (active.length === 0) return 0;

    const conflict = active[0]!;
    const a = byId.get(conflict.aircraft1);
    const b = byId.get(conflict.aircraft2);
    if (a === undefined || b === undefined) return 0;

    // Only taxiing aircraft can be held; one that is already stopped or not moving is
    // left alone so the manager never fights the player.
    const aTaxiing = a.phase === 'TAXI_OUT' || a.phase === 'TAXI_IN';
    const bTaxiing = b.phase === 'TAXI_OUT' || b.phase === 'TAXI_IN';
    if (!aTaxiing && !bTaxiing) return 0;

    const decision = decideYield(a, b);
    const yielded = byId.get(decision.yieldAircraftId);
    if (yielded === undefined || yielded.taxiStopped) return 0;

    const result = sink.issueCommand({ type: 'STOP_TAXI', aircraftId: decision.yieldAircraftId });
    if (result.accepted) {
      this.held = {
        aircraftId: decision.yieldAircraftId,
        pairKey: [conflict.aircraft1, conflict.aircraft2].sort().join('>'),
      };
      issued += 1;
    }

    return issued;
  }

  /** Forget all holds, e.g. when a scenario is reloaded. */
  reset(): void {
    this.held = null;
  }
}
