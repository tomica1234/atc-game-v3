/**
 * Integration tests for Phase 4: taxi routing and scoring through the engine.
 *
 * These prove the new subsystems are reachable from the engine and that a score
 * computed from a real run reflects what actually happened.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import { holdingPointNodeId } from '../../src/core/airport/taxiway-graph';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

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
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

describe('integration: taxiway graph through the engine', () => {
  it('exposes a built taxi network', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();

    expect(graph.nodeCount).toBeGreaterThan(0);
    expect(graph.edgeCount).toBeGreaterThan(0);
  });

  it('routes from a gate to the runway holding point', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();
    const runway = getActiveRunway(SAKURA_AIRPORT);

    const route = graph.findPath('GATE_1_EXIT', holdingPointNodeId(runway, 'RIGHT'));

    expect(route).not.toBeNull();
    expect(route!.totalDistanceMeters).toBeGreaterThan(0);
  });

  it('estimates taxi time at the profile speed', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const graph = engine.getTaxiwayGraph();
    const runway = getActiveRunway(SAKURA_AIRPORT);

    const route = graph.findPath('GATE_1_EXIT', holdingPointNodeId(runway, 'RIGHT'));
    expect(route).not.toBeNull();

    // A320 taxis at 25 kt per its performance profile.
    const estimated = route!.estimatedTimeSeconds(25);
    expect(estimated).toBeGreaterThan(0);
    expect(Number.isFinite(estimated)).toBe(true);
  });

  it('builds the same graph regardless of seed', () => {
    const a = new SimulationEngine({ seed: 1 }).getTaxiwayGraph();
    const b = new SimulationEngine({ seed: 99 }).getTaxiwayGraph();

    expect(a.getNodeIds()).toEqual(b.getNodeIds());
  });
});

describe('integration: scoring through the engine', () => {
  it('starts with a perfect score', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getScore().overall).toBe(100);
    expect(engine.getScore().grade).toBe('S');
  });

  it('exposes the score tracker', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getScoreTracker()).toBeDefined();
    expect(engine.getScoreTracker().recordedEvents).toEqual([]);
  });

  it('records a separation violation as a scored event', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Two airborne aircraft converging at the same altitude. The phase must be
    // airborne: a ground aircraft is exempt from separation minima.
    engine.spawn(
      makeAircraft({
        id: 'A',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(0, 5000),
        speed: knots(250),
      }),
    );
    engine.spawn(
      makeAircraft({
        id: 'B',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(1852, 5000),
        speed: knots(250),
        heading: normalizeHeading(270),
      }),
    );

    engine.runTicks(120);

    const score = engine.getScore();
    expect(score.statistics.separationViolations).toBeGreaterThan(0);
    expect(score.components.safety.rawScore).toBeLessThan(100);
  });

  it('lowers the overall score after a violation', () => {
    const clean = new SimulationEngine({ seed: 1 });
    const dirty = new SimulationEngine({ seed: 1 });

    dirty.spawn(
      makeAircraft({
        id: 'A',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(0, 5000),
        speed: knots(250),
      }),
    );
    dirty.spawn(
      makeAircraft({
        id: 'B',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(1852, 5000),
        speed: knots(250),
        heading: normalizeHeading(270),
      }),
    );

    dirty.runTicks(120);

    expect(dirty.getScore().overall).toBeLessThan(clean.getScore().overall);
  });

  it('records a departure when an aircraft rotates', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Register a schedule first so the tracker can measure against it.
    engine.getScoreTracker().registerSchedule({
      aircraftId: 'AC1',
      callsign: 'TEST01',
      scheduledDeparture: seconds(0),
      scheduledArrival: seconds(3600),
    });

    engine.spawn(
      makeAircraft({
        phase: 'TAKEOFF_ROLL',
        position: position(-1400, 0),
        speed: knots(80),
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    engine.runTicks(60 * 30);

    const schedule = engine.getScoreTracker().registeredSchedules[0];
    expect(schedule?.actualDeparture).toBeDefined();
  });

  it('records a runway incursion as a scored event', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Taxiing onto the runway with no clearance.
    engine.spawn(
      makeAircraft({
        phase: 'TAXI_IN',
        position: position(0, 0),
        assignedRunway: 'RWY27',
        clearance: null,
      }),
    );

    engine.runTicks(10);

    const score = engine.getScore();
    expect(score.statistics.runwayIncursions).toBeGreaterThan(0);
  });

  it('produces a deterministic score for the same seed', () => {
    const runOnce = (): number => {
      const engine = new SimulationEngine({ seed: 42 });
      engine.spawn(
        makeAircraft({
          id: 'A',
          phase: 'EN_ROUTE_DEPARTURE',
          position: position(0, 5000),
          speed: knots(250),
        }),
      );
      engine.spawn(
        makeAircraft({
          id: 'B',
          phase: 'EN_ROUTE_DEPARTURE',
          position: position(1852, 5000),
          speed: knots(250),
          heading: normalizeHeading(270),
        }),
      );

      engine.runTicks(120);
      return engine.getScore().overall;
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('clears the score on reset', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(
      makeAircraft({
        id: 'A',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(0, 5000),
        speed: knots(250),
      }),
    );
    engine.spawn(
      makeAircraft({
        id: 'B',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(1852, 5000),
        speed: knots(250),
        heading: normalizeHeading(270),
      }),
    );
    engine.runTicks(120);

    expect(engine.getScore().overall).toBeLessThan(100);

    engine.reset();

    expect(engine.getScore().overall).toBe(100);
    expect(engine.getScoreTracker().recordedEvents).toEqual([]);
  });

  it('reports component details for the summary screen', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const score = engine.getScore();

    // Every component must carry human-readable detail lines.
    expect(score.components.safety.details.length).toBeGreaterThan(0);
    expect(score.components.punctuality.details.length).toBeGreaterThan(0);
    expect(score.components.efficiency.details.length).toBeGreaterThan(0);
    expect(score.components.procedure.details.length).toBeGreaterThan(0);
  });

  it('keeps scores within the documented range', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(
      makeAircraft({
        id: 'A',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(0, 5000),
        speed: knots(250),
      }),
    );
    engine.spawn(
      makeAircraft({
        id: 'B',
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(500, 5000),
        speed: knots(250),
        heading: normalizeHeading(270),
      }),
    );

    engine.runTicks(300);

    const score = engine.getScore();
    expect(score.overall).toBeGreaterThanOrEqual(0);
    expect(score.overall).toBeLessThanOrEqual(100);
    expect(['S', 'A', 'B', 'C', 'D', 'F']).toContain(score.grade);
  });
});
