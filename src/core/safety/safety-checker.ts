/**
 * Safety checker: separation enforcement and conflict reporting.
 *
 * The rule is the standard one — aircraft are positively separated when they have
 * either sufficient lateral **or** sufficient vertical separation. Violating both
 * at once is a loss of separation; approaching either minimum is a warning.
 *
 * Checks run on a fixed cadence rather than every tick. That is a deliberate
 * trade: the pairwise scan is O(n²), and at 60 Hz with ten aircraft it is cheap
 * but not free. Checking every six ticks keeps the cost bounded while remaining
 * far finer than any player could react to.
 */

import type { AircraftId, AircraftState } from '../domain/aircraft-types';
import { isGroundPhase, isTerminalPhase } from '../domain/aircraft-types';
import { distance } from '../math/vector2d';
import {
  SEPARATION_LATERAL_1_5NM,
  SEPARATION_LATERAL_3NM,
  metersToNM,
  nauticalMiles,
} from '../units/distance';
import type { Seconds } from '../units/time';
import type { RunwayConflict } from '../airport/runway-controller';

/**
 * Minimum lateral separation between airborne aircraft, nautical miles.
 * Mirrors SEPARATION_LATERAL_3NM from the units layer; asserted equal in tests so
 * the two cannot drift apart.
 */
export const MIN_LATERAL_SEPARATION_NM: number = SEPARATION_LATERAL_3NM;

/** Minimum lateral separation in metres (3 NM × 1852). */
export const MIN_LATERAL_SEPARATION_METERS = MIN_LATERAL_SEPARATION_NM * 1852;

/** Minimum vertical separation, feet. */
export const MIN_VERTICAL_SEPARATION_FT = 1000;

/** How often the pairwise scan runs, in ticks (6 ticks = 0.1 s at 60 Hz). */
export const CHECK_INTERVAL_TICKS = 6;

/** Lateral distance below which a violation is severe, nautical miles. */
export const SEVERE_LATERAL_NM = 1.5;

/** Vertical distance below which a violation is severe, feet. */
export const SEVERE_VERTICAL_FT = 500;

/** Lateral distance above which a narrowing gap is still only a warning, NM. */
export const WARNING_LATERAL_NM = 3.0;

/** Ground aircraft closer than this (metres) on the same taxiway segment conflict. */
export const GROUND_CONFLICT_DISTANCE_METERS = 150;

/** Ground aircraft closer than this are in severe conflict. */
export const GROUND_CONFLICT_SEVERE_METERS = 60;

/** A detected separation problem. */
export interface SeparationViolation {
  readonly type: 'SEPARATION_VIOLATION';
  readonly aircraft1: AircraftId;
  readonly aircraft2: AircraftId;
  readonly lateralDistanceNM: number;
  readonly verticalDistanceFT: number;
  readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
  readonly atSeconds: Seconds;
}

/** A separation gap that is narrowing but not yet violated. */
export interface SeparationWarning {
  readonly type: 'SEPARATION_WARNING';
  readonly aircraft1: AircraftId;
  readonly aircraft2: AircraftId;
  readonly lateralDistanceNM: number;
  readonly verticalDistanceFT: number;
  readonly atSeconds: Seconds;
}

/** Everything the checker reports in one pass. */
/** Two ground aircraft occupying the same taxiway segment too closely. */
export interface GroundConflict {
  readonly type: 'GROUND_CONFLICT';
  readonly aircraft1: AircraftId;
  readonly aircraft2: AircraftId;
  readonly distanceMeters: number;
  readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
  readonly atSeconds: Seconds;
}

export type SafetyFinding =
  SeparationViolation | SeparationWarning | RunwayConflict | GroundConflict;

/** Checker options. */
export interface SafetyCheckerOptions {
  /** Report a warning when only one separation criterion is close to its minimum. */
  readonly emitWarnings?: boolean;
}

/**
 * Evaluates separation between all pairs of relevant aircraft.
 *
 * The checker holds no authority: it reports findings and lets the engine decide
 * what to do. That separation matters because a checker that could silently move
 * aircraft would make the simulation impossible to reason about.
 */
export class SafetyChecker {
  private tickCounter = 0;
  private readonly emitWarnings: boolean;

  /** Findings from the most recent check, for tests and the UI. */
  private lastFindings: SafetyFinding[] = [];

  constructor(options: SafetyCheckerOptions = {}) {
    this.emitWarnings = options.emitWarnings ?? true;
  }

  /** Findings from the most recent pass. */
  get findings(): readonly SafetyFinding[] {
    return this.lastFindings;
  }

  /** True when a loss of separation was detected in the most recent pass. */
  get hasViolation(): boolean {
    return this.lastFindings.some((f) => f.type === 'SEPARATION_VIOLATION');
  }

  /**
   * Run one check pass. Returns false when the cadence says to skip, so callers
   * can tell "checked and clear" from "not checked yet".
   */
  checkAll(
    aircraft: readonly AircraftState[],
    now: Seconds,
    runwayConflicts: readonly RunwayConflict[] = [],
  ): boolean {
    this.tickCounter++;

    // Always carry forward runway conflicts; they are cheap and time-critical.
    const carriedConflicts = [...runwayConflicts];

    if (this.tickCounter % CHECK_INTERVAL_TICKS !== 0) {
      this.lastFindings = carriedConflicts;
      return false;
    }

    const relevant = aircraft.filter((ac) => isRelevantForSeparation(ac));
    const findings: SafetyFinding[] = [...carriedConflicts];

    // Pairwise scan. O(n²) is fine for the tens of aircraft a scenario contains.
    for (let i = 0; i < relevant.length; i++) {
      for (let j = i + 1; j < relevant.length; j++) {
        const finding = this.checkPair(relevant[i]!, relevant[j]!, now);
        if (finding) findings.push(finding);
      }
    }

    // Ground scan: two aircraft on the same taxiway segment too closely is a conflict the player
    // must resolve by holding one or re-routing. Airborne separation does not cover this.
    const grounded = aircraft.filter((ac) => isGroundPhase(ac.phase));
    for (let i = 0; i < grounded.length; i++) {
      for (let j = i + 1; j < grounded.length; j++) {
        const finding = this.checkGroundPair(grounded[i]!, grounded[j]!, now);
        if (finding) findings.push(finding);
      }
    }

    this.lastFindings = findings;
    return true;
  }

  /**
   * Evaluate one ground pair. Returns null when the pair is far enough apart or on different
   * taxiway segments.
   */
  private checkGroundPair(a: AircraftState, b: AircraftState, now: Seconds): GroundConflict | null {
    const distanceM = distance(a.position, b.position);
    if (distanceM > GROUND_CONFLICT_DISTANCE_METERS) return null;

    // An aircraft holding at a hold-short point is stationary by instruction; it does not conflict
    // with another aircraft passing on a parallel taxiway more than a runway width away.
    const lateralOk = Math.abs(a.position.y - b.position.y) > 60;
    if (lateralOk) return null;

    const severity: GroundConflict['severity'] =
      distanceM < GROUND_CONFLICT_SEVERE_METERS ? 'SEVERE' : 'MODERATE';

    return {
      type: 'GROUND_CONFLICT',
      aircraft1: a.id,
      aircraft2: b.id,
      distanceMeters: distanceM,
      severity,
      atSeconds: now,
    };
  }

  /** Evaluate one pair. Returns null when the pair is adequately separated. */
  private checkPair(
    a: AircraftState,
    b: AircraftState,
    now: Seconds,
  ): SeparationViolation | SeparationWarning | null {
    const lateralMeters = distance(a.position, b.position);
    const verticalFeet = Math.abs(a.altitude - b.altitude);

    const lateralNM: number = metersToNM(lateralMeters);

    const lateralViolation = lateralMeters < MIN_LATERAL_SEPARATION_METERS;
    const verticalViolation = verticalFeet < MIN_VERTICAL_SEPARATION_FT;

    // Both criteria violated: a genuine loss of separation.
    if (lateralViolation && verticalViolation) {
      return {
        type: 'SEPARATION_VIOLATION',
        aircraft1: a.id,
        aircraft2: b.id,
        lateralDistanceNM: lateralNM,
        verticalDistanceFT: verticalFeet,
        severity: classifySeverity(lateralNM, verticalFeet),
        atSeconds: now,
      };
    }

    // One criterion met: separated, but worth flagging if the other is close.
    if (!this.emitWarnings) return null;

    const lateralClose = lateralNM < WARNING_LATERAL_NM * 1.5;
    const verticalClose = verticalFeet < MIN_VERTICAL_SEPARATION_FT * 1.5;

    if (lateralClose && verticalClose) {
      return {
        type: 'SEPARATION_WARNING',
        aircraft1: a.id,
        aircraft2: b.id,
        lateralDistanceNM: lateralNM,
        verticalDistanceFT: verticalFeet,
        atSeconds: now,
      };
    }

    return null;
  }

  /** Reset counters and findings. Used when restarting a scenario. */
  reset(): void {
    this.tickCounter = 0;
    this.lastFindings = [];
  }
}

/**
 * True when an aircraft participates in separation checks.
 *
 * Ground aircraft are exempt from airborne separation minima — they follow taxiway
 * rules instead, which the runway controller covers. Terminal aircraft have left
 * the scenario and cannot conflict with anything.
 */
export function isRelevantForSeparation(aircraft: AircraftState): boolean {
  if (isTerminalPhase(aircraft.phase)) return false;
  // An aircraft still on the ground is not a separation risk to another airborne one.
  if (isGroundPhase(aircraft.phase)) return false;
  return true;
}

/** Classify how bad a loss of separation is. */
export function classifySeverity(
  lateralNM: number,
  verticalFeet: number,
): 'SEVERE' | 'MODERATE' | 'MINOR' {
  if (lateralNM < SEVERE_LATERAL_NM && verticalFeet < SEVERE_VERTICAL_FT) return 'SEVERE';
  if (lateralNM < 2.5 && verticalFeet < 800) return 'MODERATE';
  return 'MINOR';
}

/** True when two aircraft are positively separated by either criterion. */
export function isPositivelySeparated(a: AircraftState, b: AircraftState): boolean {
  const lateralMeters = distance(a.position, b.position);
  const verticalFeet = Math.abs(a.altitude - b.altitude);

  return (
    lateralMeters >= MIN_LATERAL_SEPARATION_METERS || verticalFeet >= MIN_VERTICAL_SEPARATION_FT
  );
}

/** Lateral separation between two aircraft in nautical miles. */
export function lateralSeparationNM(a: AircraftState, b: AircraftState): number {
  return metersToNM(distance(a.position, b.position));
}

/** Vertical separation between two aircraft in feet. */
export function verticalSeparationFT(a: AircraftState, b: AircraftState): number {
  return Math.abs(a.altitude - b.altitude);
}

/**
 * Re-exports so callers can express separations and reference the spec constants
 * without importing the units layer separately.
 */
export { nauticalMiles, SEPARATION_LATERAL_3NM, SEPARATION_LATERAL_1_5NM };
