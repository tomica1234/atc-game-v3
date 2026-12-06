/**
 * Tests for the scenario manager and completion tracker.
 *
 * The manager decides when aircraft appear, so these tests are mostly about timing: an
 * aircraft that spawns early removes the player's preparation time, and one that never
 * spawns makes a scenario unwinnable.
 */

import { describe, it, expect } from 'vitest';
import {
  ScenarioManager,
  gradeMeetsOrExceeds,
  countCompletedAircraft,
  maxConcurrentAircraft,
  MAX_CONCURRENT_BY_DIFFICULTY,
  DEFAULT_DEPARTURE_LEAD_SECONDS,
  ARRIVAL_ENTRY_ALTITUDE_FT,
  ARRIVAL_ENTRY_SPEED_KT,
  gateFor,
} from '../../src/core/scenario/scenario-manager';
import {
  makeScenarioAircraft,
  scheduledTimeFor,
  isDepartureEntry,
} from '../../src/core/scenario/spawn-factory';
import {
  checkCompletion,
  describeOutcome,
  evaluateObjectives,
  isSuccess,
  isFailure,
} from '../../src/core/scenario/completion-tracker';
import { parseScenario, type ScenarioDefinition } from '../../src/core/scenario/scenario-schema';
import tutorialRaw from '../../src/core/scenario/definitions/tutorial-01.json';
import { SAKURA_AIRPORT, getGate } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build a scenario definition for testing. */
function makeScenario(overrides: Partial<ScenarioDefinition> = {}): ScenarioDefinition {
  const base = parseScenario(tutorialRaw);
  return { ...base, ...overrides };
}

/** Build an aircraft state for completion tests. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'TEST01',
    type: 'A320',
    position: position(0, 0),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(90),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'AT_GATE',
    controlSection: 'GROUND',
    clearance: null,
    assignedRunway: 'RWY27',
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    operation: 'DEPARTURE',
    approachCleared: false,
    stabilisedOnFinal: false,
    assignedGate: null,
    departureAirport: 'FAKE',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

describe('scenario manager: construction', () => {
  it('exposes the scenario it runs', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    expect(manager.scenario.id).toBe('tutorial-01');
  });

  it('starts with nothing spawned', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    expect(manager.spawnedCount).toBe(0);
    expect(manager.spawnedIds).toEqual([]);
    expect(manager.allSpawned).toBe(false);
  });

  it('uses the default lead times', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // A departure appears exactly its lead time before its scheduled slot, whatever that slot is.
    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;
    const scheduled = seconds(entry.scheduledDeparture ?? 0);

    expect(manager.spawnTimeFor(entry)).toBe(
      seconds(Math.max(0, (scheduled as number) - DEFAULT_DEPARTURE_LEAD_SECONDS)),
    );
  });

  it('accepts custom lead times', () => {
    const manager = new ScenarioManager(makeScenario(), {
      airport: SAKURA_AIRPORT,
      departureLeadSeconds: 60,
    });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;
    const scheduled = seconds(entry.scheduledDeparture ?? 0);

    expect(manager.spawnTimeFor(entry)).toBe(seconds(Math.max(0, (scheduled as number) - 60)));
  });

  it('never returns a negative spawn time', () => {
    // A scenario scheduled near t=0 must still spawn at or after zero.
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    for (const entry of manager.scenario.aircraftSchedule) {
      expect(manager.spawnTimeFor(entry)).toBeGreaterThanOrEqual(seconds(0));
    }
  });
});

describe('scenario manager: spawn scheduling', () => {
  it('spawns nothing before the first spawn time', () => {
    // A schedule late enough that the earliest spawn is strictly after zero. The shipped tutorial
    // has its first departure due at t=0, which cannot demonstrate "nothing before".
    const manager = new ScenarioManager(
      makeScenario({
        aircraftSchedule: [
          {
            aircraftId: 'LATE1',
            callsign: 'LATE01',
            airline: 'JL',
            type: 'A320',
            operation: 'DEPARTURE',
            scheduledDeparture: 1200,
            initialGate: 'GATE_1',
            priority: 'NORMAL',
            fuelState: 'FULL',
          },
        ],
      }),
      { airport: SAKURA_AIRPORT },
    );

    const firstSpawn = Number(manager.spawnTimeFor(manager.scenario.aircraftSchedule[0]!));
    expect(firstSpawn).toBeGreaterThan(0);

    const result = manager.update(seconds(firstSpawn - 1), 0);
    expect(result.toSpawn).toEqual([]);
  });

  it('spawns a departure at its lead time', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // The first departure is scheduled at 600 s, so it appears at 300 s.
    const result = manager.update(seconds(300), 0);

    expect(result.toSpawn.length).toBeGreaterThan(0);
    expect(result.toSpawn[0]!.operation).toBe('DEPARTURE');
  });

  it('reports aircraft not yet due as deferred', () => {
    const manager = new ScenarioManager(
      makeScenario({
        aircraftSchedule: [
          {
            aircraftId: 'LATE1',
            callsign: 'LATE01',
            airline: 'JL',
            type: 'A320',
            operation: 'DEPARTURE',
            scheduledDeparture: 1200,
            initialGate: 'GATE_1',
            priority: 'NORMAL',
            fuelState: 'FULL',
          },
        ],
      }),
      { airport: SAKURA_AIRPORT },
    );

    const firstSpawn = Number(manager.spawnTimeFor(manager.scenario.aircraftSchedule[0]!));
    const result = manager.update(seconds(firstSpawn - 1), 0);

    expect(result.deferred.size).toBe(manager.scenario.aircraftSchedule.length);
    for (const reason of result.deferred.values()) {
      expect(reason).toBe('NOT_YET_DUE');
    }
  });

  it('does not spawn the same aircraft twice', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const first = manager.update(seconds(300), 0);
    expect(first.toSpawn.length).toBeGreaterThan(0);

    // Mark it spawned, then update again past the same time.
    for (const entry of first.toSpawn) {
      manager.markSpawned(entry.aircraftId);
    }

    const second = manager.update(seconds(301), 5);
    expect(
      second.toSpawn.some((e) => first.toSpawn.some((f) => f.aircraftId === e.aircraftId)),
    ).toBe(false);
  });

  it('spawns aircraft in schedule order', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // Jump to a time when several are due.
    const result = manager.update(seconds(4000), 0);

    const scheduledOrder = manager.scenario.aircraftSchedule.map((e) => e.aircraftId);
    const spawnOrder = result.toSpawn.map((e) => e.aircraftId);

    // The spawn order must be a subsequence of the schedule order.
    let lastIndex = -1;
    for (const id of spawnOrder) {
      const index = scheduledOrder.indexOf(id);
      expect(index).toBeGreaterThan(lastIndex);
      lastIndex = index;
    }
  });

  it('defers spawns that would exceed the concurrency limit', () => {
    // A tutorial may show at most five aircraft at once.
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const result = manager.update(seconds(4000), maxConcurrentAircraft('tutorial'));

    // At the limit nothing new may appear.
    expect(result.toSpawn).toEqual([]);
    for (const reason of result.deferred.values()) {
      expect(reason).toBe('CAPACITY');
    }
  });

  it('frees capacity as aircraft complete', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // At the limit: nothing spawns.
    expect(manager.update(seconds(4000), maxConcurrentAircraft('tutorial')).toSpawn).toEqual([]);

    // One leaves: one may appear.
    const result = manager.update(seconds(4000), maxConcurrentAircraft('tutorial') - 1);
    expect(result.toSpawn.length).toBeGreaterThan(0);
  });

  it('scales the limit with difficulty', () => {
    for (const difficulty of Object.keys(MAX_CONCURRENT_BY_DIFFICULTY) as Array<
      keyof typeof MAX_CONCURRENT_BY_DIFFICULTY
    >) {
      expect(maxConcurrentAircraft(difficulty)).toBe(MAX_CONCURRENT_BY_DIFFICULTY[difficulty]);
    }

    // Harder scenarios allow more traffic.
    expect(maxConcurrentAircraft('expert')).toBeGreaterThan(maxConcurrentAircraft('tutorial'));
  });

  it('marks aircraft as spawned without spawning them itself', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    manager.markSpawned('MANUAL');

    expect(manager.spawnedIds).toContain('MANUAL');
    expect(manager.spawnedCount).toBe(1);
  });
});

describe('scenario manager: placement', () => {
  it('places a departure at its gate', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;
    const placement = manager.placementFor(entry);

    // getGate throws on an unknown id, so reaching this line proves the gate exists.
    const gate = getGate(SAKURA_AIRPORT, entry.initialGate!);

    expect(placement.position.x).toBe(gate.position.x);
    expect(placement.position.y).toBe(gate.position.y);
  });

  it('places a departure on the ground', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;
    const placement = manager.placementFor(entry);

    expect(placement.speed).toBe(knots(0));
  });

  it('places an arrival at altitude and speed', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'ARRIVAL')!;
    const placement = manager.placementFor(entry);

    expect(placement.altitude).toBe(altitudeMSL(ARRIVAL_ENTRY_ALTITUDE_FT));
    expect(placement.speed).toBe(knots(ARRIVAL_ENTRY_SPEED_KT));
  });

  it('places an arrival outside the entry distance', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'ARRIVAL')!;
    const placement = manager.placementFor(entry);

    // The arrival must not start on top of the airport.
    const distanceFromField = Math.hypot(placement.position.x, placement.position.y);
    expect(distanceFromField).toBeGreaterThan(1000);
  });

  it('honours a custom entry distance', () => {
    const manager = new ScenarioManager(makeScenario(), {
      airport: SAKURA_AIRPORT,
      arrivalEntryDistanceM: 20000,
    });

    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'ARRIVAL')!;
    const placement = manager.placementFor(entry);

    // The spawn is placed relative to the runway threshold, not the world origin.
    // Measure from the threshold so the test checks the entry distance, not the
    // threshold offset.
    const runway = SAKURA_AIRPORT.runways[0]!;
    const dx = placement.position.x - runway.thresholdPosition.x;
    const dy = placement.position.y - runway.thresholdPosition.y;
    const distanceFromThreshold = Math.hypot(dx, dy);
    expect(distanceFromThreshold).toBeCloseTo(20000, -2);
  });

  it('gives every placement a normalised heading', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    for (const entry of manager.scenario.aircraftSchedule) {
      const placement = manager.placementFor(entry);
      expect(placement.heading).toBeGreaterThanOrEqual(0);
      expect(placement.heading).toBeLessThan(360);
    }
  });
});

describe('scenario manager: objectives', () => {
  it('marks a known objective complete', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    expect(manager.markObjectiveComplete('OBJ_DEPART')).toBe(true);
    expect(manager.isObjectiveComplete('OBJ_DEPART')).toBe(true);
  });

  it('refuses an unknown objective', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    expect(manager.markObjectiveComplete('NOPE')).toBe(false);
    expect(manager.isObjectiveComplete('NOPE')).toBe(false);
  });

  it('reports primary objectives separately', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // Not all complete at the start.
    expect(manager.allPrimaryObjectivesComplete).toBe(false);

    for (const objective of manager.scenario.objectives.filter((o) => o.type === 'PRIMARY')) {
      manager.markObjectiveComplete(objective.id);
    }

    expect(manager.allPrimaryObjectivesComplete).toBe(true);
  });

  it('ignores secondary objectives for the primary check', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // Completing only a bonus objective must not satisfy the primary requirement.
    for (const objective of manager.scenario.objectives.filter((o) => o.type !== 'PRIMARY')) {
      manager.markObjectiveComplete(objective.id);
    }

    expect(manager.allPrimaryObjectivesComplete).toBe(false);
  });
});

describe('scenario manager: special events', () => {
  it('reports no events when none are defined', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    expect(manager.eventsDueAt(seconds(1000))).toEqual([]);
  });

  it('refuses to fire an unknown event', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    expect(manager.markEventFired('NOPE')).toBe(false);
  });

  it('fires a defined event once', () => {
    const scenario = makeScenario({
      specialEvents: [
        {
          id: 'EVT_1',
          triggerTime: 500,
          type: 'WEATHER_CHANGE',
          parameters: {},
          requiresPlayerAction: false,
        },
      ],
    });

    const manager = new ScenarioManager(scenario, { airport: SAKURA_AIRPORT });

    expect(manager.eventsDueAt(seconds(600))).toHaveLength(1);

    manager.markEventFired('EVT_1');
    expect(manager.eventsDueAt(seconds(600))).toEqual([]);
  });

  it('does not report an event before its trigger time', () => {
    const scenario = makeScenario({
      specialEvents: [
        {
          id: 'EVT_1',
          triggerTime: 500,
          type: 'WEATHER_CHANGE',
          parameters: {},
          requiresPlayerAction: false,
        },
      ],
    });

    const manager = new ScenarioManager(scenario, { airport: SAKURA_AIRPORT });

    expect(manager.eventsDueAt(seconds(100))).toEqual([]);
  });
});

describe('scenario manager: progress and reset', () => {
  it('reports progress through the scenario', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const progress = manager.progress(seconds(300), 2, 1);

    expect(progress.totalScheduled).toBe(manager.scenario.aircraftSchedule.length);
    expect(progress.activeCount).toBe(2);
    expect(progress.completed).toBe(1);
    expect(progress.remainingSeconds).toBe(seconds(manager.scenario.endTime - 300));
  });

  it('never reports negative remaining time', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    // Well past the end time.
    const progress = manager.progress(seconds(99999), 0, 0);
    expect(progress.remainingSeconds).toBe(seconds(0));
  });

  it('clears everything on reset', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    manager.markSpawned('AC1');
    manager.markObjectiveComplete('OBJ_DEPART');

    manager.reset();

    expect(manager.spawnedCount).toBe(0);
    expect(manager.completedObjectiveIds).toEqual([]);
    expect(manager.firedEventIds).toEqual([]);
  });

  it('allows the same spawns again after reset', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    const first = manager.update(seconds(300), 0);
    for (const entry of first.toSpawn) manager.markSpawned(entry.aircraftId);

    manager.reset();

    const second = manager.update(seconds(300), 0);
    expect(second.toSpawn.length).toBe(first.toSpawn.length);
  });
});

describe('scenario: spawn factory', () => {
  it('builds a parked departure', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.phase).toBe('AT_GATE');
    expect(aircraft.speed).toBe(knots(0));
    expect(aircraft.controlSection).toBe('GROUND');
  });

  it('builds an inbound arrival', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'ARRIVAL')!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.phase).toBe('EN_ROUTE_ARRIVAL');
    expect(aircraft.controlSection).toBe('APPROACH');
    expect(aircraft.speed).toBeGreaterThan(knots(0));
  });

  it('carries the entry identity through', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule[0]!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.id).toBe(entry.aircraftId);
    expect(aircraft.callsign).toBe(entry.callsign);
    expect(aircraft.type).toBe(entry.type);
  });

  it('assigns the airport runway', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule[0]!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.assignedRunway).toBe(SAKURA_AIRPORT.runways[0]?.id);
  });

  it('maps the fuel state through', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule.find((e) => e.fuelState === 'FULL')!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.fuelState).toBe('FULL');
  });

  it('gives arrivals a target altitude', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'ARRIVAL')!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    // An arrival needs somewhere to descend to.
    expect(aircraft.targetAltitude).not.toBeNull();
  });

  it('gives departures no target altitude while parked', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });
    const entry = manager.scenario.aircraftSchedule.find((e) => e.operation === 'DEPARTURE')!;

    const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

    expect(aircraft.targetAltitude).toBeNull();
  });

  it('reports the scheduled time that matters', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    for (const entry of manager.scenario.aircraftSchedule) {
      const time = scheduledTimeFor(entry);

      if (isDepartureEntry(entry)) {
        expect(time).toBe(seconds(entry.scheduledDeparture ?? 0));
      } else {
        expect(time).toBe(seconds(entry.scheduledArrival ?? 0));
      }
    }
  });

  it('starts every aircraft unselected with no clearance', () => {
    const manager = new ScenarioManager(makeScenario(), { airport: SAKURA_AIRPORT });

    for (const entry of manager.scenario.aircraftSchedule) {
      const aircraft = makeScenarioAircraft(entry, manager.placementFor(entry), SAKURA_AIRPORT);

      expect(aircraft.isSelected).toBe(false);
      expect(aircraft.clearance).toBeNull();
      expect(aircraft.hasPendingRequest).toBe(false);
    }
  });
});

describe('scenario: helper functions', () => {
  it('compares grades in the documented order', () => {
    expect(gradeMeetsOrExceeds('S', 'S')).toBe(true);
    expect(gradeMeetsOrExceeds('A', 'S')).toBe(false);
    expect(gradeMeetsOrExceeds('B', 'A')).toBe(false);
    expect(gradeMeetsOrExceeds('C', 'B')).toBe(false);
    expect(gradeMeetsOrExceeds('F', 'F')).toBe(true);
  });

  it('treats an unknown actual grade as failing', () => {
    // An unrecognised grade must not silently pass a requirement.
    expect(gradeMeetsOrExceeds('Z', 'F')).toBe(false);
  });

  it('looks up a gate by id', () => {
    const gate = gateFor(SAKURA_AIRPORT, 'GATE_1');

    expect(gate).not.toBeNull();
    expect(gate?.number).toBe('1');
  });

  it('returns null for an unknown or absent gate', () => {
    expect(gateFor(SAKURA_AIRPORT, 'NOPE')).toBeNull();
    expect(gateFor(SAKURA_AIRPORT, undefined)).toBeNull();
  });
});

describe('scenario: completion tracking', () => {
  const baseInputs = {
    aircraft: [] as AircraftState[],
    nowSeconds: seconds(0),
    separationViolations: 0,
    averageDelayMinutes: 0,
    currentGrade: 'S' as const,
    completedObjectives: [] as string[],
  };

  it('counts aircraft that have left the scenario', () => {
    const aircraft = [
      makeAircraft({ id: 'A', phase: 'EXITED_AIRSPACE' }),
      makeAircraft({ id: 'B', phase: 'AT_GATE_COMPLETED' }),
      makeAircraft({ id: 'C', phase: 'EN_ROUTE_DEPARTURE' }),
    ];

    expect(countCompletedAircraft(aircraft)).toBe(2);
  });

  it('reports incompletion when too few aircraft finished', () => {
    const scenario = makeScenario();
    const status = checkCompletion(scenario, { ...baseInputs, nowSeconds: seconds(100) });

    expect(status.complete).toBe(false);
    expect(status.kind).toBeNull();
  });

  it('fails immediately when the violation limit is exceeded', () => {
    const scenario = makeScenario({
      successCriteria: { minimumAircraftCompleted: 1, maximumSeparationViolations: 0 },
    });

    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(100),
      separationViolations: 1,
    });

    expect(status.complete).toBe(true);
    expect(isFailure(status)).toBe(true);
    expect(status.reason).toContain('separation violations');
  });

  it('allows violations up to the limit', () => {
    const scenario = makeScenario({
      successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 2 },
    });

    // Two is within a limit of two.
    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(100),
      separationViolations: 2,
      completedObjectives: scenario.objectives.map((o) => o.id),
    });

    expect(isFailure(status)).toBe(false);
  });

  it('reports success when objectives are met and all aircraft finished', () => {
    const scenario = makeScenario();

    // One completed aircraft per scheduled entry.
    const aircraft = scenario.aircraftSchedule.map((entry) =>
      makeAircraft({ id: entry.aircraftId, phase: 'EXITED_AIRSPACE' }),
    );

    const status = checkCompletion(scenario, {
      ...baseInputs,
      aircraft,
      nowSeconds: seconds(100),
      completedObjectives: scenario.objectives.map((o) => o.id),
    });

    expect(isSuccess(status)).toBe(true);
  });

  it('does not report success while objectives are unmet', () => {
    const scenario = makeScenario();

    const aircraft = scenario.aircraftSchedule.map((entry) =>
      makeAircraft({ id: entry.aircraftId, phase: 'EXITED_AIRSPACE' }),
    );

    // No objectives marked complete.
    const status = checkCompletion(scenario, {
      ...baseInputs,
      aircraft,
      nowSeconds: seconds(100),
    });

    expect(isSuccess(status)).toBe(false);
  });

  it('evaluates the final state when time expires', () => {
    const scenario = makeScenario({
      successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 3 },
    });

    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(scenario.endTime),
    });

    expect(status.complete).toBe(true);
    expect(status.kind).toBe('TIME_EXPIRED');
  });

  it('fails at time expiry when the grade is too low', () => {
    const scenario = makeScenario({
      successCriteria: {
        minimumAircraftCompleted: 0,
        maximumSeparationViolations: 3,
        requiredGrade: 'A',
      },
    });

    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(scenario.endTime),
      currentGrade: 'D',
    });

    expect(isFailure(status)).toBe(true);
    expect(status.reason).toContain('grade');
  });

  it('passes at time expiry when the grade meets the requirement', () => {
    const scenario = makeScenario({
      successCriteria: {
        minimumAircraftCompleted: 0,
        maximumSeparationViolations: 3,
        requiredGrade: 'C',
      },
    });

    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(scenario.endTime),
      currentGrade: 'A',
    });

    expect(status.kind).toBe('TIME_EXPIRED');
  });

  it('fails at time expiry when too few aircraft finished', () => {
    const scenario = makeScenario();

    const status = checkCompletion(scenario, {
      ...baseInputs,
      nowSeconds: seconds(scenario.endTime),
    });

    expect(isFailure(status)).toBe(true);
  });

  it('describes each outcome', () => {
    expect(describeOutcome({ complete: false, kind: null, reason: null })).toBe('In progress');
    expect(describeOutcome({ complete: true, kind: 'SUCCESS', reason: 'x' })).toBe(
      'Scenario complete',
    );
    expect(describeOutcome({ complete: true, kind: 'FAILURE', reason: 'x' })).toBe(
      'Scenario failed',
    );
    expect(describeOutcome({ complete: true, kind: 'TIME_EXPIRED', reason: 'x' })).toBe(
      'Time expired',
    );
  });

  it('never reports both success and failure', () => {
    const scenario = makeScenario();

    const status = checkCompletion(scenario, { ...baseInputs, nowSeconds: seconds(100) });

    expect(isSuccess(status) && isFailure(status)).toBe(false);
  });
});

describe('scenario: shipped definition behaves sanely', () => {
  it('spawns its first aircraft within the scenario window', () => {
    const scenario = parseScenario(tutorialRaw);
    const manager = new ScenarioManager(scenario, { airport: SAKURA_AIRPORT });

    // Every entry must have a spawn time inside the scenario's own window.
    for (const entry of scenario.aircraftSchedule) {
      const spawnTime = manager.spawnTimeFor(entry);
      expect(spawnTime).toBeLessThanOrEqual(seconds(scenario.endTime));
    }
  });

  it('can complete every scheduled aircraft', () => {
    const scenario = parseScenario(tutorialRaw);
    const manager = new ScenarioManager(scenario, { airport: SAKURA_AIRPORT });

    // Step through the whole scenario, spawning as capacity allows.
    let spawnedTotal = 0;
    for (let t = 0; t <= scenario.endTime; t += 60) {
      const result = manager.update(seconds(t), 0);
      for (const entry of result.toSpawn) {
        manager.markSpawned(entry.aircraftId);
        spawnedTotal++;
      }
    }

    expect(spawnedTotal).toBe(scenario.aircraftSchedule.length);
    expect(manager.allSpawned).toBe(true);
  });

  it('requires a realistic minimum completion count', () => {
    const scenario = parseScenario(tutorialRaw);

    // The tutorial must be winnable: the requirement cannot exceed what is scheduled.
    expect(scenario.successCriteria.minimumAircraftCompleted).toBeLessThanOrEqual(
      scenario.aircraftSchedule.length,
    );
  });
});

describe('scenario: completion after departures have left', () => {
  const baseInputs = {
    aircraft: [] as AircraftState[],
    nowSeconds: seconds(0),
    separationViolations: 0,
    averageDelayMinutes: 0,
    currentGrade: 'S' as const,
    completedObjectives: [] as string[],
  };

  it('counts departed aircraft toward the required total', () => {
    const scenario = makeScenario();

    // Two arrivals still parked at a gate; two departures already gone from the fleet.
    const aircraft = [
      makeAircraft({ id: 'A1', operation: 'ARRIVAL', phase: 'AT_GATE_COMPLETED' }),
      makeAircraft({ id: 'A2', operation: 'ARRIVAL', phase: 'AT_GATE_COMPLETED' }),
    ];

    const status = checkCompletion(scenario, {
      ...baseInputs,
      aircraft,
      nowSeconds: seconds(100),
      completedObjectives: scenario.objectives.map((o) => o.id),
      departedAircraft: 2,
    });

    // Without the tally only two aircraft would count and the scenario could not complete.
    expect(status.complete).toBe(true);
  });

  it('derives departure objectives from the tally', () => {
    const scenario = makeScenario();

    const met = evaluateObjectives(scenario, {
      ...baseInputs,
      aircraft: [],
      departedAircraft: 2,
    });

    expect(met).toContain('OBJ_DEPART');
  });

  it('reports success rather than time expiry when criteria are met', () => {
    const scenario = makeScenario();

    const status = checkCompletion(scenario, {
      ...baseInputs,
      // The tutorial asks for two completed aircraft, so provide both.
      aircraft: [
        makeAircraft({ id: 'A1', operation: 'ARRIVAL', phase: 'AT_GATE_COMPLETED' }),
        makeAircraft({ id: 'A2', operation: 'DEPARTURE', phase: 'EXITED_AIRSPACE' }),
      ],
      // Past the end of the shift as well as meeting the criteria.
      nowSeconds: seconds(scenario.endTime + 60),
      completedObjectives: scenario.objectives.map((o) => o.id),
    });

    expect(isSuccess(status)).toBe(true);
    expect(status.kind).toBe('SUCCESS');
  });
});
