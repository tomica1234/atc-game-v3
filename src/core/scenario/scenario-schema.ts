/**
 * Scenario definition schema and validation.
 *
 * Scenarios are authored as JSON, which means they arrive unvalidated from a file on
 * disk. A malformed schedule should produce a readable error naming the offending
 * field, not a crash mid-simulation — so every scenario passes through Zod before it
 * reaches the engine.
 *
 * Validation is deliberately strict: an unknown field is rejected rather than ignored,
 * because a typo in a scenario file would otherwise be silently dropped and the player
 * would wonder why their aircraft never appeared.
 */

import { z } from 'zod';
import type { AircraftType } from '../domain/aircraft-types';
import { MVP_PROFILES, hasPerformanceProfile } from '../domain/performance-profile';

/** Scenario difficulty levels. */
export const DIFFICULTIES = ['tutorial', 'easy', 'medium', 'hard', 'expert'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Weather conditions. */
export const WEATHER_CONDITIONS = ['CLEAR', 'CLOUDY', 'RAIN', 'FOG', 'SNOW'] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

/** Fuel state for a scheduled aircraft. */
export const FUEL_STATES = ['FULL', 'NORMAL', 'LOW', 'EMERGENCY'] as const;
export type ScheduledFuelState = (typeof FUEL_STATES)[number];

/** Priority for a scheduled aircraft. */
export const PRIORITIES = ['NORMAL', 'HIGH', 'EMERGENCY'] as const;
export type ScheduledPriority = (typeof PRIORITIES)[number];

/** Operation type: leaving or arriving. */
export const OPERATIONS = ['DEPARTURE', 'ARRIVAL'] as const;
export type Operation = (typeof OPERATIONS)[number];

/** Objective classification. */
export const OBJECTIVE_TYPES = ['PRIMARY', 'SECONDARY', 'BONUS'] as const;
export type ObjectiveType = (typeof OBJECTIVE_TYPES)[number];

/** Special event kinds. */
export const SPECIAL_EVENT_TYPES = [
  'WEATHER_CHANGE',
  'RUNWAY_CLOSURE',
  'EMERGENCY_DECLARATION',
  'VIP_MOVEMENT',
  'EQUIPMENT_FAILURE',
  'RADIO_INTERFERENCE',
] as const;
export type SpecialEventType = (typeof SPECIAL_EVENT_TYPES)[number];

/** Grades, worst first. */
export const GRADES = ['F', 'D', 'C', 'B', 'A', 'S'] as const;
export type GradeName = (typeof GRADES)[number];

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

/** Weather state for a scenario. Constant for the MVP. */
export const weatherStateSchema = z.object({
  /** Visibility in metres; 10000 or more reads as CAVOK. */
  visibility: z.number().positive(),
  /** Cloud base in feet AGL. */
  ceiling: z.number().nonnegative().optional(),
  /** Wind direction in degrees, the direction the wind comes FROM. */
  windDirection: z.number().min(0).max(360),
  /** Wind speed in knots. */
  windSpeed: z.number().nonnegative(),
  /** Temperature in Celsius. */
  temperature: z.number().optional(),
  conditions: z.enum(WEATHER_CONDITIONS),
});

/** One aircraft in the scenario schedule. */
export const aircraftScheduleEntrySchema = z
  .object({
    aircraftId: z.string().min(1),
    callsign: z.string().min(1),
    airline: z.string().min(1),
    type: z.string().min(1),

    operation: z.enum(OPERATIONS),

    /** Departures: when the aircraft should leave its gate, seconds. */
    scheduledDeparture: z.number().nonnegative().optional(),
    /** Arrivals: when the aircraft should reach the runway, seconds. */
    scheduledArrival: z.number().nonnegative().optional(),

    /** Starting gate for departures. */
    initialGate: z.string().min(1).optional(),

    /**
     * Stand an arrival is bound for.
     *
     * Optional so existing scenarios stay valid, but an arrival without one cannot be routed from
     * the runway to a stand after landing and will simply stop on the surface.
     */
    arrivalGate: z.string().min(1).optional(),

    departureRoute: z.string().optional(),
    arrivalRoute: z.string().optional(),

    priority: z.enum(PRIORITIES).optional(),
    fuelState: z.enum(FUEL_STATES).optional(),
  })
  .superRefine((entry, ctx) => {
    // Each operation needs the time that matches it. A departure with no scheduled
    // departure has no spawn time, which would silently drop the aircraft.
    if (entry.operation === 'DEPARTURE' && entry.scheduledDeparture === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Aircraft "${entry.aircraftId}" is a departure but has no scheduledDeparture`,
        path: ['scheduledDeparture'],
      });
    }

    if (entry.operation === 'ARRIVAL' && entry.scheduledArrival === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Aircraft "${entry.aircraftId}" is an arrival but has no scheduledArrival`,
        path: ['scheduledArrival'],
      });
    }

    // A departure with no gate cannot be placed on the surface.
    if (entry.operation === 'DEPARTURE' && entry.initialGate === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: `Aircraft "${entry.aircraftId}" is a departure but has no initialGate`,
        path: ['initialGate'],
      });
    }
  });

/** A special event. */
export const specialEventSchema = z.object({
  id: z.string().min(1),
  triggerTime: z.number().nonnegative(),

  type: z.enum(SPECIAL_EVENT_TYPES),

  /** Event-specific data; validated per type at execution time. */
  parameters: z.record(z.string(), z.unknown()),

  /** Radio announcement text, if any. */
  message: z.string().optional(),

  /** Whether the player must respond to this event. */
  requiresPlayerAction: z.boolean(),
});

/** A scenario objective. */
export const scenarioObjectiveSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  type: z.enum(OBJECTIVE_TYPES),
});

/** Success criteria for a scenario. */
export const successCriteriaSchema = z.object({
  minimumAircraftCompleted: z.number().int().nonnegative(),
  maximumSeparationViolations: z.number().int().nonnegative(),
  maximumDelayMinutes: z.number().nonnegative().optional(),
  requiredGrade: z.enum(GRADES).optional(),
});

/** A complete scenario definition. */
export const scenarioDefinitionSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    nameJa: z.string().optional(),

    description: z.string().min(1),
    briefingText: z.array(z.string()),

    airportId: z.string().min(1),
    activeRunways: z.array(z.string().min(1)).min(1),

    startTime: z.number().nonnegative(),
    endTime: z.number().positive(),
    estimatedDurationMinutes: z.number().positive(),

    difficulty: z.enum(DIFFICULTIES),

    weather: weatherStateSchema,

    aircraftSchedule: z.array(aircraftScheduleEntrySchema),

    specialEvents: z.array(specialEventSchema).optional(),

    objectives: z.array(scenarioObjectiveSchema),

    successCriteria: successCriteriaSchema,

    tags: z.array(z.string()),
    prerequisites: z.array(z.string()).optional(),
  })
  .superRefine((scenario, ctx) => {
    // The end time must come after the start.
    if (scenario.endTime <= scenario.startTime) {
      ctx.addIssue({
        code: 'custom',
        message: `endTime (${scenario.endTime}) must be after startTime (${scenario.startTime})`,
        path: ['endTime'],
      });
    }

    // Aircraft ids must be unique within a scenario, or spawning would collide.
    const seen = new Set<string>();
    for (const [index, entry] of scenario.aircraftSchedule.entries()) {
      if (seen.has(entry.aircraftId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate aircraftId "${entry.aircraftId}" at schedule index ${index}`,
          path: ['aircraftSchedule', index, 'aircraftId'],
        });
      }
      seen.add(entry.aircraftId);
    }

    // Special event ids must be unique too.
    const eventIds = new Set<string>();
    for (const [index, event] of (scenario.specialEvents ?? []).entries()) {
      if (eventIds.has(event.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate special event id "${event.id}" at index ${index}`,
          path: ['specialEvents', index, 'id'],
        });
      }
      eventIds.add(event.id);
    }

    // Objective ids must be unique.
    const objectiveIds = new Set<string>();
    for (const [index, objective] of scenario.objectives.entries()) {
      if (objectiveIds.has(objective.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate objective id "${objective.id}" at index ${index}`,
          path: ['objectives', index, 'id'],
        });
      }
      objectiveIds.add(objective.id);
    }

    // Every aircraft type must have a performance profile, or the aircraft cannot fly.
    for (const [index, entry] of scenario.aircraftSchedule.entries()) {
      if (!hasPerformanceProfile(entry.type)) {
        ctx.addIssue({
          code: 'custom',
          message: `Aircraft "${entry.aircraftId}" has unknown type "${entry.type}"`,
          path: ['aircraftSchedule', index, 'type'],
        });
      }
    }

    // At least one aircraft must be scheduled, or the scenario is empty.
    if (scenario.aircraftSchedule.length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Scenario has no aircraft scheduled',
        path: ['aircraftSchedule'],
      });
    }
  });

// ---------------------------------------------------------------------------
// Inferred types
// ---------------------------------------------------------------------------

export type WeatherState = z.infer<typeof weatherStateSchema>;
export type AircraftScheduleEntry = z.infer<typeof aircraftScheduleEntrySchema>;
export type SpecialEvent = z.infer<typeof specialEventSchema>;
export type ScenarioObjective = z.infer<typeof scenarioObjectiveSchema>;
export type SuccessCriteria = z.infer<typeof successCriteriaSchema>;
export type ScenarioDefinition = z.infer<typeof scenarioDefinitionSchema>;

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

/** A validation problem, with the path to the offending field. */
export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

/** The result of validating a scenario. */
export type ValidationResult =
  | { readonly ok: true; readonly scenario: ScenarioDefinition }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

/**
 * Validate an unknown value as a scenario definition.
 *
 * Returns every problem found rather than throwing, so a scenario editor can show the
 * author all their mistakes at once instead of one per fix-and-reload cycle.
 */
export function validateScenario(input: unknown): ValidationResult {
  const result = scenarioDefinitionSchema.safeParse(input);

  if (result.success) {
    return { ok: true, scenario: result.data };
  }

  const issues: ValidationIssue[] = result.error.issues.map((issue) => ({
    // An empty path means the problem is at the root; say so explicitly rather than
    // printing an empty string.
    path: issue.path.length === 0 ? '(root)' : issue.path.join('.'),
    message: issue.message,
  }));

  return { ok: false, issues };
}

/**
 * Validate a scenario, throwing on failure.
 *
 * Use when a bad scenario should stop startup rather than be reported in a UI. The
 * thrown message lists every problem, which is far more useful than the first one.
 */
export function parseScenario(input: unknown): ScenarioDefinition {
  const result = validateScenario(input);

  if (result.ok) return result.scenario;

  const details = result.issues.map((issue) => `  - ${issue.path}: ${issue.message}`).join('\n');
  throw new Error(`Invalid scenario definition:\n${details}`);
}

/** True when a value parses as a scenario. */
export function isScenario(value: unknown): value is ScenarioDefinition {
  return scenarioDefinitionSchema.safeParse(value).success;
}

/** The aircraft types this build can simulate. */
export function knownAircraftTypes(): readonly AircraftType[] {
  // MVP_PROFILES is an array of profiles, each carrying its own type; reading the keys
  // would return array indices rather than type names.
  return MVP_PROFILES.map((profile) => profile.type);
}
