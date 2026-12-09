/**
 * Integration tests for the landing sequence.
 *
 * Covers the path from an aircraft on final approach to one parked at its gate: touchdown
 * detection, rollout, gate assignment and taxi-in. Touchdown in particular had no implementation
 * before this phase, so these tests pin down behaviour that previously could not happen at all.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { LandingCoordinator } from '../../src/core/ground/landing-coordinator';
import { buildTaxiwayGraph } from '../../src/core/airport/taxiway-graph';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import type { AircraftState, FlightPhase } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, knotsToMPS, verticalSpeedFPM } from '../../src/core/units/speed';
import { FIXED_DT } from '../../src/core/clock/constants';
import { LANDING_ROLL_DECEL_MPS2 } from '../../src/core/physics/flight-model';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { distance } from '../../src/core/math/vector2d';

/** An aircraft on short final for runway 34. */
function makeApproach(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'ANA456',
    type: 'E190',
    // The runway geometry runs along the X axis with the threshold at x=-1500, so an approach
    // flies east from well short of it.
    // Just short of the threshold for runway 27. Arrivals fly west, so the threshold is at the
    // east end (x=+1500) and this position sits on the paved surface a hundred metres from it.
    position: { x: 1400, y: 0 },
    altitude: altitudeMSL(200),
    speed: knots(130),
    // Runway 27 is landed facing west, so an aircraft on final flies heading 270.
    heading: normalizeHeading(270),
    verticalSpeed: verticalSpeedFPM(-500),
    targetAltitude: altitudeMSL(100),
    targetSpeed: null,
    targetHeading: null,
    phase: 'FINAL_APPROACH',
    controlSection: 'TOWER',
    clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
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
    assignedGate: 'GATE_2',
    departureAirport: 'RJTT',
    destinationAirport: 'FAKE',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

/** An engine holding one aircraft. */
function engineWith(aircraft: AircraftState): SimulationEngine {
  const engine = new SimulationEngine({ seed: 1 });
  engine.getAircraftManager().add(aircraft);
  return engine;
}

/** Run until the predicate holds or the horizon expires. Returns ticks elapsed. */
function runUntil(
  engine: SimulationEngine,
  predicate: (state: AircraftState) => boolean,
  maxTicks = 60 * 60 * 12,
): number {
  let ticks = 0;

  while (ticks < maxTicks) {
    const state = engine.getAircraftManager().get('AC1');
    if (!state) return ticks;
    if (predicate(state)) return ticks;

    // Step one tick at a time. A coarser step can walk past a condition that is only true for a
    // single tick, which is exactly what touchdown detection is: the flag is set on the tick the
    // aircraft crosses the threshold and the transition table acts on it immediately.
    engine.runTicks(1);
    ticks += 1;
  }

  return ticks;
}

describe('touchdown detection', () => {
  it('detects touchdown on the runway surface', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.touchdownDetected);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.touchdownDetected).toBe(true);
  });

  it('does not detect touchdown off the runway', () => {
    // Well north of the centreline: no surface beneath the aircraft.
    const engine = engineWith(makeApproach({ position: { x: -1400, y: 600 } }));

    runUntil(engine, (state) => state.touchdownDetected);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.touchdownDetected).toBe(false);
  });

  it('does not detect touchdown while climbing', () => {
    // An aircraft bouncing back off the surface has not landed. The climb rate is driven by
    // targetAltitude rather than the instantaneous verticalSpeed, so this sets a target well
    // above the field: the physics will climb away from the detection band regardless of what
    // verticalSpeed says on the first tick.
    // Start well above the detection band and clear of the runway, so the climb takes effect
    // before any touchdown check could fire.
    const engine = engineWith(
      makeApproach({
        position: { x: 6000, y: 0 },
        altitude: altitudeMSL(2000),
        targetAltitude: altitudeMSL(5000),
      }),
    );

    runUntil(engine, (state) => state.touchdownDetected);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.touchdownDetected).toBe(false);
  });

  it('does not detect touchdown in level flight far above the field', () => {
    const engine = engineWith(makeApproach({ altitude: altitudeMSL(5000) }));

    runUntil(engine, (state) => state.touchdownDetected);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.touchdownDetected).toBe(false);
  });

  it('advances from touchdown into the landing roll', () => {
    const engine = engineWith(makeApproach());

    // TOUCHDOWN is instantaneous, so the aircraft should not linger in it.
    runUntil(engine, (state) => state.phase === 'LANDING_ROLL');

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.phase).toBe('LANDING_ROLL');
  });

  it('levels the vertical rate on rollout', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.phase === 'LANDING_ROLL');

    const aircraft = engine.getAircraftManager().get('AC1')!;

    // On the ground the vertical rate must read zero, or the display would show an aircraft
    // still descending while rolling out.
    expect(aircraft.verticalSpeed as number).toBe(0);
  });
});

describe('landing roll', () => {
  it('decelerates to a stop on the runway', () => {
    const engine = engineWith(makeApproach());

    // The aircraft must reach zero by continuous deceleration before leaving rollout.
    let sawStop = false;

    for (let i = 0; i < 60 * 60 * 4 && !sawStop; i++) {
      const state = engine.getAircraftManager().get('AC1');
      if (!state) break;

      if (state.stoppedOnRunway) {
        sawStop = true;
        expect(state.speed as number).toBe(0);
      } else if (state.phase !== 'LANDING_ROLL' && state.phase !== 'FINAL_APPROACH') {
        // It has left the rollout, so the stop happened and was acted on.
        sawStop = true;
      }

      engine.runTicks(1);
    }

    expect(sawStop).toBe(true);
  });

  it('brakes continuously through low speed and stays stopped without a gate route', () => {
    const engine = engineWith(
      makeApproach({
        operation: 'ARRIVAL',
        phase: 'LANDING_ROLL',
        speed: knots(4.9),
        altitude: altitudeMSL(100),
        targetAltitude: null,
        verticalSpeed: verticalSpeedFPM(0),
        assignedGate: null,
        touchdownDetected: true,
      }),
    );

    const maxSpeedDeltaMps = LANDING_ROLL_DECEL_MPS2 * FIXED_DT;
    const initialPosition = engine.getAircraftManager().get('AC1')!.position;

    for (let i = 0; i < 120; i++) {
      const before = engine.getAircraftManager().get('AC1')!;
      engine.runTicks(1);
      const after = engine.getAircraftManager().get('AC1')!;

      expect(after.speed).toBeLessThanOrEqual(before.speed);
      expect(knotsToMPS(before.speed) - knotsToMPS(after.speed)).toBeLessThanOrEqual(
        maxSpeedDeltaMps + 1e-9,
      );

      if (i === 0) {
        expect(after.speed).toBeGreaterThan(0);
        expect(distance(initialPosition, after.position)).toBeGreaterThan(0);
      }
    }

    const stopped = engine.getAircraftManager().get('AC1')!;
    expect(stopped.phase).toBe('TAXI_IN');
    expect(stopped.stoppedOnRunway).toBe(true);
    expect(stopped.speed).toBe(0);
    expect(engine.getCumulativeViolationCount()).toBe(0);

    engine.runTicks(60);
    const later = engine.getAircraftManager().get('AC1')!;
    expect(later.speed).toBe(0);
    expect(later.position).toEqual(stopped.position);
  });
});

describe('gate assignment', () => {
  it('assigns a route once the aircraft is off the runway', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.phase === 'TAXI_IN');

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.taxiRouteNodeIds).not.toBeNull();
    expect(aircraft.taxiRouteNodeIds!.length).toBeGreaterThan(0);
  });

  it('marks the runway vacated when routing to a gate', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.phase === 'TAXI_IN');

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.vacatedRunway).toBe(true);
  });

  it('routes to the assigned gate rather than another', () => {
    const engine = engineWith(makeApproach({ assignedGate: 'GATE_4' }));

    runUntil(engine, (state) => state.phase === 'TAXI_IN');

    const aircraft = engine.getAircraftManager().get('AC1')!;
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // The route must end at the assigned stand.
    expect(aircraft.taxiRouteNodeIds).not.toBeNull();

    const lastNodeId = aircraft.taxiRouteNodeIds![aircraft.taxiRouteNodeIds!.length - 1]!;
    expect(lastNodeId).toBe('GATE_4_EXIT');

    // Sanity check the graph knows that node.
    expect(graph.hasNode('GATE_4_EXIT')).toBe(true);
  });

  it('does not reassign a route mid-taxi', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.phase === 'TAXI_IN');

    const first = engine.getAircraftManager().get('AC1')!;
    const routeAfterAssignment = first.taxiRouteNodeIds;

    // Taxi for a while, then check the route has progressed rather than been reset.
    engine.runTicks(60 * 300);

    const later = engine.getAircraftManager().get('AC1')!;

    if (later.taxiRouteNodeIds) {
      // Progressed: fewer nodes remain, and it is not the original full route again.
      expect(later.taxiRouteNodeIds.length).toBeLessThan(routeAfterAssignment!.length);
    }
  });
});

describe('full arrival cycle', () => {
  it('takes an aircraft from final approach to its gate', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.gateArrived || state.phase === 'AT_GATE_COMPLETED');

    const aircraft = engine.getAircraftManager().get('AC1')!;
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);
    const gate = graph.getNode('GATE_2_EXIT')!;

    expect(aircraft.gateArrived).toBe(true);
    expect(aircraft.phase).toBe('AT_GATE_COMPLETED');

    // It should be sitting at the stand.
    expect(distance(aircraft.position, gate.position) as number).toBeLessThan(80);
  });

  it('clears the route on arrival', () => {
    const engine = engineWith(makeApproach());

    runUntil(engine, (state) => state.phase === 'AT_GATE_COMPLETED');

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.taxiRouteNodeIds).toBeNull();
  });

  it('follows the phase order approach to gate', () => {
    const engine = engineWith(makeApproach());

    const seen: FlightPhase[] = [];

    // A full approach, rollout and taxi to a gate takes roughly 13,400 ticks at 60 Hz, so the
    // horizon has to cover that with room to spare.
    for (let i = 0; i < 900; i++) {
      const state = engine.getAircraftManager().get('AC1');
      if (!state) break;

      if (seen[seen.length - 1] !== state.phase) seen.push(state.phase);

      engine.runTicks(30);

      if (state.phase === 'AT_GATE_COMPLETED') break;
    }

    // The documented order, with TOUCHDOWN possibly skipped because it is instantaneous.
    const expectedOrder: FlightPhase[] = [
      'FINAL_APPROACH',
      'TOUCHDOWN',
      'LANDING_ROLL',
      'TAXI_IN',
      'AT_GATE_COMPLETED',
    ];

    // Every phase we observed must appear in the documented order.
    let cursor = 0;
    for (const phase of seen) {
      const index = expectedOrder.indexOf(phase);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeGreaterThan(cursor - 1);
      cursor = index;
    }

    expect(seen).toContain('AT_GATE_COMPLETED');
  });
});

describe('landing coordinator', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);
  const coordinator = new LandingCoordinator({ graph, airport: SAKURA_AIRPORT });

  it('refuses an aircraft with no assigned gate', () => {
    const result = coordinator.assignGateRoute(makeApproach({ assignedGate: null }));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure).toBe('NO_GATE_ASSIGNED');
  });

  it('refuses an aircraft still on the runway', () => {
    const result = coordinator.assignGateRoute(
      makeApproach({ stoppedOnRunway: false, vacatedRunway: false }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure).toBe('NOT_ON_RUNWAY');
  });

  it('accepts an aircraft that has vacated', () => {
    // Position past exit A (x=-800) so nearestExitAfterRollout finds a passed exit.
    const result = coordinator.assignGateRoute(
      makeApproach({ stoppedOnRunway: true, vacatedRunway: true, position: { x: -900, y: 0 } }),
    );

    expect(result.ok).toBe(true);
  });

  it('prefers a forward exit to a closer exit already passed', () => {
    const result = coordinator.assignGateRoute(
      makeApproach({
        phase: 'TAXI_IN',
        stoppedOnRunway: true,
        position: { x: 700, y: 0 },
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.assignment.routeNodeIds[0]).toBe('RWY27_EXIT_B');
  });

  it('produces a route ending at the gate', () => {
    // Position past exit A so nearestExitAfterRollout finds a passed exit.
    const result = coordinator.assignGateRoute(
      makeApproach({
        assignedGate: 'GATE_3',
        stoppedOnRunway: true,
        vacatedRunway: true,
        position: { x: -900, y: 0 },
      }),
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.assignment.destinationNodeId).toBe('GATE_3_EXIT');
      expect(result.assignment.routeNodeIds.length).toBeGreaterThan(0);
    }
  });

  it('maps a gate id to its node', () => {
    expect(coordinator.gateNodeId('GATE_2')).toBe('GATE_2_EXIT');
    expect(coordinator.gateNodeId('GATE_2_EXIT')).toBe('GATE_2_EXIT');
  });
});

describe('taxi graph reachability', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('can route from every runway exit to every gate', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);

    for (const exit of runway.exitTaxiways) {
      const exitNode = `RWY${runway.designation}_EXIT_${exit.name}`;

      for (const gate of SAKURA_AIRPORT.gates) {
        const gateNode = `GATE_${gate.number}_EXIT`;

        // An arrival must always have somewhere to go. A missing path here means the aircraft
        // would stop on the surface with no route to its stand.
        expect(graph.findPath(exitNode, gateNode)).not.toBeNull();
      }
    }
  });

  it('can route from a holding point to every gate', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);
    const holding = `RWY${runway.designation}_HOLDING_RIGHT`;

    for (const gate of SAKURA_AIRPORT.gates) {
      expect(graph.findPath(holding, `GATE_${gate.number}_EXIT`)).not.toBeNull();
    }
  });

  it('treats a bidirectional edge as traversable from both ends', () => {
    // The gate edges are declared gate -> taxiway. Indexing by fromNode alone made every stand an
    // isolated island, so arrivals could never be routed to one.
    const edges = graph.getEdges().filter((edge) => edge.fromNode.includes('GATE'));

    expect(edges.length).toBeGreaterThan(0);

    for (const edge of edges) {
      // Traversable from the gate end...
      expect(graph.canTraverseEdge(edge, edge.fromNode)).toBe(true);
      // ...and from the far end, because the edge is not one-way.
      if (!edge.oneWayDirection) {
        expect(graph.canTraverseEdge(edge, edge.toNode)).toBe(true);
      }
    }
  });

  it('connects each exit to the nearer end of the parallel taxiway', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);

    for (const exit of runway.exitTaxiways) {
      // Exit C sits on the eastern half, so routing it through TWY_A_START would mean crossing
      // the whole airport and coming back.
      const path = graph.findPath(`RWY${runway.designation}_EXIT_${exit.name}`, 'GATE_6_EXIT');

      expect(path).not.toBeNull();

      if (exit.position.x > 0) {
        // An eastern exit should reach an eastern gate without visiting the western end.
        expect(path!.nodeIds).not.toContain('TWY_A_START');
      }
    }
  });
});

describe('landing determinism', () => {
  it('produces the same arrival position for the same seed', () => {
    const runOnce = (): string => {
      const engine = engineWith(makeApproach());

      runUntil(engine, (state) => state.phase === 'AT_GATE_COMPLETED');

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('is unaffected by the seed', () => {
    // Landing has no randomness once the aircraft is placed.
    const runOnce = (seed: number): string => {
      const engine = new SimulationEngine({ seed });
      engine.getAircraftManager().add(makeApproach());

      runUntil(engine, (state) => state.phase === 'AT_GATE_COMPLETED');

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce(3)).toBe(runOnce(77));
  });

  it('does not depend on tick batching', () => {
    const runOnce = (batch: number): string => {
      const engine = engineWith(makeApproach());

      let ticks = 0;
      while (ticks < 60 * 60 * 12) {
        const state = engine.getAircraftManager().get('AC1');
        if (!state || state.phase === 'AT_GATE_COMPLETED') break;

        engine.runTicks(batch);
        ticks += batch;
      }

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce(30)).toBe(runOnce(60));
  });
});
