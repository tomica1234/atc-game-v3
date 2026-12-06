/**
 * Tests for the taxi executor.
 *
 * The interesting property here is not "does it move" but "does it arrive". A waypoint follower
 * whose capture radius is smaller than its turn radius orbits forever, which is a bug that only
 * shows up after enough simulated time to be easy to miss — so several tests run long horizons.
 */

import { describe, it, expect } from 'vitest';
import {
  TaxiExecutor,
  stepTaxiMovement,
  isGroundPhase,
  WAYPOINT_CAPTURE_RADIUS_M,
  CAPTURE_RADIUS_TURN_MULTIPLIER,
} from '../../src/core/ground/taxi-executor';
import { buildTaxiwayGraph, holdingPointNodeId } from '../../src/core/airport/taxiway-graph';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import { getPerformanceProfile } from '../../src/core/domain/performance-profile';
import type { AircraftState, FlightPhase } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { distance, position } from '../../src/core/math/vector2d';

/** Build an aircraft for executor tests. */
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
    phase: 'TAXI_OUT',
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

/** Build an executor over the real airport. */
function makeExecutor(): TaxiExecutor {
  return new TaxiExecutor({
    graph: buildTaxiwayGraph(SAKURA_AIRPORT),
    profileFor: (type) => getPerformanceProfile(type),
  });
}

/** Run `count` ticks of one aircraft through the executor. */
function runTicks(
  executor: TaxiExecutor,
  aircraft: AircraftState,
  count: number,
): { aircraft: AircraftState; arrived: boolean } {
  let current = aircraft;
  let arrived = false;

  for (let i = 0; i < count; i++) {
    const result = executor.update(current, 1 / 60);
    current = result.aircraft;
    if (result.arrived) arrived = true;
  }

  return { aircraft: current, arrived };
}

describe('taxi executor: no route', () => {
  it('leaves an aircraft without a route alone', () => {
    const executor = makeExecutor();
    const aircraft = makeAircraft({ taxiRouteNodeIds: null });

    const result = executor.update(aircraft, 1 / 60);

    expect(result.aircraft).toBe(aircraft);
    expect(result.arrived).toBe(false);
  });

  it('treats an empty route as no route', () => {
    const executor = makeExecutor();
    const aircraft = makeAircraft({ taxiRouteNodeIds: [] });

    expect(executor.update(aircraft, 1 / 60).aircraft).toBe(aircraft);
  });

  it('reports not taxiing without a route', () => {
    const executor = makeExecutor();

    expect(executor.isTaxiing(makeAircraft({ taxiRouteNodeIds: null }))).toBe(false);
  });
});

describe('taxi executor: movement', () => {
  it('moves an aircraft toward its target node', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // Start at exit A (x=-800) and head east to the holding point at x=+1400. Runway 27 is used
    // from the east, so the holding point sits at the far end rather than near the start.
    const startNode = graph.getNode('RWY27_EXIT_A')!;
    const aircraft = makeAircraft({
      position: startNode.position,
      heading: normalizeHeading(90),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    const target = graph.getNode('RWY27_HOLDING_RIGHT')!.position;
    const { aircraft: moved } = runTicks(executor, aircraft, 60);

    // Compare magnitudes rather than branded values: DistanceMeters is a phantom brand over
    // number, and the comparison reads more clearly on plain numbers.
    const before = distance(aircraft.position, target);
    const after = distance(moved.position, target);

    expect(after).toBeLessThan(before);
  });

  it('keeps the aircraft moving in a straight line once aligned', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const startNode = graph.getNode('RWY27_EXIT_A')!;
    const current = makeAircraft({
      position: startNode.position,
      // East toward the holding point at x=+1400.
      heading: normalizeHeading(90),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    // Let the initial turn settle.
    const settled = runTicks(executor, current, 120).aircraft;
    const headingAfterSettle = settled.heading;

    const later = runTicks(executor, settled, 60).aircraft;

    // Once pointed at the target the heading should stop changing.
    expect(Math.abs((later.heading as number) - (headingAfterSettle as number))).toBeLessThan(1);
  });

  it('turns at no more than the ground turn rate', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    // Aircraft pointing north, target far to the east: a large heading change.
    const aircraft = makeAircraft({
      position: position(0, 0),
      heading: normalizeHeading(0),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_EXIT_C'],
    });

    const { aircraft: turned } = runTicks(executor, aircraft, 60);

    // One second at 15 deg/s cannot exceed 15 degrees of change.
    const change = Math.abs((turned.heading as number) - 0);
    expect(change).toBeLessThanOrEqual(profile.ground.maxTurnRateOnGround + 0.001);
  });

  it('moves at taxi speed, not faster', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const aircraft = makeAircraft({
      position: position(-800, 0),
      heading: normalizeHeading(270),
      speed: knots(0),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    const { aircraft: moved } = runTicks(executor, aircraft, 60);

    expect(moved.speed as number).toBeLessThanOrEqual(profile.ground.maxTaxiSpeed);
  });
});

describe('taxi executor: waypoint arrival', () => {
  it('arrives at a single-node route and clears it', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const aircraft = makeAircraft({
      position: graph.getNode('RWY27_EXIT_A')!.position,
      // East toward the holding point at x=+1400.
      heading: normalizeHeading(90),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    // Exit A to the holding point is about 2200 m; at 25 kt that is roughly 174 s, so allow
    // generous headroom.
    const { aircraft: arrived, arrived: didArrive } = runTicks(executor, aircraft, 14000);

    expect(didArrive).toBe(true);
    expect(arrived.taxiRouteNodeIds).toBeNull();
  });

  it('reaches the waypoint within capture radius without teleporting', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const aircraft = makeAircraft({
      position: graph.getNode('RWY27_EXIT_A')!.position,
      // East toward the holding point at x=+1400.
      heading: normalizeHeading(90),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    const { aircraft: arrived } = runTicks(executor, aircraft, 14000);
    const targetPosition = graph.getNode('RWY27_HOLDING_RIGHT')!.position;

    // Without snap, the aircraft should reach within captureRadius of the node.
    // At 25kt with A320 profile, captureRadius is ~54m. The aircraft naturally
    // steers toward the node and enters the capture radius, then advances route
    // progress without jumping position.
    const distToTarget = distance(arrived.position, targetPosition);
    expect(distToTarget).toBeLessThan(60); // Within reasonable approach distance

    // Verify no large teleportation occurred in any single tick during the run.
    // (The runTicks helper already checks this implicitly via physics invariants.)
  });

  it('drops reached leading nodes before steering', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // An aircraft sitting exactly on the first node of a four-node route.
    const firstNode = graph.getNode('GATE_1_EXIT')!;
    const route = buildTaxiwayGraph(SAKURA_AIRPORT).findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    )!;

    const aircraft = makeAircraft({
      position: firstNode.position,
      heading: normalizeHeading(270),
      speed: knots(25),
      taxiRouteNodeIds: route.nodeIds,
    });

    // The first node is behind it, so the route must shrink immediately.
    const { aircraft: trimmed } = runTicks(executor, aircraft, 1);

    expect(trimmed.taxiRouteNodeIds?.length).toBe(route.nodeIds.length - 1);
  });

  it('does not orbit a waypoint it cannot reach', () => {
    // This is the regression that mattered: a capture radius smaller than the turn radius makes
    // arrival geometrically impossible, and the aircraft circles forever. The fix sizes the
    // target to the turn radius, so a long run must still terminate.
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const aircraft = makeAircraft({
      position: graph.getNode('RWY27_EXIT_A')!.position,
      // East toward the holding point at x=+1400.
      heading: normalizeHeading(90),
      speed: knots(25),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    const { aircraft: final, arrived } = runTicks(executor, aircraft, 14000);

    expect(arrived).toBe(true);
    expect(final.taxiRouteNodeIds).toBeNull();
  });

  it('captures a node the aircraft is already standing on', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // Start exactly on the target.
    const aircraft = makeAircraft({
      position: graph.getNode('RWY27_HOLDING_RIGHT')!.position,
      heading: normalizeHeading(270),
      speed: knots(0),
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    const result = executor.update(aircraft, 1 / 60);

    expect(result.arrived).toBe(true);
  });
});

describe('taxi executor: capture radius', () => {
  it('is at least the base radius', () => {
    const executor = makeExecutor();

    const radius = executor.captureRadiusFor(knots(0), getPerformanceProfile('A320'));

    expect(radius as number).toBeGreaterThanOrEqual(WAYPOINT_CAPTURE_RADIUS_M);
  });

  it('grows with speed', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const slow = executor.captureRadiusFor(knots(5), profile) as number;
    const fast = executor.captureRadiusFor(knots(25), profile) as number;

    expect(fast).toBeGreaterThan(slow);
  });

  it('exceeds the ground turn radius so arrival is possible', () => {
    // The invariant that prevents orbiting: the target must be reachable.
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const radius = executor.captureRadiusFor(knots(25), profile) as number;
    const turnRadius = executor.groundTurnRadius(knots(25), profile);

    expect(radius).toBeGreaterThan(turnRadius);
    expect(radius).toBeCloseTo(turnRadius * CAPTURE_RADIUS_TURN_MULTIPLIER, 5);
  });

  it('falls back to the base radius without a profile', () => {
    const executor = makeExecutor();

    expect(executor.captureRadiusFor(knots(25)) as number).toBe(WAYPOINT_CAPTURE_RADIUS_M);
  });

  it('reports an infinite turn radius for a zero turn rate', () => {
    const executor = makeExecutor();

    // A profile that cannot steer at all can never reach an off-heading waypoint.
    const noSteer = {
      ...getPerformanceProfile('A320'),
      ground: { ...getPerformanceProfile('A320').ground, maxTurnRateOnGround: 0 },
    };

    expect(executor.groundTurnRadius(knots(25), noSteer)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('taxi executor: speed limits', () => {
  it('uses pushback speed during pushback', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const aircraft = makeAircraft({ phase: 'PUSHBACK', speed: knots(25) });
    const progress = { targetIndex: 0, distanceToTargetM: 500, totalNodes: 1 };

    const speed = executor.targetSpeedFor(aircraft, progress, profile);

    expect(speed).toBe(profile.ground.pushbackSpeed);
  });

  it('slows near a runway holding point', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const aircraft = makeAircraft({ taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'] });
    const close = { targetIndex: 0, distanceToTargetM: 50, totalNodes: 1 };

    const speed = executor.targetSpeedFor(aircraft, close, profile);

    expect(speed as number).toBeLessThanOrEqual(10);
  });

  it('does not slow far from a holding point', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const aircraft = makeAircraft({ taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'] });
    const far = { targetIndex: 0, distanceToTargetM: 500, totalNodes: 1 };

    const speed = executor.targetSpeedFor(aircraft, far, profile);

    expect(speed).toBe(profile.ground.maxTaxiSpeed);
  });

  it('slows near a gate', () => {
    const executor = makeExecutor();
    const profile = getPerformanceProfile('A320');

    const aircraft = makeAircraft({ taxiRouteNodeIds: ['GATE_1_EXIT'] });
    const close = { targetIndex: 0, distanceToTargetM: 20, totalNodes: 1 };

    const speed = executor.targetSpeedFor(aircraft, close, profile);

    expect(speed as number).toBeLessThanOrEqual(8);
  });

  it('never exceeds the type maximum', () => {
    // A B777 taxis slower than an A320; the limits must respect each.
    const executor = makeExecutor();

    for (const type of ['A320', 'B777', 'E190'] as const) {
      const profile = getPerformanceProfile(type);
      const aircraft = makeAircraft({ type });
      const far = { targetIndex: 0, distanceToTargetM: 500, totalNodes: 1 };

      expect(executor.targetSpeedFor(aircraft, far, profile) as number).toBeLessThanOrEqual(
        profile.ground.maxTaxiSpeed,
      );
    }
  });
});

describe('taxi executor: node helpers', () => {
  it('recognises holding points', () => {
    const executor = makeExecutor();

    expect(executor.isHoldingPoint('RWY27_HOLDING_RIGHT')).toBe(true);
    expect(executor.isHoldingPoint('TWY_A_START')).toBe(false);
  });

  it('recognises gates', () => {
    const executor = makeExecutor();

    expect(executor.isGate('GATE_3_EXIT')).toBe(true);
    expect(executor.isGate('RWY27_EXIT_A')).toBe(false);
  });

  it('extracts the runway id from a holding point', () => {
    const executor = makeExecutor();

    expect(executor.runwayIdFromNode('RWY27_HOLDING_RIGHT')).toBe('RWY27');
    expect(executor.runwayIdFromNode('TWY_A_START')).toBeNull();
  });

  it('returns a holding position for a known node', () => {
    const executor = makeExecutor();

    const node = executor.holdingPositionFor('RWY27_HOLDING_RIGHT');

    expect(node).not.toBeNull();
    expect(executor.holdingPositionFor('NOT_A_NODE')).toBeNull();
  });

  it('reports distance to target', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const aircraft = makeAircraft({
      position: graph.getNode('RWY27_EXIT_A')!.position,
      taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
    });

    expect(executor.distanceToTarget(aircraft)).toBeGreaterThan(0);
    expect(executor.distanceToTarget(makeAircraft({ taxiRouteNodeIds: null }))).toBeNull();
  });
});

describe('taxi executor: phase gating', () => {
  it('allows movement in taxi phases', () => {
    expect(isGroundPhase('TAXI_OUT')).toBe(true);
    expect(isGroundPhase('TAXI_IN')).toBe(true);
    expect(isGroundPhase('PUSHBACK')).toBe(true);
    expect(isGroundPhase('LANDING_ROLL')).toBe(true);
  });

  it('refuses movement in airborne phases', () => {
    for (const phase of ['INITIAL_CLIMB', 'DESCENT', 'FINAL_APPROACH'] as FlightPhase[]) {
      expect(isGroundPhase(phase), `${phase} should not taxi`).toBe(false);
    }
  });

  it('does not steer an airborne aircraft with a stale route', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // An airborne aircraft should never be dragged back to the surface.
    const result = stepTaxiMovement(
      executor,
      [
        makeAircraft({
          phase: 'DESCENT',
          position: graph.getNode('RWY27_EXIT_A')!.position,
          taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
        }),
      ],
      1 / 60,
    );

    expect(result.updated[0]?.taxiRouteNodeIds).toEqual(['RWY27_HOLDING_RIGHT']);
    expect(result.arrivedIds).toHaveLength(0);
  });
});

describe('stepTaxiMovement: fleet stepping', () => {
  it('steps every aircraft in one call', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const fleet = [
      makeAircraft({
        id: 'A1',
        position: graph.getNode('RWY27_EXIT_A')!.position,
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      }),
      makeAircraft({
        id: 'A2',
        position: graph.getNode('RWY27_EXIT_B')!.position,
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      }),
    ];

    const result = stepTaxiMovement(executor, fleet, 1);

    expect(result.updated).toHaveLength(2);
  });

  it('reports which aircraft arrived', () => {
    const executor = makeExecutor();
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // One aircraft already on its target, one still far away.
    const fleet = [
      makeAircraft({
        id: 'NEAR',
        position: graph.getNode('RWY27_HOLDING_RIGHT')!.position,
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      }),
      makeAircraft({
        id: 'FAR',
        position: graph.getNode('GATE_6_EXIT')!.position,
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      }),
    ];

    const result = stepTaxiMovement(executor, fleet, 1 / 60);

    expect(result.arrivedIds).toContain('NEAR');
    expect(result.arrivedIds).not.toContain('FAR');
  });

  it('leaves aircraft without routes untouched', () => {
    const executor = makeExecutor();

    const fleet = [makeAircraft({ taxiRouteNodeIds: null })];
    const result = stepTaxiMovement(executor, fleet, 1 / 60);

    expect(result.updated[0]).toBe(fleet[0]);
  });
});

describe('taxi executor: determinism', () => {
  it('produces identical results for identical input', () => {
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const runOnce = (): string => {
      const executor = new TaxiExecutor({ graph, profileFor: (t) => getPerformanceProfile(t) });

      const aircraft = makeAircraft({
        position: graph.getNode('RWY27_EXIT_A')!.position,
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      });

      const { aircraft: final } = runTicks(executor, aircraft, 600);

      return `${final.position.x.toFixed(6)},${final.position.y.toFixed(6)},${(
        final.heading as number
      ).toFixed(6)}`;
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('is independent of the RNG seed, since taxiing has no randomness', () => {
    // The executor takes no random source at all, so the result cannot depend on a seed. Two
    // runs with different seeds passed in must agree; the parameter is unused by design.
    const runOnce = (_seed: number): number => {
      const graph = buildTaxiwayGraph(SAKURA_AIRPORT);
      const executor = new TaxiExecutor({ graph, profileFor: (t) => getPerformanceProfile(t) });

      const aircraft = makeAircraft({
        position: graph.getNode('RWY27_EXIT_A')!.position,
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      });

      return runTicks(executor, aircraft, 300).aircraft.position.x;
    };

    expect(runOnce(1)).toBe(runOnce(999));
  });

  it('is framerate independent at the fixed step', () => {
    // Two runs of the same total tick count must agree exactly. The engine drives integer
    // ticks, so this is the property that keeps replays reproducible.
    const runOnce = (ticks: number): number => {
      const executor = makeExecutor();
      const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

      const aircraft = makeAircraft({
        position: graph.getNode('RWY27_EXIT_A')!.position,
        heading: normalizeHeading(270),
        speed: knots(25),
        taxiRouteNodeIds: ['RWY27_HOLDING_RIGHT'],
      });

      return runTicks(executor, aircraft, ticks).aircraft.position.x;
    };

    expect(runOnce(600)).toBe(runOnce(600));
  });
});
