/**
 * Physics invariant checker: detects violations of fundamental physics constraints
 * after each simulation step. Records violations without forcing coordinate correction.
 *
 * Per spec section 3, this is detection-only: the checker observes and reports but does not
 * modify aircraft state. Violations indicate bugs in flight model, approach guidance, or
 * phase transition logic that should be fixed at the root cause.
 */

import type { AircraftState } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';

/** A recorded violation with full context for debugging. */
export interface PhysicsViolation {
  readonly aircraftId: string;
  readonly callsign: string;
  readonly atSeconds: Seconds;
  readonly tickCount: number;
  readonly seed: number;
  readonly previousState: {
    readonly x: number;
    readonly y: number;
    readonly altitude: number;
    readonly heading: number;
    readonly speed: number;
    readonly phase: string;
  };
  readonly currentState: {
    readonly x: number;
    readonly y: number;
    readonly altitude: number;
    readonly heading: number;
    readonly speed: number;
    readonly phase: string;
  };
  readonly violationType:
    | 'TELEPORTATION'
    | 'EXCESSIVE_SPEED_CHANGE'
    | 'EXCESSIVE_ALTITUDE_CHANGE'
    | 'EXCESSIVE_HEADING_CHANGE'
    | 'NAN_POSITION'
    | 'NAN_ALTITUDE'
    | 'NAN_HEADING'
    | 'NAN_SPEED'
    | 'MIDAIR_STOP';
  readonly description: string;
}

/** Options for the invariant checker. */
export interface PhysicsInvariantCheckerOptions {
  readonly seed: number;
  /** Maximum allowed position change per tick in metres. Default: 12m (~360kt at 60Hz). */
  readonly maxPositionChangeM?: number;
  /** Maximum allowed altitude change per tick in feet. Default: 60ft (3000fpm / 60 * safety). */
  readonly maxAltitudeChangeFT?: number;
  /** Maximum allowed heading change per tick in degrees. Default: 5 deg (standard rate + margin). */
  readonly maxHeadingChangeDeg?: number;
  /** Maximum allowed speed change per tick in knots. Default: 1kt (20kt/s acceleration margin). */
  readonly maxSpeedChangeKT?: number;
}

/** Tracks previous states and detects physics violations between ticks. */
export class PhysicsInvariantChecker {
  private readonly options: Required<PhysicsInvariantCheckerOptions>;
  private readonly previousStates = new Map<string, AircraftState>();
  private readonly violations: PhysicsViolation[] = [];
  private tickCount = 0;

  constructor(options: PhysicsInvariantCheckerOptions) {
    this.options = {
      maxPositionChangeM: options.maxPositionChangeM ?? 12,
      maxAltitudeChangeFT: options.maxAltitudeChangeFT ?? 60,
      maxHeadingChangeDeg: options.maxHeadingChangeDeg ?? 5,
      maxSpeedChangeKT: options.maxSpeedChangeKT ?? 1,
      ...options,
    };
  }

  /** Check all aircraft after a simulation step. Records violations without modifying state. */
  check(aircraft: readonly AircraftState[], atSeconds: Seconds): void {
    this.tickCount++;

    for (const ac of aircraft) {
      const prev = this.previousStates.get(ac.id);

      if (prev !== undefined) {
        this.checkTransition(prev, ac, atSeconds);
      }

      // Store current state for next tick comparison.
      this.previousStates.set(ac.id, { ...ac });
    }
  }

  /** Remove an aircraft from tracking (e.g., when it despawns). */
  remove(aircraftId: string): void {
    this.previousStates.delete(aircraftId);
  }

  /** Get all recorded violations. */
  getViolations(): readonly PhysicsViolation[] {
    return [...this.violations];
  }

  /** Clear all recorded violations and reset tick counter. */
  reset(): void {
    this.violations.length = 0;
    this.previousStates.clear();
    this.tickCount = 0;
  }

  private checkTransition(prev: AircraftState, curr: AircraftState, atSeconds: Seconds): void {
    // NaN / Infinity checks first (most fundamental).
    if (!Number.isFinite(curr.position.x) || !Number.isFinite(curr.position.y)) {
      this.recordViolation(prev, curr, atSeconds, 'NAN_POSITION', `Position is not finite`);
      return;
    }
    if (!Number.isFinite(curr.altitude)) {
      this.recordViolation(prev, curr, atSeconds, 'NAN_ALTITUDE', `Altitude is not finite`);
      return;
    }
    if (!Number.isFinite(curr.heading)) {
      this.recordViolation(prev, curr, atSeconds, 'NAN_HEADING', `Heading is not finite`);
      return;
    }
    if (!Number.isFinite(curr.speed)) {
      this.recordViolation(prev, curr, atSeconds, 'NAN_SPEED', `Speed is not finite`);
      return;
    }

    // Position change (teleportation detection).
    const posChange = Math.hypot(
      curr.position.x - prev.position.x,
      curr.position.y - prev.position.y,
    );
    if (posChange > this.options.maxPositionChangeM) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'TELEPORTATION',
        `Moved ${posChange.toFixed(1)}m in one tick (limit: ${this.options.maxPositionChangeM}m)`,
      );
    }

    // Altitude change.
    const altChange = Math.abs(curr.altitude - prev.altitude);
    if (altChange > this.options.maxAltitudeChangeFT) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_ALTITUDE_CHANGE',
        `Altitude changed ${altChange.toFixed(0)}ft in one tick (limit: ${this.options.maxAltitudeChangeFT}ft)`,
      );
    }

    // Heading change (handle wrap-around).
    let hdgDiff = Math.abs(curr.heading - prev.heading);
    if (hdgDiff > 180) hdgDiff = 360 - hdgDiff;
    if (hdgDiff > this.options.maxHeadingChangeDeg) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_HEADING_CHANGE',
        `Heading changed ${hdgDiff.toFixed(1)} deg in one tick (limit: ${this.options.maxHeadingChangeDeg} deg)`,
      );
    }

    // Speed change. Allow larger changes during LANDING_ROLL -> TAXI_IN transition
    // because the stop-pin creates a legitimate discontinuity when the aircraft
    // crosses the isStopped threshold and gets pinned to 0 in one tick.
    const isLandingRollToTaxiIn = prev.phase === 'LANDING_ROLL' && curr.phase === 'TAXI_IN';
    const speedLimit = isLandingRollToTaxiIn ? 10 : this.options.maxSpeedChangeKT;
    const spdChange = Math.abs(curr.speed - prev.speed);
    if (spdChange > speedLimit) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_SPEED_CHANGE',
        `Speed changed ${spdChange.toFixed(1)}kt in one tick (limit: ${speedLimit}kt)`,
      );
    }

    // Mid-air stop detection: in flight phases, speed should not be zero.
    const isInFlight = [
      'INITIAL_CLIMB',
      'EN_ROUTE_DEPARTURE',
      'EN_ROUTE_ARRIVAL',
      'DESCENT',
      'APPROACH',
      'FINAL_APPROACH',
      'GO_AROUND',
    ].includes(curr.phase);

    if (isInFlight && curr.speed === 0 && prev.speed > 0) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'MIDAIR_STOP',
        `Aircraft stopped in mid-air during phase ${curr.phase}`,
      );
    }
  }

  private recordViolation(
    prev: AircraftState,
    curr: AircraftState,
    atSeconds: Seconds,
    type: PhysicsViolation['violationType'],
    description: string,
  ): void {
    this.violations.push({
      aircraftId: curr.id,
      callsign: curr.callsign,
      atSeconds,
      tickCount: this.tickCount,
      seed: this.options.seed,
      previousState: {
        x: prev.position.x,
        y: prev.position.y,
        altitude: prev.altitude,
        heading: prev.heading,
        speed: prev.speed,
        phase: prev.phase,
      },
      currentState: {
        x: curr.position.x,
        y: curr.position.y,
        altitude: curr.altitude,
        heading: curr.heading,
        speed: curr.speed,
        phase: curr.phase,
      },
      violationType: type,
      description,
    });
  }
}
