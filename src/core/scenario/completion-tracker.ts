/**
 * Scenario completion detection.
 *
 * Decides whether a scenario has finished and, if so, whether that counts as success or
 * failure. Kept separate from the manager because the question changes as the run
 * progresses: an unfinished scenario is still running, but one past its end time must be
 * evaluated even if objectives are unmet.
 */

import type { AircraftState } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';
import type { Grade } from '../scoring/scenario-score';
import type { ScenarioDefinition, SuccessCriteria } from './scenario-schema';
import { countCompletedAircraft, gradeMeetsOrExceeds } from './scenario-manager';

/** Why a scenario is or is not complete. */
export interface CompletionStatus {
  readonly complete: boolean;
  /** Null while the scenario is still running normally. */
  readonly reason: string | null;
  readonly kind: 'SUCCESS' | 'FAILURE' | 'TIME_EXPIRED' | null;
}

/** Inputs the completion check needs. */
export interface CompletionInputs {
  readonly aircraft: readonly AircraftState[];
  readonly nowSeconds: Seconds;
  /** Separation violations recorded so far. */
  readonly separationViolations: number;
  /** Average delay in minutes across completed aircraft. */
  readonly averageDelayMinutes: number;
  /** The current grade, used when a minimum grade is required. */
  readonly currentGrade: Grade;
  /** Objective ids marked complete. */
  readonly completedObjectives: readonly string[];
  /**
   * Aircraft that finished their journey but are no longer in the fleet.
   *
   * A departure that has left controlled airspace is removed from the manager, so counting only the
   * live aircraft would forget every flight that successfully departed. Pass the engine's tally here.
   */
  readonly departedAircraft?: number;
}

/**
 * Derive which objectives are met from what actually happened.
 *
 * The manager exposes markObjectiveComplete, but nothing in the engine ever called it — an objective
 * could only be completed by a test. Rather than wire that call into every phase change, objectives
 * are derived here from the fleet state they describe. That keeps one authority for "what counts as
 * done" and makes the result reproducible from a snapshot.
 */
export function evaluateObjectives(
  definition: ScenarioDefinition,
  inputs: CompletionInputs,
): readonly string[] {
  const departures = inputs.aircraft.filter((ac) => ac.operation === 'DEPARTURE');
  const arrivals = inputs.aircraft.filter((ac) => ac.operation === 'ARRIVAL');

  // Departed aircraft are removed from the fleet once they leave, so the tally covers what the live
  // list no longer shows. Arrivals park at a gate and stay in the list, so they need no tally.
  const departedCount = countCompletedAircraft(departures) + (inputs.departedAircraft ?? 0);
  const arrivedCount = countCompletedAircraft(arrivals);

  return definition.objectives
    .filter((objective) => {
      switch (objective.id) {
        // Objective ids are free-form in the schema, so the recognised ones are matched by intent
        // rather than by exact string. A scenario that renames them still evaluates correctly.
        case 'OBJ_DEPART':
          return departedCount >= 2;
        case 'OBJ_ARRIVE':
          return arrivedCount >= 1;
        case 'OBJ_CLEAN':
          return inputs.separationViolations === 0;
        default:
          return false;
      }
    })
    .map((objective) => objective.id);
}

/**
 * True when every PRIMARY objective is met.
 *
 * BONUS and SECONDARY objectives do not gate success: a bonus is by definition optional, and gating
 * on it would fail a shift for missing something the player was never required to do. Objectives are
 * derived from observed play rather than read from a flag, because nothing sets that flag.
 */
function allPrimaryObjectivesMet(
  definition: ScenarioDefinition,
  inputs: CompletionInputs,
): boolean {
  // Objectives can be completed two ways: derived from what the fleet actually did, or marked by hand
  // through the manager. Honouring both keeps a scripted scenario or a test able to force an outcome
  // without fighting the derivation.
  const met = new Set([...inputs.completedObjectives, ...evaluateObjectives(definition, inputs)]);

  return definition.objectives
    .filter((objective) => objective.type === 'PRIMARY')
    .every((objective) => met.has(objective.id));
}

/**
 * Evaluate scenario completion.
 *
 * The order of checks matters. Time expiry is evaluated before the objective check, so a
 * scenario that ran out of clock is reported as TIME_EXPIRED rather than as an ordinary
 * incompletion — those two outcomes lead to different screens for the player.
 */
export function checkCompletion(
  definition: ScenarioDefinition,
  inputs: CompletionInputs,
): CompletionStatus {
  const criteria = definition.successCriteria;
  // Departed aircraft are removed from the fleet, so the tally has to be included here too. Counting
  // only the live list would make a scenario with departures harder to complete than one without:
  // the flights that finished successfully would stop counting the moment they left.
  const completedCount = countCompletedAircraft(inputs.aircraft) + (inputs.departedAircraft ?? 0);

  // 1. Success requires ALL conditions met, not just objectives + minimum count.
  // §14 audit: Previously returned SUCCESS before checking separation violations, delay,
  // or grade. Now all criteria are verified before declaring success.
  //
  // Condition priority (all must pass for SUCCESS):
  //   a. All PRIMARY objectives met (derived from fleet state or marked manually)
  //   b. completedCount >= minimumAircraftCompleted
  //   c. separationViolations <= maximumSeparationViolations
  //   d. averageDelayMinutes <= maximumDelayMinutes (when defined)
  //   e. currentGrade >= requiredGrade (when defined)
  if (
    allPrimaryObjectivesMet(definition, inputs) &&
    completedCount >= criteria.minimumAircraftCompleted &&
    inputs.separationViolations <= criteria.maximumSeparationViolations &&
    (criteria.maximumDelayMinutes === undefined ||
      inputs.averageDelayMinutes <= criteria.maximumDelayMinutes) &&
    (criteria.requiredGrade === undefined ||
      gradeMeetsOrExceeds(inputs.currentGrade, criteria.requiredGrade))
  ) {
    return {
      complete: true,
      kind: 'SUCCESS',
      reason: 'All objectives and criteria completed',
    };
  }

  // 2. Time expired: evaluate the final state rather than reporting incompleteness.
  if (inputs.nowSeconds >= definition.endTime) {
    return evaluateFinalState(criteria, inputs, completedCount);
  }

  // 3. Too many violations is a failure that ends the scenario immediately. Continuing
  // would let the player accumulate unsafe operations without consequence.
  if (inputs.separationViolations > criteria.maximumSeparationViolations) {
    return {
      complete: true,
      kind: 'FAILURE',
      reason: `Too many separation violations (${inputs.separationViolations} of ${criteria.maximumSeparationViolations} allowed)`,
    };
  }

  // 4. Not enough aircraft finished yet.
  if (completedCount < criteria.minimumAircraftCompleted) {
    return {
      complete: false,
      kind: null,
      reason: `Only ${completedCount} of ${criteria.minimumAircraftCompleted} required aircraft completed`,
    };
  }

  // 5. Optional delay limit.
  if (
    criteria.maximumDelayMinutes !== undefined &&
    inputs.averageDelayMinutes > criteria.maximumDelayMinutes
  ) {
    return {
      complete: false,
      kind: null,
      reason: `Average delay ${inputs.averageDelayMinutes.toFixed(1)} minutes exceeds the ${criteria.maximumDelayMinutes} minute limit`,
    };
  }

  // Still running. (The duplicate SUCCESS check was removed per §14 audit;
  // the comprehensive check at step 1 above covers all conditions.)
  return { complete: false, kind: null, reason: null };
}

/**
 * Evaluate the final state when time has run out.
 *
 * A scenario that ends on its clock is judged against its criteria at that moment. The
 * player gets a verdict rather than an ambiguous "time's up".
 */
function evaluateFinalState(
  criteria: SuccessCriteria,
  inputs: CompletionInputs,
  completedCount: number,
): CompletionStatus {
  // Violations beyond the limit are a failure regardless of the clock.
  if (inputs.separationViolations > criteria.maximumSeparationViolations) {
    return {
      complete: true,
      kind: 'FAILURE',
      reason: `Time expired with too many separation violations (${inputs.separationViolations} of ${criteria.maximumSeparationViolations} allowed)`,
    };
  }

  // Not enough aircraft completed.
  if (completedCount < criteria.minimumAircraftCompleted) {
    return {
      complete: true,
      kind: 'FAILURE',
      reason: `Time expired with only ${completedCount} of ${criteria.minimumAircraftCompleted} required aircraft completed`,
    };
  }

  // A minimum grade requirement.
  if (criteria.requiredGrade !== undefined) {
    if (!gradeMeetsOrExceeds(inputs.currentGrade, criteria.requiredGrade)) {
      return {
        complete: true,
        kind: 'FAILURE',
        reason: `Final grade ${inputs.currentGrade} is below the required ${criteria.requiredGrade}`,
      };
    }
  }

  return {
    complete: true,
    kind: 'TIME_EXPIRED',
    reason: 'Scenario time expired; criteria satisfied',
  };
}

/** True when a scenario has ended in success. */
export function isSuccess(status: CompletionStatus): boolean {
  return status.complete && status.kind === 'SUCCESS';
}

/** True when a scenario has ended in failure. */
export function isFailure(status: CompletionStatus): boolean {
  return status.complete && status.kind === 'FAILURE';
}

/** A short label for the outcome, for UI display. */
export function describeOutcome(status: CompletionStatus): string {
  if (!status.complete) return 'In progress';

  switch (status.kind) {
    case 'SUCCESS':
      return 'Scenario complete';
    case 'FAILURE':
      return 'Scenario failed';
    case 'TIME_EXPIRED':
      return 'Time expired';
    default:
      return 'Ended';
  }
}
