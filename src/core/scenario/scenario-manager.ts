/**
 * Scenario manager: spawns aircraft on schedule and tracks progress.
 *
 * The manager owns the timetable. It decides which aircraft exist at any moment, when
 * they appear, and whether the scenario has finished. Everything it does is driven by
 * simulation time, so a paused or fast-forwarded run produces the same sequence.
 *
 * Two departures from docs/SCENARIO_SPEC.md §3.1:
 *
 * 1. Spawn lead times are configurable rather than hardcoded constants. The spec's
 *    fixed 300 s and 1200 s work for one airport geometry, but a scenario on a busier
 *    field needs longer lead times to be playable.
 *
 * 2. Traffic density is enforced by deferring spawns rather than dropping them. The
 *    spec says "delay spawn until capacity frees up" without saying what happens to the
 *    schedule; here a deferred aircraft keeps its original scheduled time and simply
 *    appears when there is room, so no aircraft is silently lost.
 */

import type { AircraftId, AircraftState } from '../domain/aircraft-types';
import type { AirportData, GateData } from '../airport/airport-data';
import { seconds, type Seconds } from '../units/time';
import { altitudeMSL, type AltitudeFeetMSL } from '../units/altitude';
import { knots, type SpeedKnots } from '../units/speed';
import { normalizeHeading, type HeadingDegrees } from '../units/angle';
import { position, type WorldPosition } from '../math/vector2d';
import type { AircraftScheduleEntry, Difficulty, ScenarioDefinition } from './scenario-schema';

// ---------------------------------------------------------------------------
// Spawn lead times
// ---------------------------------------------------------------------------

/** How long before scheduled departure a departing aircraft appears, seconds. */
export const DEFAULT_DEPARTURE_LEAD_SECONDS = 300;

/** How long before scheduled arrival an arriving aircraft appears, seconds. */
export const DEFAULT_ARRIVAL_LEAD_SECONDS = 1200;

/** Altitude at which an arriving aircraft enters controlled airspace, feet MSL. */
export const ARRIVAL_ENTRY_ALTITUDE_FT = 10000;

/** Speed at which an arriving aircraft enters controlled airspace, knots. */
export const ARRIVAL_ENTRY_SPEED_KT = 280;

/** Distance from the airport at which arrivals appear, metres (~30 NM). */
// 120 km (~65 NM) gives arrivals enough time to be intercepted onto the correct runway's
// centreline before reaching the field. At 280 kt this is about 14 minutes of flight, which
// is sufficient for the lateral correction logic in flyApproach to close a ~2 km offset on
// parallel runways. The previous value of 55 km put aircraft past the threshold by the time
// they reached DESCENT, leaving no room for interception.
export const ARRIVAL_ENTRY_DISTANCE_M = 120_000;

// ---------------------------------------------------------------------------
// Traffic density
// ---------------------------------------------------------------------------

/** Maximum simultaneous aircraft by difficulty. */
export const MAX_CONCURRENT_BY_DIFFICULTY: Record<Difficulty, number> = {
  tutorial: 5,
  easy: 10,
  medium: 15,
  hard: 20,
  expert: 30,
};

/** How many aircraft a scenario may have active at once. */
export function maxConcurrentAircraft(difficulty: Difficulty): number {
  return MAX_CONCURRENT_BY_DIFFICULTY[difficulty];
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Where an aircraft enters the simulation. */
export interface SpawnPlacement {
  readonly position: WorldPosition;
  readonly altitude: AltitudeFeetMSL;
  readonly speed: SpeedKnots;
  readonly heading: HeadingDegrees;
}

/** Why a spawn was deferred rather than performed. */
export type SpawnDeferralReason = 'CAPACITY' | 'NOT_YET_DUE';

/** Options for the scenario manager. */
export interface ScenarioManagerOptions {
  readonly airport: AirportData;
  /** Lead times, in seconds, before each operation's scheduled time. */
  readonly departureLeadSeconds?: number;
  readonly arrivalLeadSeconds?: number;
  /** Where arrivals enter controlled airspace. */
  readonly arrivalEntryDistanceM?: number;
}

/** What the manager did during an update. */
export interface ScenarioUpdateResult {
  /** Aircraft that should be spawned this tick, in schedule order. */
  readonly toSpawn: readonly AircraftScheduleEntry[];
  /** Entries deferred because of capacity or timing. */
  readonly deferred: ReadonlyMap<AircraftId, SpawnDeferralReason>;
}

/** How a scenario has ended. Re-exported from completion-tracker, which owns it. */
export type { CompletionStatus } from './completion-tracker';

/** Progress through a scenario, for the UI. */
export interface ScenarioProgress {
  readonly totalScheduled: number;
  readonly spawned: number;
  readonly completed: number;
  readonly activeCount: number;
  readonly elapsedSeconds: Seconds;
  readonly remainingSeconds: Seconds;
}

/**
 * Drives a scenario's timetable.
 *
 * The manager is passive about aircraft themselves — it decides when they appear and
 * where, but the engine owns their simulation. That separation keeps spawning testable
 * without running physics.
 */
export class ScenarioManager {
  private readonly definition: ScenarioDefinition;
  private readonly airport: AirportData;

  private readonly departureLeadSeconds: number;
  private readonly arrivalLeadSeconds: number;
  private readonly arrivalEntryDistanceM: number;

  /** Entries already handed to the engine for spawning. */
  private readonly spawned = new Set<AircraftId>();

  /** Objectives marked complete during play. */
  private readonly completedObjectives = new Set<string>();

  /** Special events already fired. */
  private readonly firedEvents = new Set<string>();

  constructor(definition: ScenarioDefinition, options: ScenarioManagerOptions) {
    this.definition = definition;
    this.airport = options.airport;

    this.departureLeadSeconds = options.departureLeadSeconds ?? DEFAULT_DEPARTURE_LEAD_SECONDS;
    this.arrivalLeadSeconds = options.arrivalLeadSeconds ?? DEFAULT_ARRIVAL_LEAD_SECONDS;
    this.arrivalEntryDistanceM = options.arrivalEntryDistanceM ?? ARRIVAL_ENTRY_DISTANCE_M;
  }

  /** The scenario being run. */
  get scenario(): ScenarioDefinition {
    return this.definition;
  }

  /** Ids of aircraft already spawned. */
  get spawnedIds(): readonly AircraftId[] {
    return [...this.spawned];
  }

  /** Number of aircraft spawned so far. */
  get spawnedCount(): number {
    return this.spawned.size;
  }

  /** Objectives marked complete. */
  get completedObjectiveIds(): readonly string[] {
    return [...this.completedObjectives];
  }

  /** Special events already fired. */
  get firedEventIds(): readonly string[] {
    return [...this.firedEvents];
  }

  /** True when every scheduled aircraft has been spawned. */
  get allSpawned(): boolean {
    return this.spawned.size === this.definition.aircraftSchedule.length;
  }

  /**
   * Decide which aircraft should appear now.
   *
   * Returns the entries to spawn plus a map of why others were held back. Capacity is
   * checked first: an aircraft that would exceed the limit is deferred rather than
   * dropped, so it appears later at its original scheduled time.
   */
  update(nowSeconds: Seconds, activeAircraftCount: number): ScenarioUpdateResult {
    const toSpawn: AircraftScheduleEntry[] = [];
    const deferred = new Map<AircraftId, SpawnDeferralReason>();

    const limit = maxConcurrentAircraft(this.definition.difficulty);

    for (const entry of this.definition.aircraftSchedule) {
      // Already handed over; nothing more to do.
      if (this.spawned.has(entry.aircraftId)) continue;

      const spawnTime = this.spawnTimeFor(entry);

      if (nowSeconds < spawnTime) {
        deferred.set(entry.aircraftId, 'NOT_YET_DUE');
        continue;
      }

      // Capacity gate: hold the aircraft until there is room.
      if (activeAircraftCount + toSpawn.length >= limit) {
        deferred.set(entry.aircraftId, 'CAPACITY');
        continue;
      }

      toSpawn.push(entry);
    }

    return { toSpawn, deferred };
  }

  /**
   * Mark an aircraft as spawned.
   *
   * Called by the engine after it has actually created the aircraft, so a failed spawn
   * does not consume the schedule entry.
   */
  markSpawned(aircraftId: AircraftId): void {
    this.spawned.add(aircraftId);
  }

  /** The time an aircraft should appear, in simulation seconds. */
  spawnTimeFor(entry: AircraftScheduleEntry): Seconds {
    if (entry.operation === 'DEPARTURE') {
      const scheduled = entry.scheduledDeparture ?? 0;
      return secondsValue(Math.max(0, scheduled - this.departureLeadSeconds));
    }

    const scheduled = entry.scheduledArrival ?? 0;
    return secondsValue(Math.max(0, scheduled - this.arrivalLeadSeconds));
  }

  /** Where and how an aircraft should enter the simulation. */
  placementFor(entry: AircraftScheduleEntry): SpawnPlacement {
    if (entry.operation === 'DEPARTURE') {
      return this.departurePlacement(entry);
    }

    return this.arrivalPlacement(entry);
  }

  /** Departures start parked at their gate. */
  private departurePlacement(entry: AircraftScheduleEntry): SpawnPlacement {
    // Use the non-throwing lookup: a scenario with a bad gate id should still run, and
    // the validation layer is where that mistake belongs.
    const gate = entry.initialGate ? gateFor(this.airport, entry.initialGate) : null;

    // A missing gate falls back to the airport reference point rather than throwing:
    // a scenario with a bad gate id should still run, and the validation layer is where
    // that mistake belongs.
    const gatePosition = gate?.position ?? position(0, 0);

    return {
      position: gatePosition,
      altitude: altitudeMSL(this.airport.elevationFT),
      speed: knots(0),
      heading: normalizeHeading(gate?.heading ?? 90),
    };
  }

  /** Arrivals enter at the edge of controlled airspace, inbound. */
  private arrivalPlacement(entry: AircraftScheduleEntry): SpawnPlacement {
    // Arrivals come from the south so they can be sequenced onto a runway pointing
    // north-west. The exact bearing is derived from the first active runway's heading so the
    // aircraft is always lined up to approach rather than flying away from the field.
    // The scenario names which runways are in use; falling back to the airport's first
    // keeps single-runway airports working without a scenario change.
    const activeRunways = this.definition.activeRunways;
    const runway =
      (activeRunways.length > 0
        ? this.airport.runways.find((r) => activeRunways.includes(r.id))
        : undefined) ?? this.airport.runways[0];
    const approachHeading = runway ? normalizeHeading(runway.physicalHeadingTrue) : 0;

    // Start one entry distance out along the reciprocal of the approach heading.
    const offsetRadians = ((approachHeading + 180) * Math.PI) / 180;

    // Stagger arrivals that share a scheduled window: without an offset, several
    // aircraft spawned in the same minute all appear at the identical entry point and
    // immediately report zero-distance separation violations. The offset is derived
    // from the scheduled time so it is deterministic and spreads arrivals along the
    // inbound path by up to 18 km.
    const staggerSeconds = ((entry.scheduledArrival ?? 0) % 900) / 900;
    const entryDistance = this.arrivalEntryDistanceM + staggerSeconds * 18_000;

    // Place the aircraft along the reciprocal of the approach heading, measured from the
    // runway threshold rather than from the world origin. Using the origin put arrivals up to
    // 2 km off the extended centreline on airports whose threshold is not at (0, 0), and the
    // approach logic could not correct because the aircraft was already aligned with the final
    // track heading — it just flew parallel alongside the runway.
    const threshold = runway?.thresholdPosition ?? { x: 0, y: 0 };
    const spawnPosition = position(
      threshold.x + Math.sin(offsetRadians) * entryDistance,
      threshold.y + Math.cos(offsetRadians) * entryDistance,
    );

    return {
      position: spawnPosition,
      altitude: altitudeMSL(ARRIVAL_ENTRY_ALTITUDE_FT),
      speed: knots(ARRIVAL_ENTRY_SPEED_KT),
      heading: normalizeHeading(approachHeading),
    };
  }

  /** Mark an objective complete. */
  markObjectiveComplete(objectiveId: string): boolean {
    // Only objectives that exist in the definition can be completed.
    const known = this.definition.objectives.some((o) => o.id === objectiveId);
    if (!known) return false;

    this.completedObjectives.add(objectiveId);
    return true;
  }

  /** True when an objective is complete. */
  isObjectiveComplete(objectiveId: string): boolean {
    return this.completedObjectives.has(objectiveId);
  }

  /** True when every primary objective is complete. */
  get allPrimaryObjectivesComplete(): boolean {
    const primaries = this.definition.objectives.filter((o) => o.type === 'PRIMARY');
    return primaries.every((o) => this.completedObjectives.has(o.id));
  }

  /** Mark a special event as fired. */
  markEventFired(eventId: string): boolean {
    const known = (this.definition.specialEvents ?? []).some((e) => e.id === eventId);
    if (!known) return false;

    this.firedEvents.add(eventId);
    return true;
  }

  /** Special events due at or before a time, not yet fired. */
  eventsDueAt(nowSeconds: Seconds): readonly { id: string; triggerTime: number }[] {
    return (this.definition.specialEvents ?? [])
      .filter((event) => event.triggerTime <= nowSeconds && !this.firedEvents.has(event.id))
      .map((event) => ({ id: event.id, triggerTime: event.triggerTime }));
  }

  /** Progress through the scenario. */
  progress(
    nowSeconds: Seconds,
    activeAircraftCount: number,
    completedAircraftCount: number,
  ): ScenarioProgress {
    return {
      totalScheduled: this.definition.aircraftSchedule.length,
      spawned: this.spawned.size,
      completed: completedAircraftCount,
      activeCount: activeAircraftCount,
      elapsedSeconds: nowSeconds,
      remainingSeconds: secondsValue(Math.max(0, this.definition.endTime - nowSeconds)),
    };
  }

  /** Reset to the start of the scenario. */
  reset(): void {
    this.spawned.clear();
    this.completedObjectives.clear();
    this.firedEvents.clear();
  }
}

/** Wrap a plain number as branded seconds. */
function secondsValue(value: number): Seconds {
  return seconds(value);
}

/** True when a grade meets or exceeds a required grade. */
export function gradeMeetsOrExceeds(actual: string, required: string): boolean {
  const order = ['F', 'D', 'C', 'B', 'A', 'S'];

  const actualIndex = order.indexOf(actual);
  const requiredIndex = order.indexOf(required);

  // An unknown grade is treated as failing rather than silently passing.
  if (actualIndex === -1) return false;
  if (requiredIndex === -1) return true;

  return actualIndex >= requiredIndex;
}

/** Aircraft phases that count as having left the scenario. */
const COMPLETED_PHASES: readonly string[] = ['EXITED_AIRSPACE', 'AT_GATE_COMPLETED'];

/** Count aircraft that have finished their journey. */
export function countCompletedAircraft(aircraft: readonly AircraftState[]): number {
  return aircraft.filter((ac) => COMPLETED_PHASES.includes(ac.phase)).length;
}

/**
 * The gate a departure starts at, or null when unknown.
 *
 * getGate throws on an unknown id, which is right for engine internals but wrong for a
 * scenario loader: a bad gate id in a JSON file should be reported, not crash startup.
 */
export function gateFor(airport: AirportData, gateId: string | undefined): GateData | null {
  if (!gateId) return null;

  const gate = airport.gates.find((g) => g.id === gateId);
  return gate ?? null;
}
