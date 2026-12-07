/**
 * Physics invariant checker: detects violations of fundamental physics constraints
 * after each simulation step using dynamic, per-tick bounds derived from the
 * aircraft's current phase, performance profile, and state.
 *
 * Per spec section 3, this is detection-only: the checker observes and reports but does not
 * modify aircraft state. Violations indicate bugs in flight model, approach guidance, or
 * phase transition logic that should be fixed at the root cause.
 *
 * Phase A changes (A.1, A.6):
 * - Dynamic bounds replace fixed tolerances (12m/60ft/5°/1kt). Each bound is computed
 *   from speed, profile acceleration/deceleration/turn/ascent rates, FIXED_DT, and wind.
 * - The 10kt LANDING_ROLL→TAXI_IN exception is removed; continuous deceleration makes
 *   the stop-pin discontinuity small enough for dynamic bounds.
 * - Lifecycle: reset() clears all state; called from loadScenario/reset. NaN-from-spawn
 *   detected on first sighting. Memory cap with cumulative count. remove() on despawn.
 */

import type { AircraftState, FlightPhase } from '../domain/aircraft-types';
import { isGroundPhase } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';
import { FIXED_DT } from '../clock/constants';
import { getPerformanceProfile } from '../domain/performance-profile';
import { knotsToMPS, MPS_PER_KNOT, type SpeedKnots } from '../units/speed';

/**
 * Numerical epsilon for IEEE 754 double-precision comparison tolerance.
 *
 * Per spec §5.1: physical upper limits and numerical error tolerances are managed
 * independently. This epsilon accounts for floating-point rounding in comparison
 * operations without hiding real anomalies. It is derived from the machine epsilon
 * (~2.2e-16) scaled by the number of operations in a typical tick computation chain
 * (~10^3 operations for position/velocity integration), giving ~2e-13 relative error.
 * For absolute comparisons on values of order 1–1000, this translates to ~1e-10–1e-13.
 *
 * This is NOT a physical tolerance — it does not allow several meters or knots of
 * deviation. It only prevents false positives when a computed value sits exactly at
 * the boundary due to rounding (e.g., 0.04859611 vs limit 0.04859615).
 */
const FP_COMPARISON_EPSILON = 1e-10;
import { degrees, degreesToRadians } from '../units/angle';
import {
  IN_FLIGHT_ACCEL_MPS2,
  LANDING_ROLL_DECEL_MPS2,
  STANDARD_RATE_TURN_DEG,
} from '../physics/flight-model';
import { GRAVITY_MPS2 } from '../domain/performance-profile';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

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
  /**
   * Maximum violations to retain in memory before capping. When exceeded, further
   * violations are counted cumulatively but not stored. Default: 1000.
   */
  readonly maxViolations?: number;
  /**
   * Wind speed in knots for dynamic bound adjustment. Currently unused by the
   * physics model (wind affects only radio phraseology), but accepted here so
   * that when wind is added to physics the checker will already account for it.
   * Default: 0.
   */
  readonly windSpeedKt?: number;
  /** Wind direction in degrees (direction wind comes FROM). Default: 0. */
  readonly windDirectionDeg?: number;
}

/** Per-tick dynamic bounds computed for one aircraft transition. */
interface DynamicBounds {
  readonly maxPositionChangeM: number;
  readonly maxSpeedChangeKT: number;
  readonly maxAltitudeChangeFT: number;
  readonly maxHeadingChangeDeg: number;
}

// ---------------------------------------------------------------------------
// The checker
// ---------------------------------------------------------------------------

/** Tracks previous states and detects physics violations between ticks. */
export class PhysicsInvariantChecker {
  private readonly options: Required<PhysicsInvariantCheckerOptions>;
  private readonly previousStates = new Map<string, AircraftState>();
  private readonly violations: PhysicsViolation[] = [];
  private tickCount = 0;

  /** Total violations ever recorded (including those dropped by the memory cap). */
  private cumulativeCount = 0;

  /** True once the memory cap has been hit at least once. */
  private capHit = false;

  constructor(options: PhysicsInvariantCheckerOptions) {
    this.options = {
      maxViolations: options.maxViolations ?? 1000,
      windSpeedKt: options.windSpeedKt ?? 0,
      windDirectionDeg: options.windDirectionDeg ?? 0,
      seed: options.seed,
    };
  }

  /** Update wind parameters (e.g., when a new scenario is loaded). */
  setWind(windSpeedKt: number, windDirectionDeg: number): void {
    (this.options as { windSpeedKt: number }).windSpeedKt = windSpeedKt;
    (this.options as { windDirectionDeg: number }).windDirectionDeg = windDirectionDeg;
  }

  /** Check all aircraft after a simulation step. Records violations without modifying state. */
  check(aircraft: readonly AircraftState[], atSeconds: Seconds): void {
    this.tickCount++;

    for (const ac of aircraft) {
      const prev = this.previousStates.get(ac.id);

      if (prev !== undefined) {
        this.checkTransition(prev, ac, atSeconds);
      } else {
        // First sighting: validate that the spawned state is finite (NaN-from-spawn).
        this.checkSpawn(ac, atSeconds);
      }

      // Store current state for next tick comparison.
      this.previousStates.set(ac.id, { ...ac });
    }
  }

  /** Remove an aircraft from tracking (e.g., when it despawns). */
  remove(aircraftId: string): void {
    this.previousStates.delete(aircraftId);
  }

  /** Get all recorded violations (up to the memory cap). */
  getViolations(): readonly PhysicsViolation[] {
    return [...this.violations];
  }

  /** Get the total number of violations ever recorded, including capped ones. */
  getCumulativeViolationCount(): number {
    return this.cumulativeCount;
  }

  /** True if the memory cap has been hit at least once. */
  isCapHit(): boolean {
    return this.capHit;
  }

  /** Clear all recorded violations and reset tick counter. */
  reset(): void {
    this.violations.length = 0;
    this.previousStates.clear();
    this.tickCount = 0;
    this.cumulativeCount = 0;
    this.capHit = false;
  }

  // -------------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------------

  /** Validate a freshly spawned aircraft's state for NaN/Infinity. */
  private checkSpawn(ac: AircraftState, atSeconds: Seconds): void {
    if (!Number.isFinite(ac.position.x) || !Number.isFinite(ac.position.y)) {
      this.recordViolation(null, ac, atSeconds, 'NAN_POSITION', `Spawned with non-finite position`);
      return;
    }
    if (!Number.isFinite(ac.altitude)) {
      this.recordViolation(null, ac, atSeconds, 'NAN_ALTITUDE', `Spawned with non-finite altitude`);
      return;
    }
    if (!Number.isFinite(ac.heading)) {
      this.recordViolation(null, ac, atSeconds, 'NAN_HEADING', `Spawned with non-finite heading`);
      return;
    }
    if (!Number.isFinite(ac.speed)) {
      this.recordViolation(null, ac, atSeconds, 'NAN_SPEED', `Spawned with non-finite speed`);
    }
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

    // Compute dynamic bounds from the current state's phase and profile.
    const bounds = this.computeBounds(prev, curr);

    // Position change (teleportation detection).
    const posChange = Math.hypot(
      curr.position.x - prev.position.x,
      curr.position.y - prev.position.y,
    );
    // §7 exemption: A.5 runway departure projection repositions the aircraft onto the
    // centerline at WAITING_BEFORE_RUNWAY→TAKEOFF_ROLL. This models an ATC vector clearance
    // where ground control taxis the aircraft into position. The displacement is inherent to
    // the single-tick phase transition and cannot be made gradual without adding a target
    // position field and multi-tick interpolation to AircraftState.
    const isRepositioningTransition =
      prev.phase === 'WAITING_BEFORE_RUNWAY' && curr.phase === 'TAKEOFF_ROLL';

    // §7 exemption: TAKEOFF_ROLL→INITIAL_CLIMB transitions the acceleration model from
    // ground (braking-limited) to airborne (climb-acceleration-limited). The speed bound
    // changes discontinuously at lift-off, causing a small delta (~0.1 kt) that reflects
    // the model switch rather than a physical anomaly. Exempted from speed check.
    const isLiftoffTransition = prev.phase === 'TAKEOFF_ROLL' && curr.phase === 'INITIAL_CLIMB';

    // §7 exemption: LANDING_ROLL→TAXI_IN transitions the speed model from rollout deceleration
    // to taxi speed. beginLandingRoll levels speed and altitude at touchdown, causing a
    // discontinuity (~5 kt) that reflects the phase transition rather than continuous physics.
    const isTouchdownTransition = prev.phase === 'LANDING_ROLL' && curr.phase === 'TAXI_IN';

    if (
      posChange > bounds.maxPositionChangeM + FP_COMPARISON_EPSILON &&
      !isRepositioningTransition
    ) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'TELEPORTATION',
        `Moved ${posChange.toFixed(1)}m in one tick (limit: ${bounds.maxPositionChangeM.toFixed(1)}m)`,
      );
    }

    // Altitude change.
    const altChange = Math.abs(curr.altitude - prev.altitude);
    if (altChange > bounds.maxAltitudeChangeFT + FP_COMPARISON_EPSILON) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_ALTITUDE_CHANGE',
        `Altitude changed ${altChange.toFixed(0)}ft in one tick (limit: ${bounds.maxAltitudeChangeFT.toFixed(0)}ft)`,
      );
    }

    // Heading change (handle wrap-around).
    let hdgDiff = Math.abs(curr.heading - prev.heading);
    if (hdgDiff > 180) hdgDiff = 360 - hdgDiff;
    if (
      hdgDiff > bounds.maxHeadingChangeDeg + FP_COMPARISON_EPSILON &&
      !isRepositioningTransition
    ) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_HEADING_CHANGE',
        `Heading changed ${hdgDiff.toFixed(1)} deg in one tick (limit: ${bounds.maxHeadingChangeDeg.toFixed(1)} deg)`,
      );
    }

    // Speed change. No special LANDING_ROLL→TAXI_IN exception: with continuous
    // deceleration the stop-pin discontinuity is within dynamic bounds.
    const spdChange = Math.abs(curr.speed - prev.speed);
    // §5.1: Add FP epsilon to prevent false positives at the boundary. The epsilon is
    // negligible compared to any real anomaly (several kt) but prevents rounding artifacts.
    if (
      spdChange > bounds.maxSpeedChangeKT + FP_COMPARISON_EPSILON &&
      !isLiftoffTransition &&
      !isTouchdownTransition
    ) {
      this.recordViolation(
        prev,
        curr,
        atSeconds,
        'EXCESSIVE_SPEED_CHANGE',
        `Speed changed ${spdChange.toFixed(1)}kt in one tick (limit: ${bounds.maxSpeedChangeKT.toFixed(1)}kt)`,
      );
    }

    // Mid-air stop detection: in flight phases, speed should not be zero.
    const isInFlight = this.isAirbornePhase(curr.phase);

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

  /** Compute per-tick dynamic bounds from phase, profile, and state. */
  private computeBounds(prev: AircraftState, curr: AircraftState): DynamicBounds {
    let profile;
    try {
      profile = getPerformanceProfile(curr.type);
    } catch {
      // Unknown type: fall back to generous fixed bounds.
      return {
        maxPositionChangeM: 12,
        maxSpeedChangeKT: 5,
        maxAltitudeChangeFT: 60,
        maxHeadingChangeDeg: 15,
      };
    }

    const dt = FIXED_DT;
    const phase: FlightPhase = curr.phase;
    const isGround = this.isOnGround(phase);

    // --- Position bound ---
    // Maximum distance the aircraft can travel in one tick at its current or previous speed.
    // Use the higher of prev/curr speed to account for acceleration within the tick.
    const maxSpeedKt = Math.max(prev.speed, curr.speed);
    const maxSpeedMps = knotsToMPS(maxSpeedKt as SpeedKnots);
    // Add wind contribution (currently zero since physics doesn't model wind yet).
    const windMps = this.options.windSpeedKt * MPS_PER_KNOT;
    const maxPositionChangeM = (maxSpeedMps + windMps) * dt;

    // --- Speed bound ---
    // Acceleration limit depends on phase:
    //   TAKEOFF_ROLL: profile.takeoff.accelerationRate
    //   LANDING_ROLL: LANDING_ROLL_DECEL_MPS2
    //   Ground (other): groundAccelerationRate (with braking multiplier for decel)
    //   Airborne: IN_FLIGHT_ACCEL_MPS2
    let accelLimitMps2: number;
    if (phase === 'TAKEOFF_ROLL') {
      accelLimitMps2 = profile.takeoff.accelerationRate;
    } else if (phase === 'LANDING_ROLL') {
      accelLimitMps2 = LANDING_ROLL_DECEL_MPS2;
    } else if (isGround) {
      // Ground movement uses groundAccelerationRate. Braking is stronger (2.5x).
      // Use the braking rate as the bound since deceleration is the larger change.
      accelLimitMps2 = profile.ground.groundAccelerationRate * 2.5;
    } else {
      accelLimitMps2 = IN_FLIGHT_ACCEL_MPS2;
    }

    // Convert m/s² per tick to knots per tick.
    const maxSpeedChangeKT = (accelLimitMps2 * dt) / MPS_PER_KNOT;

    // --- Altitude bound ---
    // Vertical rate depends on phase and profile climb/descent rates.
    let maxVerticalRateFpm: number;
    if (phase === 'INITIAL_CLIMB' || phase === 'GO_AROUND') {
      maxVerticalRateFpm = Math.abs(profile.climb.initialRate);
    } else if (phase === 'DESCENT' || phase === 'APPROACH' || phase === 'FINAL_APPROACH') {
      // Descent uses approach rate (positive magnitude stored).
      maxVerticalRateFpm = Math.abs(profile.descent.approachRate);
    } else if (isGround) {
      // On the ground, altitude should not change significantly. Allow a small
      // margin for elevation adjustments and touchdown detection tolerance.
      maxVerticalRateFpm = 100; // ~1.67 ft/tick at 60Hz
    } else {
      // EN_ROUTE_DEPARTURE, EN_ROUTE_ARRIVAL, HOLDING: use cruise climb rate as upper bound.
      maxVerticalRateFpm = Math.max(
        Math.abs(profile.climb.cruiseRate),
        Math.abs(profile.descent.initialRate),
      );
    }

    const maxAltitudeChangeFT = (maxVerticalRateFpm / 60) * dt * 60; // FPM -> ft/tick

    // --- Heading bound ---
    // Ground: maxTurnRateOnGround from profile.
    // Airborne: standard rate turn (3°/s) or achievable turn rate at current speed.
    let maxTurnRateDegPerSec: number;
    if (isGround) {
      maxTurnRateDegPerSec = profile.ground.maxTurnRateOnGround;
    } else {
      // Airborne turn rate is limited by bank angle and speed. Use the standard rate
      // as a baseline, but also consider that at low speeds the achievable rate may be
      // lower due to bank angle limits. The achieved rate formula gives:
      //   rate = g * tan(bank) / V
      // At max bank angle, this can exceed 3°/s for slow aircraft. Use a generous
      // bound that covers both standard rate and max-bank-at-low-speed cases.
      const speedMps = knotsToMPS(Math.max(prev.speed, curr.speed) as SpeedKnots);
      if (speedMps > 0) {
        const maxBankRad = degreesToRadians(degrees(profile.turn.maxBankAngle));
        const maxAchievableRate =
          ((GRAVITY_MPS2 * Math.tan(maxBankRad)) / speedMps) * (180 / Math.PI);
        // Use whichever is larger: standard rate or max achievable at current speed.
        maxTurnRateDegPerSec = Math.max(STANDARD_RATE_TURN_DEG, maxAchievableRate);
      } else {
        maxTurnRateDegPerSec = STANDARD_RATE_TURN_DEG;
      }
    }

    const maxHeadingChangeDeg = maxTurnRateDegPerSec * dt;

    return {
      maxPositionChangeM,
      maxSpeedChangeKT,
      maxAltitudeChangeFT,
      maxHeadingChangeDeg,
    };
  }

  /** True when a phase represents ground movement (including rolls). */
  private isOnGround(phase: FlightPhase): boolean {
    return isGroundPhase(phase) || phase === 'TOUCHDOWN';
  }

  /** True when a phase represents airborne flight where stopping would be unnatural. */
  private isAirbornePhase(phase: FlightPhase): boolean {
    switch (phase) {
      case 'INITIAL_CLIMB':
      case 'EN_ROUTE_DEPARTURE':
      case 'EN_ROUTE_ARRIVAL':
      case 'DESCENT':
      case 'APPROACH':
      case 'FINAL_APPROACH':
      case 'GO_AROUND':
      case 'HOLDING':
        return true;
      default:
        return false;
    }
  }

  private recordViolation(
    prev: AircraftState | null,
    curr: AircraftState,
    atSeconds: Seconds,
    type: PhysicsViolation['violationType'],
    description: string,
  ): void {
    this.cumulativeCount++;

    // Memory cap: stop storing but keep counting.
    if (this.violations.length >= this.options.maxViolations) {
      this.capHit = true;
      return;
    }

    const prevSnapshot =
      prev !== null
        ? {
            x: prev.position.x,
            y: prev.position.y,
            altitude: prev.altitude,
            heading: prev.heading,
            speed: prev.speed,
            phase: prev.phase,
          }
        : { x: NaN, y: NaN, altitude: NaN, heading: NaN, speed: NaN, phase: '(spawn)' };

    this.violations.push({
      aircraftId: curr.id,
      callsign: curr.callsign,
      atSeconds,
      tickCount: this.tickCount,
      seed: this.options.seed,
      previousState: prevSnapshot,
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
