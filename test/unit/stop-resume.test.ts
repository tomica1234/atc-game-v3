import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';

function scenario() {
  return parseScenario({
    id: 'stop-test',
    name: 'Stop Test',
    description: 'Tests stop and resume.',
    briefingText: ['Test.'],
    airportId: 'FAKE',
    activeRunways: ['RWY27'],
    startTime: 0,
    endTime: 3600,
    estimatedDurationMinutes: 30,
    difficulty: 'easy',
    weather: { visibility: 10000, windDirection: 270, windSpeed: 8, conditions: 'CLEAR' },
    aircraftSchedule: [
      {
        aircraftId: 'STP1',
        callsign: 'STP1',
        airline: 'JL',
        type: 'A320',
        operation: 'DEPARTURE',
        scheduledDeparture: 0,
        initialGate: 'GATE_1',
        priority: 'NORMAL',
        fuelState: 'FULL',
      },
    ],
    objectives: [{ id: 'OBJ', description: 'Test', type: 'PRIMARY' }],
    successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 3 },
    tags: ['test'],
  } as const);
}

describe('stop and resume taxi', () => {
  it('freezes an aircraft on STOP_TAXI and releases it on RESUME_TAXI', () => {
    const engine = new SimulationEngine({ seed: 3 });
    engine.loadScenario(scenario());

    // Let the scenario manager spawn the aircraft first.
    engine.runTicks(60);

    // Push back. The phase machine moves AT_GATE -> PUSHBACK -> TAXI_OUT over time.
    const pushResult = engine.issueCommand({
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'STP1',
      direction: 'RIGHT',
    });
    expect(pushResult.accepted).toBe(true);
    engine.runTicks(60 * 30);

    const afterPushback = engine.getAircraftManager().get('STP1')!;
    expect(['PUSHBACK', 'TAXI_OUT']).toContain(afterPushback.phase);

    // Build a connected route with the graph's own candidate finder, from the node
    // nearest the aircraft to the last node in the graph.
    const graph = engine.getTaxiwayGraph();
    const ids = graph.getNodeIds();
    const from = ids[0]!;
    const to = ids[ids.length - 1]!;
    const candidates = graph.findCandidateRoutes(from, to, 1);
    expect(candidates.length).toBeGreaterThan(0);

    const taxiResult = engine.issueCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: 'STP1',
      routeNodeIds: candidates[0]!.nodeIds,
      destination: 'HOLD',
    });
    expect(taxiResult.accepted).toBe(true);
    engine.runTicks(60 * 10);

    const before = engine.getAircraftManager().get('STP1')!;
    expect(before.taxiStopped).toBe(false);

    // Stop. A.2: STOP_TAXI triggers continuous deceleration, not an instant freeze.
    // Run enough ticks for the aircraft to come to a complete stop before checking position.
    const stopResult = engine.issueCommand({ type: 'STOP_TAXI', aircraftId: 'STP1' });
    expect(stopResult.accepted).toBe(true);

    // Wait for deceleration to complete (speed reaches ~0). At typical taxi speeds
    // with braking rate ~5 m/s², this takes roughly 60-120 ticks depending on speed.
    engine.runTicks(180);

    const stopped = engine.getAircraftManager().get('STP1')!;
    expect(stopped.taxiStopped).toBe(true);
    // Verify the aircraft has actually stopped (speed near zero).
    expect(stopped.speed).toBeLessThan(1);

    // Position must not change while fully stopped.
    const posAtStop = { ...stopped.position };
    engine.runTicks(60);
    const stillStopped = engine.getAircraftManager().get('STP1')!;
    expect(stillStopped.position.x).toBeCloseTo(posAtStop.x, 1);
    expect(stillStopped.position.y).toBeCloseTo(posAtStop.y, 1);

    // Resume.
    const resumeResult = engine.issueCommand({ type: 'RESUME_TAXI', aircraftId: 'STP1' });
    expect(resumeResult.accepted).toBe(true);
    engine.runTicks(60);

    const resumed = engine.getAircraftManager().get('STP1')!;
    expect(resumed.taxiStopped).toBe(false);

    // It should have moved again.
    const moved =
      Math.abs(resumed.position.x - posAtStop.x) > 0.5 ||
      Math.abs(resumed.position.y - posAtStop.y) > 0.5;
    expect(moved).toBe(true);
  });

  it('rejects stop when the aircraft is not taxiing', () => {
    const engine = new SimulationEngine({ seed: 3 });
    engine.loadScenario(scenario());

    // Aircraft is at the gate, phase AT_GATE — stop should be refused.
    const result = engine.issueCommand({ type: 'STOP_TAXI', aircraftId: 'STP1' });
    expect(result.accepted).toBe(false);
  });
});
