import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';
import type { ScenarioDefinition } from '../../src/core/scenario/scenario-schema';

/** A minimal Itami scenario: one arrival, one departure, both on the main runway. */
function itamiScenario(): ScenarioDefinition {
  return parseScenario({
    id: 'itami-test',
    name: 'Itami Test',
    description: 'Single arrival and departure at Itami.',
    briefingText: ['Test scenario.'],
    airportId: 'RJOO',
    activeRunways: ['RWY32L'],
    startTime: 0,
    endTime: 7200,
    estimatedDurationMinutes: 30,
    difficulty: 'easy',
    weather: { visibility: 10000, windDirection: 315, windSpeed: 8, conditions: 'CLEAR' },
    aircraftSchedule: [
      {
        aircraftId: 'ITM-DEP',
        callsign: 'TEST1',
        airline: 'JL',
        type: 'A320',
        operation: 'DEPARTURE',
        scheduledDeparture: 60,
        initialGate: 'GATE_N1',
        priority: 'NORMAL',
        fuelState: 'FULL',
      },
      {
        aircraftId: 'ITM-ARR',
        callsign: 'TEST2',
        airline: 'JL',
        type: 'A320',
        operation: 'ARRIVAL',
        scheduledArrival: 900,
        arrivalGate: 'GATE_S1',
        priority: 'NORMAL',
        fuelState: 'FULL',
      },
    ],
    objectives: [{ id: 'OBJ_DONE', description: 'Complete both movements', type: 'PRIMARY' }],
    successCriteria: { minimumAircraftCompleted: 2, maximumSeparationViolations: 3 },
    tags: ['test'],
  } as const);
}

/** A minimal Sakura scenario used to check airport switching. */
function sakuraScenario(): ScenarioDefinition {
  return parseScenario({
    id: 'sakura-test',
    name: 'Sakura Test',
    description: 'Back to the fictional field.',
    briefingText: ['Test.'],
    airportId: 'FAKE',
    activeRunways: ['RWY27'],
    startTime: 0,
    endTime: 7200,
    estimatedDurationMinutes: 30,
    difficulty: 'easy',
    weather: { visibility: 10000, windDirection: 270, windSpeed: 8, conditions: 'CLEAR' },
    aircraftSchedule: [
      {
        aircraftId: 'SAK-DEP',
        callsign: 'SAK1',
        airline: 'JL',
        type: 'A320',
        operation: 'DEPARTURE',
        scheduledDeparture: 60,
        initialGate: 'GATE_1',
        priority: 'NORMAL',
        fuelState: 'FULL',
      },
    ],
    objectives: [{ id: 'OBJ_NONE', description: 'Nothing required', type: 'PRIMARY' }],
    successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 3 },
    tags: ['test'],
  } as const);
}

describe('Itami playthrough integration', () => {
  it('engine resolves the Itami airport from the scenario id', () => {
    const engine = new SimulationEngine({ seed: 7 });
    engine.loadScenario(itamiScenario());

    expect(engine.getAirport().icaoCode).toBe('RJOO');
    expect(engine.getAirport().runways.length).toBe(2);
  });

  it('switching back to a Sakura scenario restores the Sakura airport', () => {
    const engine = new SimulationEngine({ seed: 7 });
    engine.loadScenario(itamiScenario());
    expect(engine.getAirport().icaoCode).toBe('RJOO');

    engine.loadScenario(sakuraScenario());
    expect(engine.getAirport().icaoCode).toBe('FAKE');
  });

  it('logs clearances and the runway vacated report without handoff transmissions', () => {
    const engine = new SimulationEngine({ seed: 7 });
    engine.loadScenario(itamiScenario());
    engine.setPlayerDuty('DELIVERY');
    engine.runTicks(120_000);
    const messages = engine.getRadioSystem().messageLog.map(({ message }) => message);

    expect(
      messages.filter(
        (message) =>
          message.aircraftId === 'ITM-DEP' &&
          (message.text.includes('contact ') || message.text.includes('cleared for takeoff')),
      ),
    ).toMatchObject([
      { from: 'Osaka Tower', to: 'TEST1' },
      { from: 'TEST1', to: 'Osaka Tower' },
    ]);

    const arrivalMessages = messages.filter((message) => message.aircraftId === 'ITM-ARR');
    expect(
      arrivalMessages.filter(
        (message) => message.text.includes('contact ') || message.type === 'PILOT_REPORT',
      ),
    ).toMatchObject([
      { from: 'TEST2', to: 'Osaka Tower', text: 'TEST2, runway three two left vacated' },
    ]);
  }, 30_000);
});
