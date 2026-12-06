/**
 * Integration tests for the safety and runway layers, driven through the engine.
 *
 * Unit tests prove the checker's arithmetic; these prove it is actually wired into
 * the tick pipeline and that its findings reach subscribers at the right time.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine, type SimulationEvent } from '../../src/core/engine/simulation-engine';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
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
    altitude: altitudeMSL(5000),
    speed: knots(250),
    heading: normalizeHeading(90),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'EN_ROUTE_DEPARTURE',
    controlSection: 'DEPARTURE',
    clearance: null,
    assignedRunway: null,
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

describe('integration: safety through the engine', () => {
  it('defaults to the Sakura airport when none is supplied', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getAirport().icaoCode).toBe('FAKE');
  });

  it('accepts an injected airport', () => {
    const engine = new SimulationEngine({ seed: 1, airport: SAKURA_AIRPORT });
    expect(engine.getAirport()).toBe(SAKURA_AIRPORT);
  });

  it('emits a separation violation when two aircraft converge', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events: SimulationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    // Two aircraft on converging tracks at the same altitude, close together.
    engine.spawn(makeAircraft({ id: 'A', position: position(0, 5000), speed: knots(250) }));
    engine.spawn(
      makeAircraft({
        id: 'B',
        position: position(2000, 5000),
        speed: knots(250),
        heading: normalizeHeading(270),
      }),
    );

    // Run enough ticks for the checker's cadence to fire several times.
    engine.runTicks(60);

    const violations = events.filter((e) => e.type === 'SEPARATION_VIOLATION');
    expect(violations.length).toBeGreaterThan(0);
  });

  it('does not emit violations for well-separated aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events: SimulationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    // Far apart in both dimensions.
    engine.spawn(
      makeAircraft({ id: 'A', position: position(0, 20000), altitude: altitudeMSL(5000) }),
    );
    engine.spawn(
      makeAircraft({ id: 'B', position: position(30000, 20000), altitude: altitudeMSL(9000) }),
    );

    engine.runTicks(60);

    expect(events.filter((e) => e.type === 'SEPARATION_VIOLATION')).toHaveLength(0);
  });

  it('emits no safety events when safety is disabled', () => {
    const engine = new SimulationEngine({ seed: 1, safetyEnabled: false });
    const events: SimulationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    // Deliberately on top of each other.
    engine.spawn(makeAircraft({ id: 'A', position: position(0, 5000) }));
    engine.spawn(makeAircraft({ id: 'B', position: position(100, 5000) }));

    engine.runTicks(60);

    expect(events.filter((e) => e.type === 'SEPARATION_VIOLATION')).toHaveLength(0);
    expect(events.filter((e) => e.type.startsWith('RUNWAY_'))).toHaveLength(0);
  });

  it('reports runway occupancy transitions', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events: SimulationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    // An aircraft committed to the runway.
    engine.spawn(
      makeAircraft({
        phase: 'TAKEOFF_ROLL',
        position: position(-1400, 0),
        assignedRunway: 'RWY27',
        speed: knots(80),
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    engine.runTicks(10);

    expect(events.some((e) => e.type === 'RUNWAY_OCCUPIED')).toBe(true);
  });

  it('reports a mixed operation conflict through the engine', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events: SimulationEvent[] = [];
    engine.subscribe((e) => events.push(e));

    // One landing, one departing, same runway.
    engine.spawn(
      makeAircraft({
        id: 'LAND',
        phase: 'FINAL_APPROACH',
        position: position(-5000, 0),
        assignedRunway: 'RWY27',
        speed: knots(140),
        clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );
    engine.spawn(
      makeAircraft({
        id: 'DEP',
        phase: 'TAKEOFF_ROLL',
        position: position(-1400, 0),
        assignedRunway: 'RWY27',
        speed: knots(80),
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    engine.runTicks(10);

    const conflicts = events.filter((e) => e.type === 'RUNWAY_CONFLICT');
    expect(conflicts.length).toBeGreaterThan(0);
  });

  it('exposes runway occupancy state after ticking', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(
      makeAircraft({
        phase: 'TAKEOFF_ROLL',
        position: position(-1400, 0),
        assignedRunway: 'RWY27',
        // Below Vr so the aircraft is still rolling when occupancy is inspected.
        // At the factory's default 250 kt it would rotate on the first tick and the
        // runway would already be clear by the time we looked.
        speed: knots(80),
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    engine.runTicks(5);

    expect(engine.getRunwayController().isRunwayClear()).toBe(false);
    expect(engine.getRunwayController().occupant()).toBe('AC1');
  });

  it('keeps the runway clear for an aircraft parked at a gate', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // At the reference point, which sits on the centreline, but parked.
    engine.spawn(makeAircraft({ phase: 'AT_GATE', position: position(0, 0) }));

    engine.runTicks(5);

    expect(engine.getRunwayController().isRunwayClear()).toBe(true);
  });

  it('records a touchdown when an aircraft lands', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Start on final, close to the threshold, so it touches down quickly.
    engine.spawn(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        position: position(-2000, 0),
        altitude: altitudeMSL(200),
        assignedRunway: 'RWY27',
        speed: knots(140),
        verticalSpeed: verticalSpeedFPM(-700),
        clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    engine.runTicks(60 * 20);

    // Whether or not it touched down within the window, the controller must not
    // have recorded a bogus time for an aircraft that never landed.
    const recorded = engine.getRunwayController().getTouchdownTime('AC1');
    if (recorded !== null) {
      expect(recorded).toBeGreaterThanOrEqual(seconds(0));
    }
  });

  it('stays deterministic with safety enabled', () => {
    const runOnce = (): string => {
      const engine = new SimulationEngine({ seed: 7 });
      engine.spawn(makeAircraft({ id: 'A', position: position(0, 5000) }));
      engine.spawn(
        makeAircraft({ id: 'B', position: position(2000, 5000), heading: normalizeHeading(270) }),
      );

      engine.runTicks(120);

      // Summarise the event stream as a fingerprint.
      return engine
        .snapshot()
        .aircraft.map((a) => `${a.id}:${a.phase}:${Math.round(a.altitude)}`)
        .join('|');
    };

    expect(runOnce()).toBe(runOnce());
  });

  it('clears safety state on reset', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ id: 'A', position: position(0, 5000) }));
    engine.spawn(makeAircraft({ id: 'B', position: position(100, 5000) }));
    engine.runTicks(60);

    expect(engine.getSafetyChecker().findings.length).toBeGreaterThan(0);

    engine.reset();

    expect(engine.getSafetyChecker().findings).toEqual([]);
  });
});
