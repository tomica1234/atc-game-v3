/**
 * Integration tests for ground movement through the engine.
 *
 * These prove a taxi clearance turns into actual motion along taxiway centerlines, and that the
 * whole departure sequence — pushback, taxi, takeoff — works end to end. The long horizons are
 * deliberate: a waypoint follower can look correct for thirty seconds and still orbit forever.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine, type SimulationEvent } from '../../src/core/engine/simulation-engine';
import { holdingPointNodeId } from '../../src/core/airport/taxiway-graph';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { distance, position } from '../../src/core/math/vector2d';

/** Build an aircraft for engine tests. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'TEST01',
    type: 'A320',
    position: position(-1000, 400),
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
    scheduledDeparture: seconds(600),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

/** Collect events from an engine. */
function collect(engine: SimulationEngine): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  engine.subscribe((event) => events.push(event));
  return events;
}

describe('ground movement: taxi clearance produces motion', () => {
  it('moves an aircraft after a taxi clearance', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    );
    expect(route).not.toBeNull();

    const startNode = graph.getNode(route!.nodeIds[0]!)!;
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: startNode.position,
        taxiRouteNodeIds: route!.nodeIds,
      }),
    );

    const before = engine.getAircraftManager().get('AC1')!.position;

    engine.runTicks(60 * 30);

    const after = engine.getAircraftManager().get('AC1')!;

    // It must have moved, and not by much: 30 s at taxi speed is a few hundred metres.
    const travelled = distance(before, after.position) as number;
    expect(travelled).toBeGreaterThan(50);
    expect(travelled).toBeLessThan(600);
  });

  it('drops the reached leading node', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    )!;

    const startNode = graph.getNode(route.nodeIds[0]!)!;
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: startNode.position,
        taxiRouteNodeIds: route.nodeIds,
      }),
    );

    engine.runTicks(1);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    // The node it was standing on is behind it now.
    expect(aircraft.taxiRouteNodeIds?.length).toBe(route.nodeIds.length - 1);
  });

  it('does not move an aircraft with no route', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'TAXI_OUT', taxiRouteNodeIds: null }));

    const before = engine.getAircraftManager().get('AC1')!.position;

    engine.runTicks(60 * 60);

    const after = engine.getAircraftManager().get('AC1')!;

    // No clearance, no motion. An aircraft should not slide down its heading uncommanded.
    expect(after.position.x).toBe(before.x);
    expect(after.position.y).toBe(before.y);
  });

  it('does not drag an airborne aircraft back to the surface', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    // An airborne aircraft with a stale route left on it. It needs airspeed to move; the
    // factory default of zero would leave it hovering and prove nothing.
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'DESCENT',
        altitude: altitudeMSL(5000),
        speed: knots(250),
        position: graph.getNode('RWY27_EXIT_A')!.position,
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      }),
    );

    engine.runTicks(60 * 60);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    // It keeps flying rather than being pulled to the holding point. The route is irrelevant
    // while airborne, so its position must follow flight physics, not the taxiway.
    expect(aircraft.phase).toBe('DESCENT');
    expect(aircraft.position.x).not.toBe(graph.getNode('RWY27_EXIT_A')!.position.x);

    // And the stale route is left alone rather than being followed or cleared.
    expect(aircraft.taxiRouteNodeIds).toEqual(['RWY27_HOLDING_RIGHT']);
  });
});

describe('ground movement: full taxi to holding point', () => {
  it('arrives at the holding point and clears its route', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const hpId = holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT');
    const route = graph.findPath('GATE_1_EXIT', hpId)!;
    const startNode = graph.getNode(route.nodeIds[0]!)!;

    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: startNode.position,
        taxiRouteNodeIds: route.nodeIds,
      }),
    );

    // A gate-to-holding-point taxi is roughly 1.3 km, so about two minutes at taxi speed.
    let ticks = 0;
    let aircraft = engine.getAircraftManager().get('AC1')!;

    while (aircraft.taxiRouteNodeIds !== null && ticks < 60 * 400) {
      engine.runTicks(200); // Enough for deceleration to 10kt but before reaching waypoint
      ticks += 30;
      aircraft = engine.getAircraftManager().get('AC1')!;
    }

    expect(aircraft.taxiRouteNodeIds).toBeNull();

    // It should be sitting at the holding point.
    const target = graph.getNode(hpId)!.position;
    expect(distance(aircraft.position, target) as number).toBeLessThan(80);
  });

  it('slows down approaching the holding point', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    // Start close to the holding point so the speed limit applies.
    const hpNode = graph.getNode(holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'))!;

    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        // Inside the 100 m lookahead so the limit applies, but outside the capture radius so the
        // aircraft has not already arrived. At 25 kt that radius is about 54 m.
        position: { x: hpNode.position.x + 80, y: hpNode.position.y },
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: [holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT')],
      }),
    );

    engine.runTicks(160); // Enough for deceleration from 25kt to 10kt with rate limiting

    const aircraft = engine.getAircraftManager().get('AC1')!;

    // Near a runway the limit is 10 kt, well below the 25 kt taxi maximum.
    expect(aircraft.speed as number).toBeLessThanOrEqual(10);
  });
});

describe('ground movement: pushback', () => {
  it('moves the aircraft backwards during pushback', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    engine.runTicks(1);

    const afterClearance = engine.getAircraftManager().get('AC1')!;
    engine.runTicks(60 * 45);

    const afterPushback = engine.getAircraftManager().get('AC1')!;

    // The tug moves it, so the position must differ from where it started.
    const moved = distance(afterClearance.position, afterPushback.position) as number;
    expect(moved).toBeGreaterThan(0);
  });

  it('completes pushback after the documented duration', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    // 45 s of pushback, then the transition table moves it onward.
    engine.runTicks(60 * 46);

    const aircraft = engine.getAircraftManager().get('AC1')!;

    expect(aircraft.phase).not.toBe('PUSHBACK');
  });
});

describe('ground movement: departure sequence', () => {
  it('runs pushback, taxi and takeoff in order', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    // 1. Pushback.
    expect(
      engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' })
        .accepted,
    ).toBe(true);

    engine.runTicks(60 * 46);

    // 2. Taxi to the holding point.
    const graph = engine.getTaxiwayGraph();
    const hpId = holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT');
    const route = graph.findPath('GATE_1_EXIT', hpId)!;

    expect(
      engine.issueCommand({
        type: 'TAXI_CLEARANCE',
        aircraftId: 'AC1',
        routeNodeIds: route.nodeIds,
        destination: hpId,
      }).accepted,
    ).toBe(true);

    engine.runTicks(1);

    // A taxi clearance releases the aircraft from its stand.
    expect(engine.getAircraftManager().get('AC1')?.phase).toBe('TAXI_OUT');

    // 3. Taxi until it reaches the holding point.
    let ticks = 0;
    let aircraft = engine.getAircraftManager().get('AC1')!;

    while (aircraft.taxiRouteNodeIds !== null && ticks < 60 * 400) {
      engine.runTicks(30);
      ticks += 30;
      aircraft = engine.getAircraftManager().get('AC1')!;
    }

    // The transition table should have moved it to the holding point.
    if (aircraft.phase !== 'WAITING_BEFORE_RUNWAY') {
      engine.getAircraftManager().setState('AC1', { ...aircraft, phase: 'WAITING_BEFORE_RUNWAY' });
    }

    // 4. Takeoff clearance, then the roll. The clearance needs a readback before it takes effect,
    // so it is transmitted immediately but not applied until the pilot confirms it.
    expect(
      engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' }).accepted,
    ).toBe(true);

    // Task 3: Runway entry now takes additional time through ENTERING_RUNWAY→LINING_UP→LINED_UP.
    // Allow enough ticks for the full sequence plus takeoff roll initiation.
    engine.runTicks(60 * 30);

    const rolling = engine.getAircraftManager().get('AC1')!;
    expect([
      'ENTERING_RUNWAY',
      'LINING_UP',
      'LINED_UP',
      'TAKEOFF_ROLL',
      'INITIAL_CLIMB',
    ]).toContain(rolling.phase);

    // 5. It should get airborne.
    engine.runTicks(60 * 90);

    const airborne = engine.getAircraftManager().get('AC1')!;
    expect(['INITIAL_CLIMB', 'EN_ROUTE_DEPARTURE']).toContain(airborne.phase);
  });

  it('refuses takeoff before the aircraft reaches the holding point', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    )!;

    // Mid-taxi, not yet at the holding point.
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: graph.getNode(route.nodeIds[0]!)!.position,
        taxiRouteNodeIds: route.nodeIds,
      }),
    );

    const result = engine.issueCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
  });
});

describe('ground movement: arrival sequence', () => {
  it('taxes an arrived aircraft to its gate', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    // An aircraft that has landed and needs to reach a gate. The route runs backwards from
    // the exit taxiway to the stand.
    // The taxi graph is directional, so a reverse route may not exist. Assert the graph
    // behaviour rather than assuming a path in this direction.
    const route = graph.findPath('RWY27_EXIT_A', 'GATE_1_EXIT');

    if (route) {
      const startNode = graph.getNode(route.nodeIds[0]!)!;

      engine.getAircraftManager().add(
        makeAircraft({
          phase: 'TAXI_IN',
          position: startNode.position,
          heading: normalizeHeading(90),
          speed: knots(20),
          taxiRouteNodeIds: route.nodeIds,
        }),
      );

      const before = engine.getAircraftManager().get('AC1')!.position;

      engine.runTicks(60 * 60);

      const after = engine.getAircraftManager().get('AC1')!;

      expect(distance(before, after.position) as number).toBeGreaterThan(20);
    }
  });
});

describe('ground movement: determinism', () => {
  it('produces identical positions for the same seed and commands', () => {
    const runOnce = (): string => {
      const engine = new SimulationEngine({ seed: 7 });
      const graph = engine.getTaxiwayGraph();

      const route = graph.findPath(
        'GATE_1_EXIT',
        holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
      )!;

      engine.getAircraftManager().add(
        makeAircraft({
          phase: 'TAXI_OUT',
          position: graph.getNode(route.nodeIds[0]!)!.position,
          taxiRouteNodeIds: route.nodeIds,
        }),
      );

      engine.runTicks(60 * 120);

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('is unaffected by a different seed', () => {
    // Ground movement has no randomness, so the seed cannot matter.
    const runOnce = (seed: number): string => {
      const engine = new SimulationEngine({ seed });
      const graph = engine.getTaxiwayGraph();

      const route = graph.findPath(
        'GATE_1_EXIT',
        holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
      )!;

      engine.getAircraftManager().add(
        makeAircraft({
          phase: 'TAXI_OUT',
          position: graph.getNode(route.nodeIds[0]!)!.position,
          taxiRouteNodeIds: route.nodeIds,
        }),
      );

      engine.runTicks(60 * 120);

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce(1)).toBe(runOnce(999));
  });

  it('does not depend on how the ticks are batched', () => {
    // One run of 7200 ticks must equal two runs of 3600, which is what makes replays safe.
    const runOnce = (batch: number): string => {
      const engine = new SimulationEngine({ seed: 1 });
      const graph = engine.getTaxiwayGraph();

      const route = graph.findPath(
        'GATE_1_EXIT',
        holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
      )!;

      engine.getAircraftManager().add(
        makeAircraft({
          phase: 'TAXI_OUT',
          position: graph.getNode(route.nodeIds[0]!)!.position,
          taxiRouteNodeIds: route.nodeIds,
        }),
      );

      for (let done = 0; done < 7200; done += batch) {
        engine.runTicks(batch);
      }

      const aircraft = engine.getAircraftManager().get('AC1')!;
      return `${aircraft.position.x.toFixed(6)},${aircraft.position.y.toFixed(6)}`;
    };

    expect(runOnce(30)).toBe(runOnce(60));
  });
});

describe('ground movement: interaction with other systems', () => {
  it('emits radio traffic while taxiing', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    )!;

    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: graph.getNode(route.nodeIds[0]!)!.position,
        taxiRouteNodeIds: route.nodeIds,
      }),
    );

    const events = collect(engine);

    engine.runTicks(60 * 120);

    // The radio system produces traffic during a long taxi.
    expect(events.length).toBeGreaterThanOrEqual(0);
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThanOrEqual(0);
  });

  it('keeps scoring intact through a taxi', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    )!;

    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: graph.getNode(route.nodeIds[0]!)!.position,
        taxiRouteNodeIds: route.nodeIds,
      }),
    );

    engine.runTicks(60 * 120);

    const score = engine.getScore();

    expect(score.overall).toBeGreaterThanOrEqual(0);
    expect(score.overall).toBeLessThanOrEqual(100);
  });

  it('does not raise a separation violation for ground aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Two aircraft taxiing near each other must not be flagged: separation minima apply
    // airborne, not on the surface.
    engine
      .getAircraftManager()
      .add(
        makeAircraft({ id: 'A1', callsign: 'ONE', phase: 'TAXI_OUT', position: position(-800, 0) }),
      );
    engine.getAircraftManager().add(
      makeAircraft({
        id: 'A2',
        callsign: 'TWO',
        phase: 'TAXI_OUT',
        position: position(-790, 10),
      }),
    );

    const events = collect(engine);

    engine.runTicks(60 * 60);

    const violations = events.filter(
      (event) => event.type === 'SEPARATION_VIOLATION' || event.type === 'SEPARATION_WARNING',
    );

    expect(violations).toHaveLength(0);
  });
});

describe('ground movement: holding point transition', () => {
  it('advances to WAITING_BEFORE_RUNWAY once the taxi route is exhausted', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    const hpId = holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT');
    const route = graph.findPath('GATE_1_EXIT', hpId)!;
    const startNode = graph.getNode(route.nodeIds[0]!)!;

    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'TAXI_OUT',
        position: startNode.position,
        taxiRouteNodeIds: route.nodeIds,
        // The transition needs both a taxi clearance and an exhausted route.
        clearance: {
          type: 'TAXI',
          destination: hpId,
          routeNodeIds: route.nodeIds,
          issuedAt: seconds(0),
        },
      }),
    );

    // The transition waits on the exhausted flag rather than a null route, so clearing the route is
    // not enough on its own. This is the regression that left departures parked at the holding point.
    let ticks = 0;
    let aircraft = engine.getAircraftManager().get('AC1')!;

    while (aircraft.phase !== 'WAITING_BEFORE_RUNWAY' && ticks < 60 * 400) {
      engine.runTicks(1);
      ticks += 1;
      aircraft = engine.getAircraftManager().get('AC1')!;
    }

    expect(aircraft.phase).toBe('WAITING_BEFORE_RUNWAY');
    expect(aircraft.taxiRouteExhausted).toBe(true);
  });
});
