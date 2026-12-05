/**
 * Scoring: safety, punctuality, efficiency and procedure.
 *
 * Scores are computed from an event log rather than mutated incrementally, so a
 * replay produces the same score as the original run and a partial scenario can be
 * re-scored without side effects.
 *
 * All numbers come from docs/SCORING_SPEC.md. Where the spec gives a table, the
 * table is the source of truth and is asserted in tests.
 */

import type { AircraftId } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';

/** Severity of a scored event. */
export type ScoredEventType =
  'SEPARATION_VIOLATION' | 'RUNWAY_INCURSION' | 'GO_AROUND' | 'DELAY' | 'EFFICIENCY_BONUS';

/** A single scored incident. */
export interface ScoredEvent {
  readonly atSeconds: Seconds;
  readonly type: ScoredEventType;
  readonly aircraftId?: AircraftId;
  /** Positive or negative impact on the score. */
  readonly points: number;
  readonly description: string;
}

/** One scoring component. */
export interface ScoreComponent {
  readonly rawScore: number;
  readonly weightedScore: number;
  readonly maxPossible: number;
  readonly details: readonly string[];
}

/** Statistics summarising a scenario. */
export interface ScenarioStatistics {
  readonly aircraftHandled: number;
  readonly departuresCompleted: number;
  readonly arrivalsCompleted: number;
  readonly goAroundsIssued: number;
  readonly separationViolations: number;
  readonly runwayIncursions: number;
  readonly averageDelayMinutes: number;
  readonly maxDelayMinutes: number;
  readonly totalHoldingTimeMinutes: number;
}

/** The complete scenario score. */
export interface ScenarioScore {
  readonly overall: number;
  readonly grade: Grade;
  readonly components: {
    readonly safety: ScoreComponent;
    readonly punctuality: ScoreComponent;
    readonly efficiency: ScoreComponent;
    readonly procedure: ScoreComponent;
  };
  readonly statistics: ScenarioStatistics;
  readonly events: readonly ScoredEvent[];
}

/** Letter grade. */
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D' | 'F';

// ---------------------------------------------------------------------------
// Penalties (docs/SCORING_SPEC.md §3.1)
// ---------------------------------------------------------------------------

/** Penalty for a runway incursion. */
export const RUNWAY_INCURSION_PENALTY = -200;

/** Base penalty for a separation violation. */
export const SEPARATION_VIOLATION_PENALTY = -100;

/** Extra penalty when lateral distance is under 1.5 NM. */
export const CLOSE_LATERAL_EXTRA_PENALTY = -50;

/** Extra penalty when vertical distance is under 500 ft. */
export const CLOSE_VERTICAL_EXTRA_PENALTY = -30;

/** Credit for correcting a violation within 30 seconds. */
export const QUICK_CORRECTION_CREDIT = 30;

/** Penalty for ignoring a near-miss warning. */
export const IGNORED_WARNING_PENALTY = -50;

// ---------------------------------------------------------------------------
// Delay penalties (docs/SCORING_SPEC.md §5.2)
// ---------------------------------------------------------------------------

/** Bonus for arriving within two minutes of schedule. */
export const ON_TIME_BONUS = 10;

/** Penalty for a moderate delay. */
export const MODERATE_DELAY_PENALTY = -20;

/** Penalty for a severe delay. */
export const SEVERE_DELAY_PENALTY = -40;

/** Delay at or below which an aircraft counts as on time, seconds. */
export const ON_TIME_THRESHOLD_SECONDS = 120;

// ---------------------------------------------------------------------------
// Weights (docs/SCORING_SPEC.md §7.3)
// ---------------------------------------------------------------------------

/** Weight applied to the safety component. */
export const SAFETY_WEIGHT = 0.5;

/** Weight applied to the punctuality component. */
export const PUNCTUALITY_WEIGHT = 0.25;

/** Weight applied to the efficiency component. */
export const EFFICIENCY_WEIGHT = 0.15;

/** Weight applied to the procedure component. */
export const PROCEDURE_WEIGHT = 0.1;

// ---------------------------------------------------------------------------

/** An aircraft's schedule and what actually happened. */
export interface AircraftSchedule {
  readonly aircraftId: AircraftId;
  readonly callsign: string;
  readonly scheduledDeparture: Seconds;
  readonly scheduledArrival: Seconds;
  readonly actualDeparture?: Seconds;
  readonly actualArrival?: Seconds;
}

/** Efficiency metrics accumulated during a scenario. */
export interface EfficiencyMetrics {
  /** Total seconds spent holding. */
  readonly totalHoldingSeconds: number;
  /** Number of go-arounds issued. */
  readonly goArounds: number;
  /** Number of aircraft that deviated from their assigned route. */
  readonly routeDeviations: number;
}

/**
 * Penalty for a separation violation, adjusted by how close the call was.
 *
 * A violation that happened at 1 NM laterally and 300 ft vertically is far worse
 * than one at 2.9 NM and 950 ft, even though both are technically violations.
 */
export function calculateSeparationPenalty(
  lateralDistanceNM: number,
  verticalDistanceFT: number,
  correctedWithinSeconds: number | null = null,
): number {
  let penalty = SEPARATION_VIOLATION_PENALTY;

  if (lateralDistanceNM < 1.5) penalty += CLOSE_LATERAL_EXTRA_PENALTY;
  if (verticalDistanceFT < 500) penalty += CLOSE_VERTICAL_EXTRA_PENALTY;

  // Partial credit for a quick correction, capped so it cannot offset the base.
  if (correctedWithinSeconds !== null && correctedWithinSeconds < 30) {
    penalty += QUICK_CORRECTION_CREDIT;
  }

  return penalty;
}

/** Penalty or bonus for one aircraft's delay. */
export function calculateDelayPenalty(delaySeconds: number): number {
  const delayMinutes = delaySeconds / 60;

  if (Math.abs(delayMinutes) <= 2) return ON_TIME_BONUS;
  if (delayMinutes <= 5) return 0;
  if (delayMinutes <= 10) return MODERATE_DELAY_PENALTY;
  return SEVERE_DELAY_PENALTY;
}

/**
 * Delay for one aircraft in seconds, or null when not yet completed.
 *
 * Only the legs that actually happened contribute. Treating a missing leg as zero
 * delay would let an early departure be masked by an unrecorded arrival, so each
 * leg is measured independently and the worst observed one is reported.
 */
export function calculateDelay(schedule: AircraftSchedule): number | null {
  const { actualDeparture, actualArrival } = schedule;

  if (actualDeparture === undefined && actualArrival === undefined) return null;

  const delays: number[] = [];

  if (actualDeparture !== undefined) {
    delays.push(actualDeparture - schedule.scheduledDeparture);
  }
  if (actualArrival !== undefined) {
    delays.push(actualArrival - schedule.scheduledArrival);
  }

  // The worst of the legs that happened: an aircraft that departs on time but
  // arrives late is late.
  return Math.max(...delays);
}

/** Percentage of completed aircraft within the on-time window. */
export function calculateOnTimeRate(schedules: readonly AircraftSchedule[]): number {
  const completed = schedules.filter(
    (s) => s.actualDeparture !== undefined || s.actualArrival !== undefined,
  );

  if (completed.length === 0) return 0;

  const onTime = completed.filter((s) => {
    const delay = calculateDelay(s);
    return delay !== null && Math.abs(delay) <= ON_TIME_THRESHOLD_SECONDS;
  }).length;

  return (onTime / completed.length) * 100;
}

/** Average delay in minutes across completed aircraft. */
export function calculateAverageDelayMinutes(schedules: readonly AircraftSchedule[]): number {
  const delays = schedules.map((s) => calculateDelay(s)).filter((d): d is number => d !== null);

  if (delays.length === 0) return 0;

  const total = delays.reduce((sum, d) => sum + Math.max(0, d), 0);
  return total / delays.length / 60;
}

/** Maximum delay in minutes across completed aircraft. */
export function calculateMaxDelayMinutes(schedules: readonly AircraftSchedule[]): number {
  const delays = schedules.map((s) => calculateDelay(s)).filter((d): d is number => d !== null);

  if (delays.length === 0) return 0;

  return Math.max(...delays.map((d) => Math.max(0, d))) / 60;
}

/** Letter grade for an overall score. */
export function calculateGrade(overallScore: number): Grade {
  if (overallScore >= 95) return 'S';
  if (overallScore >= 85) return 'A';
  if (overallScore >= 75) return 'B';
  if (overallScore >= 65) return 'C';
  if (overallScore >= 50) return 'D';
  return 'F';
}

/** Weighted overall score from the four components. */
export function calculateOverallScore(components: {
  safety: number;
  punctuality: number;
  efficiency: number;
  procedure: number;
}): number {
  const weighted =
    components.safety * SAFETY_WEIGHT +
    components.punctuality * PUNCTUALITY_WEIGHT +
    components.efficiency * EFFICIENCY_WEIGHT +
    components.procedure * PROCEDURE_WEIGHT;

  return Math.round(Math.max(0, Math.min(100, weighted)));
}

/** Safety score: start at 100 and subtract event penalties. */
export function normalizeSafetyScore(events: readonly ScoredEvent[]): number {
  let score = 100;

  for (const event of events) {
    if (event.type === 'SEPARATION_VIOLATION' || event.type === 'RUNWAY_INCURSION') {
      score += event.points;
    }
  }

  return Math.max(0, score);
}

/** Punctuality score: on-time rate blended with average delay. */
export function normalizePunctualityScore(schedules: readonly AircraftSchedule[]): number {
  const completed = schedules.filter(
    (s) => s.actualDeparture !== undefined || s.actualArrival !== undefined,
  );

  // Nothing measured yet: no evidence of poor punctuality either way. Blending "0%
  // on time" with "0 minutes delay" would report 50, reading as a mediocre
  // performance for a scenario that has not started.
  if (completed.length === 0) return 100;

  const onTimeRate = calculateOnTimeRate(schedules);
  const avgDelay = calculateAverageDelayMinutes(schedules);

  // Two points off per minute of average delay, floored at zero.
  const delayComponent = Math.max(0, 100 - avgDelay * 2);

  return (onTimeRate + delayComponent) / 2;
}

/** Efficiency score: penalise holding time and go-arounds. */
export function normalizeEfficiencyScore(metrics: EfficiencyMetrics): number {
  let score = 100;

  // One point per thirty seconds of holding, capped at fifty points total.
  const holdingPenalty = Math.min(50, Math.floor(metrics.totalHoldingSeconds / 30));
  score -= holdingPenalty;

  // Go-arounds cost five points each; they are usually the right call but they
  // still represent lost throughput.
  score -= metrics.goArounds * 5;

  // Route deviations cost three points each.
  score -= metrics.routeDeviations * 3;

  return Math.max(0, score);
}

/** Procedure score: starts perfect and is reduced by procedural errors. */
export function normalizeProcedureScore(events: readonly ScoredEvent[]): number {
  // Procedure errors are events that are not safety or efficiency related.
  const proceduralEvents = events.filter((e) => e.type === 'DELAY' && e.points < 0);

  return Math.max(0, 100 - proceduralEvents.length * 5);
}

/** Inputs needed to compute a scenario score. */
export interface ScoreInputs {
  readonly events: readonly ScoredEvent[];
  readonly schedules: readonly AircraftSchedule[];
  readonly efficiency: EfficiencyMetrics;
  readonly aircraftHandled: number;
  readonly departuresCompleted: number;
  readonly arrivalsCompleted: number;
}

/** Compute the full scenario score. */
export function computeScenarioScore(inputs: ScoreInputs): ScenarioScore {
  const safety = normalizeSafetyScore(inputs.events);
  const punctuality = normalizePunctualityScore(inputs.schedules);
  const efficiency = normalizeEfficiencyScore(inputs.efficiency);
  const procedure = normalizeProcedureScore(inputs.events);

  const overall = calculateOverallScore({ safety, punctuality, efficiency, procedure });

  return {
    overall,
    grade: calculateGrade(overall),
    components: {
      safety: makeComponent(safety, SAFETY_WEIGHT, describeSafety(inputs.events)),
      punctuality: makeComponent(
        punctuality,
        PUNCTUALITY_WEIGHT,
        describePunctuality(inputs.schedules),
      ),
      efficiency: makeComponent(
        efficiency,
        EFFICIENCY_WEIGHT,
        describeEfficiency(inputs.efficiency),
      ),
      procedure: makeComponent(procedure, PROCEDURE_WEIGHT, describeProcedure(procedure)),
    },
    statistics: {
      aircraftHandled: inputs.aircraftHandled,
      departuresCompleted: inputs.departuresCompleted,
      arrivalsCompleted: inputs.arrivalsCompleted,
      goAroundsIssued: inputs.efficiency.goArounds,
      separationViolations: inputs.events.filter((e) => e.type === 'SEPARATION_VIOLATION').length,
      runwayIncursions: inputs.events.filter((e) => e.type === 'RUNWAY_INCURSION').length,
      averageDelayMinutes: calculateAverageDelayMinutes(inputs.schedules),
      maxDelayMinutes: calculateMaxDelayMinutes(inputs.schedules),
      totalHoldingTimeMinutes: inputs.efficiency.totalHoldingSeconds / 60,
    },
    events: [...inputs.events],
  };
}

/** Build a score component with its weight applied. */
function makeComponent(score: number, weight: number, details: readonly string[]): ScoreComponent {
  return {
    rawScore: score,
    weightedScore: score * weight,
    maxPossible: 100,
    details,
  };
}

/** Human-readable safety summary. */
function describeSafety(events: readonly ScoredEvent[]): readonly string[] {
  const violations = events.filter((e) => e.type === 'SEPARATION_VIOLATION').length;
  const incursions = events.filter((e) => e.type === 'RUNWAY_INCURSION').length;

  if (violations === 0 && incursions === 0) {
    return ['Zero separation violations', 'Zero runway incursions'];
  }

  const details: string[] = [];
  if (violations > 0) details.push(`${violations} separation violation(s)`);
  if (incursions > 0) details.push(`${incursions} runway incursion(s)`);
  return details;
}

/** Human-readable punctuality summary. */
function describePunctuality(schedules: readonly AircraftSchedule[]): readonly string[] {
  const rate = calculateOnTimeRate(schedules);
  const avg = calculateAverageDelayMinutes(schedules);
  const completed = schedules.filter(
    (s) => s.actualDeparture !== undefined || s.actualArrival !== undefined,
  ).length;

  return [
    `On-time rate: ${Math.round(rate)}% (${completed} aircraft)`,
    `Average delay: ${avg.toFixed(1)} minutes`,
  ];
}

/** Human-readable efficiency summary. */
function describeEfficiency(metrics: EfficiencyMetrics): readonly string[] {
  return [
    `Total holding time: ${(metrics.totalHoldingSeconds / 60).toFixed(1)} minutes`,
    `Go-arounds: ${metrics.goArounds}`,
    `Route deviations: ${metrics.routeDeviations}`,
  ];
}

/** Human-readable procedure summary. */
function describeProcedure(score: number): readonly string[] {
  return [`Procedure compliance: ${Math.round(score)}%`];
}

/** An empty score, for a scenario that has not run. */
export function emptyScore(): ScenarioScore {
  return computeScenarioScore({
    events: [],
    schedules: [],
    efficiency: { totalHoldingSeconds: 0, goArounds: 0, routeDeviations: 0 },
    aircraftHandled: 0,
    departuresCompleted: 0,
    arrivalsCompleted: 0,
  });
}
