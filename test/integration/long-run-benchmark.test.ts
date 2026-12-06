import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import { ITAMI_AIRPORT } from '../../src/core/airport/itami-airport';
import type { ScenarioDefinition } from '../../src/core/scenario/scenario-schema';

/** Build a dense scenario: many aircraft, long horizon. */
function makeDenseScenario(icao: string): ScenarioDefinition {
  const schedule: ScenarioDefinition['aircraftSchedule'] = [];

  // 12 departures spread over the shift.
  for (let i = 0; i < 12; i += 1) {
    schedule.push({
      aircraftId: `DEP${i}`,
      callsign: `DEP${String(i).padStart(3, '0')}`,
      airline: 'JL',
      type: i % 3 === 0 ? 'E190' : 'A320',
      operation: 'DEPARTURE',
      scheduledDeparture: 120 + i * 240,
      initialGate: `GATE_${(i % 5) + 1}`,
      priority: 'NORMAL',
      fuelState: 'FULL',
    });
  }

  // 8 arrivals spread over the shift.
  for (let i = 0; i < 8; i += 1) {
    schedule.push({
      aircraftId: `ARR${i}`,
      callsign: `ARR${String(i).padStart(3, '0')}`,
      airline: 'NH',
      type: 'A320',
      operation: 'ARRIVAL',
      scheduledArrival: 300 + i * 360,
      priority: 'NORMAL',
      fuelState: 'NORMAL',
      arrivalGate: `GATE_${(i % 5) + 1}`,
    });
  }

  return {
    id: `bench-${icao}`,
    name: 'Benchmark',
    nameJa: 'ベンチマーク',
    description: 'Long dense run for stability testing.',
    briefingText: [],
    airportId: icao,
    activeRunways: icao === 'RJOO' ? ['RWY32L', 'RWY32R'] : ['RWY27'],
    startTime: 0,
    endTime: 7200,
    estimatedDurationMinutes: 120,
    difficulty: 'expert',
    weather: {
      visibility: 8000,
      windDirection: 270,
      windSpeed: 10,
      temperature: 15,
      conditions: 'CLOUDY',
    },
    aircraftSchedule: schedule,
    objectives: [],
    successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 99 },
    tags: ['benchmark'],
  };
}

describe('long-run benchmark', () => {
  it.each([
    ['FAKE', SAKURA_AIRPORT],
    ['RJOO', ITAMI_AIRPORT],
  ])('runs %s for 100k ticks without error or unbounded growth', (_icao, airport) => {
    const engine = new SimulationEngine({ seed: 7, airport });
    engine.loadScenario(makeDenseScenario(_icao));

    // Run in chunks so a failure points at the chunk, and sample memory between them.
    const CHUNK = 10_000;
    const TOTAL = 100_000;

    let lastFleetSize = -1;
    for (let elapsed = 0; elapsed < TOTAL; elapsed += CHUNK) {
      engine.runTicks(CHUNK);

      const fleet = engine.getAircraftManager().getAll();
      // The fleet must not grow without bound: spawned aircraft leave or park, and the
      // manager removes departed ones. A leak would show as steady growth.
      if (lastFleetSize >= 0) {
        expect(fleet.length).toBeLessThanOrEqual(lastFleetSize + 24);
      }
      lastFleetSize = fleet.length;

      // Every aircraft must still have sane state: no NaN positions or altitudes.
      for (const state of fleet) {
        expect(Number.isFinite(state.position.x)).toBe(true);
        expect(Number.isFinite(state.position.y)).toBe(true);
        expect(Number.isFinite(state.altitude)).toBe(true);
        expect(Number.isFinite(state.speed)).toBe(true);
        expect(Number.isFinite(state.heading)).toBe(true);
      }
    }

    // The clock must have advanced exactly TOTAL ticks worth of seconds.
    const nowSeconds = engine.snapshot().atSeconds;
    expect(nowSeconds).toBeCloseTo(TOTAL / 60, 3);
  });

  it('produces identical state for the same seed (determinism under load)', () => {
    function runOnce(): number {
      const engine = new SimulationEngine({ seed: 99, airport: SAKURA_AIRPORT });
      engine.loadScenario(makeDenseScenario('FAKE'));
      engine.runTicks(20_000);

      // Hash the fleet state into a single number for comparison.
      let hash = 0;
      for (const state of engine.getAircraftManager().getAll()) {
        hash = (hash * 31 + Math.round(state.position.x * 100)) % 1_000_000_007;
        hash = (hash * 31 + Math.round(state.altitude)) % 1_000_000_007;
      }
      return hash;
    }

    expect(runOnce()).toBe(runOnce());
  });
});
