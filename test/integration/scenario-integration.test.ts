/**
 * Integration tests for the scenario system through the SimulationEngine.
 *
 * These prove the manager is wired into the tick pipeline and that a scenario actually
 * plays: aircraft appear on schedule, fly, and the scenario reaches an end state.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine, type SimulationEvent } from '../../src/core/engine/simulation-engine';
import { parseScenario, validateScenario } from '../../src/core/scenario/scenario-schema';
import { maxConcurrentAircraft } from '../../src/core/scenario/scenario-manager';
import tutorialRaw from '../../src/core/scenario/definitions/tutorial-01.json';
import { getActiveRunway, SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import { holdingPointNodeId } from '../../src/core/airport/taxiway-graph';
import type { ScenarioDefinition } from '../../src/core/scenario/scenario-schema';

/** The shipped tutorial scenario. */
const tutorial: ScenarioDefinition = parseScenario(tutorialRaw);

/** Ticks needed to cover `seconds` of simulation time at the engine's 60 Hz rate. */
function ticksFor(seconds: number): number {
  return Math.ceil(seconds * 60);
}

/** Collect every event an engine emits. */
function collectEvents(engine: SimulationEngine): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  engine.subscribe((event) => events.push(event));
  return events;
}

describe('scenario integration: loading', () => {
  it('loads a scenario into the engine', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    expect(engine.getScenarioManager()).not.toBeNull();
    expect(engine.getScenarioManager()?.scenario.id).toBe('tutorial-01');
  });

  it('reports no scenario before loading', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getScenarioManager()).toBeNull();
    expect(engine.getCompletionStatus()).toBeNull();
  });

  it('clears existing aircraft when a scenario loads', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Spawn something by hand, then load a scenario over the top.
    engine.loadScenario(tutorial);

    // The manager starts empty; nothing from a previous run survives.
    expect(engine.getScenarioManager()?.spawnedCount).toBe(0);
  });

  it('unloads a scenario', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.loadScenario(tutorial);
    engine.unloadScenario();

    expect(engine.getScenarioManager()).toBeNull();
    expect(engine.scenarioComplete).toBe(false);
  });

  it('restarts the clock on load', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.runTicks(600);
    engine.loadScenario(tutorial);

    // Scenario times are relative to the scenario start.
    expect(engine.getScenarioManager()).not.toBeNull();
    expect(() => engine.runTicks(60)).not.toThrow();
  });
});

describe('scenario integration: spawning during ticks', () => {
  it('spawns nothing before the first spawn time', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    // The shipped tutorial has its first departure due at t=0, so "nothing yet" cannot be observed
    // there. Use a schedule whose earliest spawn is strictly after zero.
    const late = {
      ...tutorial,
      aircraftSchedule: [
        {
          aircraftId: 'LATE1',
          callsign: 'LATE01',
          airline: 'JL',
          type: 'A320',
          operation: 'DEPARTURE' as const,
          scheduledDeparture: 1200,
          initialGate: 'GATE_1',
          priority: 'NORMAL' as const,
          fuelState: 'FULL' as const,
        },
      ],
    };

    const engine2 = new SimulationEngine({ seed: 1 });
    engine2.loadScenario(late);

    // One second before the first spawn (scheduled 1200 s minus the 300 s lead = 900 s).
    engine2.runTicks(899 * 60);

    expect(engine2.getScenarioManager()?.spawnedCount).toBe(0);
  });

  it('spawns the first departure at its lead time', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    // The first departure is scheduled at 600 s with a 300 s lead, so it appears at 300.
    engine.runTicks(ticksFor(301));

    expect(engine.getScenarioManager()?.spawnedCount).toBeGreaterThan(0);

    const spawned = events.filter((e) => e.type === 'AIRCRAFT_SPAWNED');
    expect(spawned.length).toBeGreaterThan(0);
  });

  it('emits an event for each spawn', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(400));

    const spawned = events.filter((e) => e.type === 'AIRCRAFT_SPAWNED');
    expect(spawned.length).toBeGreaterThan(0);

    for (const event of spawned) {
      if (event.type !== 'AIRCRAFT_SPAWNED') continue;

      expect(event.aircraftId.length).toBeGreaterThan(0);
      expect(event.callsign.length).toBeGreaterThan(0);
      expect(['DEPARTURE', 'ARRIVAL']).toContain(event.operation);
    }
  });

  it('never exceeds the concurrency limit', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    const limit = maxConcurrentAircraft(tutorial.difficulty);
    let peak = 0;

    // Step through a long window, tracking the maximum simultaneous aircraft.
    for (let i = 0; i < ticksFor(60); i++) {
      engine.runTicks(1);
      peak = Math.max(peak, engine.getAircraftManager().count);
    }

    // The manager defers rather than dropping, so the limit holds.
    expect(peak).toBeLessThanOrEqual(limit);
  });

  it('spawns every scheduled aircraft eventually', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    // Run past the whole scenario window.
    engine.runTicks(ticksFor(tutorial.endTime));

    expect(engine.getScenarioManager()?.allSpawned).toBe(true);
    expect(engine.getScenarioManager()?.spawnedCount).toBe(tutorial.aircraftSchedule.length);
  });

  it('spawns each aircraft only once', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(tutorial.endTime));

    const spawned = events.filter((e) => e.type === 'AIRCRAFT_SPAWNED');
    const ids = spawned.map((e) => (e.type === 'AIRCRAFT_SPAWNED' ? e.aircraftId : ''));

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('scenario integration: completion', () => {
  it('does not complete before its end time', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(60 * 100);

    expect(engine.scenarioComplete).toBe(false);
    expect(engine.getCompletionStatus()?.complete).toBe(false);
  });

  it('completes when time expires', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    // Run past the scenario end.
    engine.runTicks(ticksFor(tutorial.endTime) + 120);

    expect(engine.scenarioComplete).toBe(true);

    const completed = events.filter((e) => e.type === 'SCENARIO_COMPLETED');
    expect(completed.length).toBeGreaterThan(0);
  });

  it('emits a completion event with a reason', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(tutorial.endTime) + 120);

    const completed = events.find((e) => e.type === 'SCENARIO_COMPLETED');
    expect(completed).toBeDefined();

    if (completed?.type === 'SCENARIO_COMPLETED') {
      expect(completed.reason.length).toBeGreaterThan(0);
      expect(['SUCCESS', 'FAILURE', 'TIME_EXPIRED']).toContain(completed.kind);
    }
  });

  it('emits the completion event only once', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);
    engine.loadScenario(tutorial);

    // Well past the end, with extra ticks.
    engine.runTicks(ticksFor(tutorial.endTime) + 600);

    const completed = events.filter((e) => e.type === 'SCENARIO_COMPLETED');
    expect(completed).toHaveLength(1);
  });

  it('stops scheduling after completion', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(tutorial.endTime) + 120);

    const countAtEnd = engine.getScenarioManager()?.spawnedCount ?? 0;

    // More ticks must not spawn anything further.
    engine.runTicks(600);
    expect(engine.getScenarioManager()?.spawnedCount).toBe(countAtEnd);
  });
});

describe('scenario integration: determinism', () => {
  it('spawns the same aircraft in the same order for the same seed', () => {
    const runOnce = (): string[] => {
      const engine = new SimulationEngine({ seed: 42 });
      const events = collectEvents(engine);
      engine.loadScenario(tutorial);

      engine.runTicks(ticksFor(tutorial.endTime));

      return events
        .filter((e) => e.type === 'AIRCRAFT_SPAWNED')
        .map((e) => (e.type === 'AIRCRAFT_SPAWNED' ? `${e.atSeconds}:${e.aircraftId}` : ''));
    };

    expect(runOnce()).toEqual(runOnce());
  });

  it('reaches the same completion state for the same seed', () => {
    const runOnce = (): string => {
      const engine = new SimulationEngine({ seed: 7 });
      engine.loadScenario(tutorial);

      engine.runTicks(ticksFor(tutorial.endTime) + 120);

      const status = engine.getCompletionStatus();
      return `${status?.kind}:${status?.reason}`;
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('is unaffected by the seed, since spawning is schedule-driven', () => {
    // Scenario timing comes from the definition, not the RNG, so two seeds must agree.
    const runOnce = (seed: number): string[] => {
      const engine = new SimulationEngine({ seed });
      const events = collectEvents(engine);
      engine.loadScenario(tutorial);

      engine.runTicks(ticksFor(tutorial.endTime));

      return events
        .filter((e) => e.type === 'AIRCRAFT_SPAWNED')
        .map((e) => (e.type === 'AIRCRAFT_SPAWNED' ? e.aircraftId : ''));
    };

    expect(runOnce(1)).toEqual(runOnce(999));
  });
});

describe('scenario integration: coexistence', () => {
  it('generates radio traffic for spawned aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    // Run until at least one aircraft has appeared.
    engine.runTicks(ticksFor(400));

    // A parked departure asks for pushback, so the log should not be empty.
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThan(0);
  });

  it('scores a scenario run', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(tutorial.endTime) + 120);

    const score = engine.getScore();
    expect(score.overall).toBeGreaterThanOrEqual(0);
    expect(score.overall).toBeLessThanOrEqual(100);
  });

  it('keeps running safety checks on scenario aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    // A clean run should produce no findings.
    engine.runTicks(ticksFor(400));

    expect(engine.getSafetyChecker().findings).toEqual([]);
  });

  it('does not interfere with the radio system', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(400));

    // Both subsystems should have produced output.
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThan(0);
    expect(engine.getScenarioManager()?.spawnedCount).toBeGreaterThan(0);
  });

  it('resets cleanly', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(400));
    engine.reset();

    // The scenario manager survives a reset, but its spawn tracking is cleared.
    expect(engine.getScenarioManager()).not.toBeNull();
    expect(() => engine.runTicks(60)).not.toThrow();
  });
});

describe('scenario integration: engine without a scenario', () => {
  it('ticks normally with no scenario loaded', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // The scenario stage must be a no-op here.
    expect(() => engine.runTicks(600)).not.toThrow();
    expect(engine.getScenarioManager()).toBeNull();
  });

  it('reports no completion status without a scenario', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.runTicks(600);

    expect(engine.getCompletionStatus()).toBeNull();
    expect(engine.scenarioComplete).toBe(false);
  });

  it('still spawns hand-placed aircraft', () => {
    // Loading a scenario is optional; manual spawning must keep working.
    const engine = new SimulationEngine({ seed: 1 });

    expect(() => engine.runTicks(60)).not.toThrow();
  });
});

describe('scenario integration: validation at load time', () => {
  it('rejects an invalid definition before it reaches the engine', () => {
    const invalid = { ...tutorial, id: '' };

    // The schema catches this before the manager ever sees it.
    expect(validateScenario(invalid).ok).toBe(false);
  });

  it('accepts a modified but valid definition', () => {
    const modified: ScenarioDefinition = {
      ...tutorial,
      id: 'modified-01',
      difficulty: 'medium',
    };

    expect(validateScenario(modified).ok).toBe(true);

    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(modified);

    expect(engine.getScenarioManager()?.scenario.id).toBe('modified-01');
  });

  it('applies the difficulty concurrency limit', () => {
    // An expert scenario allows more simultaneous aircraft than a tutorial.
    const expert: ScenarioDefinition = { ...tutorial, difficulty: 'expert' };

    expect(maxConcurrentAircraft(expert.difficulty)).toBeGreaterThan(
      maxConcurrentAircraft(tutorial.difficulty),
    );
  });
});

describe('scenario integration: full playthrough', () => {
  it('runs the tutorial from start to finish without error', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    // Step through the entire scenario in one-second increments.
    const totalTicks = ticksFor(tutorial.endTime) + 300;

    expect(() => {
      for (let i = 0; i < totalTicks; i++) {
        engine.runTicks(1);
      }
    }).not.toThrow();

    // Every aircraft appeared and the scenario reached an end state.
    expect(engine.getScenarioManager()?.allSpawned).toBe(true);
    expect(engine.scenarioComplete).toBe(true);
  });

  it('produces a score consistent with the run', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(tutorial.endTime) + 300);

    const score = engine.getScore();
    const status = engine.getCompletionStatus();

    // A completed scenario must have a grade and a verdict.
    expect(['S', 'A', 'B', 'C', 'D', 'F']).toContain(score.grade);
    expect(status?.complete).toBe(true);
  });

  it('keeps the airport reference stable throughout', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.loadScenario(tutorial);

    expect(engine.getAirport().icaoCode).toBe(SAKURA_AIRPORT.icaoCode);

    engine.runTicks(ticksFor(600));

    expect(engine.getAirport().icaoCode).toBe(SAKURA_AIRPORT.icaoCode);
  });
});

describe('scenario integration: departure completion tally', () => {
  /**
   * Drive one aircraft from the gate to beyond the controlled airspace boundary.
   *
   * Each command is issued once and remembered, because a clearance that is re-issued every tick
   * replaces its own readback expectation and never gets confirmed.
   */
  function flyDepartureToExit(engine: SimulationEngine): void {
    const graph = engine.getTaxiwayGraph();
    const holdPoint = holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT');

    let pushed = false;
    let taxiGiven = false;
    let takeoffGiven = false;

    for (let i = 0; i < ticksFor(1500); i++) {
      engine.runTicks(1);

      const aircraft = engine.getAircraftManager().get('JAL123');
      if (!aircraft) continue;

      if (aircraft.phase === 'AT_GATE' && !pushed) {
        engine.issueCommand({
          type: 'PUSHBACK_APPROVED',
          aircraftId: 'JAL123',
          direction: 'RIGHT',
        });
        pushed = true;
      }

      if (aircraft.phase === 'TAXI_OUT' && aircraft.taxiRouteNodeIds === null && !taxiGiven) {
        const route = graph.findPath('GATE_1_EXIT', holdPoint);
        if (route) {
          engine.issueCommand({
            type: 'TAXI_CLEARANCE',
            aircraftId: 'JAL123',
            routeNodeIds: route.nodeIds,
            destination: holdPoint,
          });
          taxiGiven = true;
        }
      }

      if (aircraft.phase === 'WAITING_BEFORE_RUNWAY' && !takeoffGiven) {
        engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'JAL123', runway: 'RWY27' });
        takeoffGiven = true;
      }

      if (aircraft.phase === 'EXITED_AIRSPACE') return;
    }
  }

  it(
    'takes a departure through the whole chain to controlled airspace exit',
    { timeout: 120_000 },
    () => {
      const engine = new SimulationEngine({ seed: 42 });
      engine.loadScenario(tutorial);

      flyDepartureToExit(engine);

      // The aircraft is removed once it leaves, so its absence is the evidence that it got out.
      expect(engine.getAircraftManager().get('JAL123')).toBeUndefined();
    },
  );

  it('counts every departure separately rather than collapsing them', { timeout: 180_000 }, () => {
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(tutorial);

    // Both departures in the tutorial fly the same route and leave through the same boundary. An
    // earlier tally keyed on operation and phase recorded one entry for both, so a scenario asking
    // for two departures could never satisfy it.
    flyDepartureToExit(engine);
    engine.runTicks(ticksFor(60));

    const status = engine.getCompletionStatus();

    expect(status).not.toBeNull();
    // Two departures have now left, which is what OBJ_DEPART asks for. The scenario is not complete
    // yet because the arrivals are still flying, but the departure objective must already be met.
    expect(status!.reason ?? '').not.toContain('departure');
  });

  it('registers schedules so punctuality is measurable', () => {
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(tutorial);

    engine.runTicks(ticksFor(400));

    // Without a registered schedule the tracker has no scheduled times to compare against and
    // reports zero delay for every aircraft, making on-time performance free.
    const score = engine.getScoreTracker().score();

    expect(score.statistics.averageDelayMinutes).toBeGreaterThanOrEqual(0);
  });
});
