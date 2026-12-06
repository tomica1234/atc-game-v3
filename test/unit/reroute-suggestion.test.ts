import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import type { ScenarioDefinition } from '../../src/core/scenario/scenario-schema';

function makeScenario(): ScenarioDefinition {
  return {
    id: 'reroute-test',
    name: 'Reroute Test',
    nameJa: '経路変更テスト',
    description: 'Test scenario for reroute suggestions.',
    briefingText: [],
    airportId: 'FAKE',
    activeRunways: ['RWY27'],
    startTime: 0,
    endTime: 3600,
    estimatedDurationMinutes: 60,
    difficulty: 'easy',
    weather: {
      visibility: 9999,
      windDirection: 270,
      windSpeed: 5,
      temperature: 15,
      conditions: 'CLEAR',
    },
    aircraftSchedule: [
      {
        aircraftId: 'AC1',
        callsign: 'TST001',
        airline: 'JL',
        type: 'A320',
        operation: 'DEPARTURE',
        scheduledDeparture: 60,
        initialGate: 'GATE_1',
        priority: 'NORMAL',
        fuelState: 'FULL',
      },
    ],
    objectives: [],
    successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 0 },
    tags: ['test'],
  };
}

describe('reroute suggestion', () => {
  it('emits REROUTE_SUGGESTED after a hold exceeds the threshold', () => {
    const engine = new SimulationEngine({
      seed: 1,
      airport: SAKURA_AIRPORT,
    });
    engine.loadScenario(makeScenario());

    const events: { type: string; aircraftId?: string }[] = [];
    engine.subscribe((e) => events.push(e));

    // Let the aircraft spawn and reach AT_GATE.
    engine.runTicks(120);

    // Approve pushback so it taxis.
    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'RIGHT' });
    engine.runTicks(60 * 50);

    // Issue a taxi clearance through the graph so the aircraft has a route.
    const graph = engine.getTaxiwayGraph();
    // GATE_1 is a stand id; the graph node for it is GATE_1_EXIT.
    const gateNode = graph.getNode('GATE_1_EXIT');
    const nodeIds = graph.getNodeIds();
    const targetNodeId = nodeIds[nodeIds.length - 1]!;
    expect(gateNode).not.toBeNull();

    const route = graph.findCandidateRoutes('GATE_1_EXIT', targetNodeId, 1);
    expect(route.length).toBeGreaterThan(0);

    engine.issueCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC1',
      routeNodeIds: route[0]!.nodeIds,
      destination: targetNodeId,
    });

    engine.runTicks(60);

    // Stop it.
    const stopResult = engine.issueCommand({ type: 'STOP_TAXI', aircraftId: 'AC1' });
    expect(stopResult.accepted).toBe(true);

    // Run past the 45-second threshold.
    engine.runTicks(60 * 50);

    const reroute = events.find((e) => e.type === 'REROUTE_SUGGESTED');
    expect(reroute).toBeDefined();
    expect(reroute!.aircraftId).toBe('AC1');
  });
});
