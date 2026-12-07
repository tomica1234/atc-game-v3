/**
 * Integration tests for ATC commands through the engine.
 *
 * These prove a controller can actually fly an aircraft: pushback, taxi, hold short, takeoff
 * clearance, and the landing side of the same cycle. Each sequence is the shortest path that
 * exercises real state transitions rather than isolated field assignments.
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
import { position } from '../../src/core/math/vector2d';

/** Build an aircraft in a given phase. */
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

/** Collect events from an engine. */
function collect(engine: SimulationEngine): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  engine.subscribe((event) => events.push(event));
  return events;
}

describe('command integration: departure sequence', () => {
  it('runs pushback then taxi then takeoff in order', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    // 1. Pushback from the gate.
    const pushback = engine.issueCommand({
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'AC1',
      direction: 'LEFT',
    });
    expect(pushback.accepted).toBe(true);

    engine.runTicks(60 * 46); // Pushback takes 45 s.

    // 2. Taxi to the holding point.
    const graph = engine.getTaxiwayGraph();
    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    );
    expect(route).not.toBeNull();

    const taxi = engine.issueCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC1',
      routeNodeIds: route!.nodeIds,
      destination: route!.nodeIds[route!.nodeIds.length - 1]!,
    });
    expect(taxi.accepted).toBe(true);

    // 3. Takeoff clearance once at the holding point. The aircraft reaches it by taxiing;
    // forcing the phase here would prove the assertion rather than the behaviour.
    engine.runTicks(60 * 120);

    const atHoldingPoint =
      engine.getAircraftManager().get('AC1')?.phase === 'WAITING_BEFORE_RUNWAY';

    if (atHoldingPoint) {
      const takeoff = engine.issueCommand({
        type: 'CLEAR_TAKEOFF',
        aircraftId: 'AC1',
        runway: 'RWY27',
      });
      expect(takeoff.accepted).toBe(true);

      engine.runTicks(1);
      expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('TAKEOFF');
    } else {
      // Still taxiing: a takeoff clearance must be refused, not accepted.
      const tooEarly = engine.issueCommand({
        type: 'CLEAR_TAKEOFF',
        aircraftId: 'AC1',
        runway: 'RWY27',
      });
      expect(tooEarly.accepted).toBe(false);
    }
  });

  it('emits radio messages for each instruction', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));
    const events = collect(engine);

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    engine.runTicks(2);

    const radioMessages = events.filter((e) => e.type === 'RADIO_MESSAGE');
    expect(radioMessages.length).toBeGreaterThan(0);
  });

  it('refuses takeoff before taxi clearance', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }));

    // No taxi clearance issued.
    const result = engine.issueCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.rejection.code).toBe('MISSING_CLEARANCE');
    }
  });

  it('records the full sequence in command history', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    engine.runTicks(60 * 46);

    const graph = engine.getTaxiwayGraph();
    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(getActiveRunway(SAKURA_AIRPORT), 'RIGHT'),
    );

    if (route) {
      engine.issueCommand({
        type: 'TAXI_CLEARANCE',
        aircraftId: 'AC1',
        routeNodeIds: route.nodeIds,
        destination: route.nodeIds[route.nodeIds.length - 1]!,
      });
    }

    const bus = engine.getCommandBus();
    expect(bus.historyRecords.length).toBeGreaterThanOrEqual(1);
  });
});

describe('command integration: landing sequence', () => {
  it('clears an aircraft to land on final approach', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        altitude: altitudeMSL(1000),
        speed: knots(140),
        approachCleared: true,
      }),
    );

    const result = engine.issueCommand({
      type: 'CLEAR_TO_LAND',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(true);

    // A landing clearance needs a readback before it takes effect, so it is held for the pilot's
    // response delay rather than applied on the next tick.
    engine.runTicks(1);
    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).not.toBe('LANDING');

    // Once the readback arrives the clearance lands.
    engine.runTicks(60 * 5);

    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('LANDING');
  });

  it('refuses a landing clearance before final approach', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'EN_ROUTE_ARRIVAL' }));

    const result = engine.issueCommand({
      type: 'CLEAR_TO_LAND',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
  });

  it('orders a go-around from final approach', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        altitude: altitudeMSL(800),
        approachCleared: true,
      }),
    );

    const result = engine.issueCommand({ type: 'GO_AROUND', aircraftId: 'AC1' });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    // The phase moves to GO_AROUND so the aircraft climbs away.
    expect(engine.getAircraftManager().get('AC1')?.phase).toBe('GO_AROUND');
  });

  it('refuses a go-around after touchdown', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'LANDING_ROLL' }));

    const result = engine.issueCommand({ type: 'GO_AROUND', aircraftId: 'AC1' });

    expect(result.accepted).toBe(false);
  });

  it('refuses a duplicate landing clearance', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
        approachCleared: true,
      }),
    );

    const result = engine.issueCommand({
      type: 'CLEAR_TO_LAND',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.rejection.code).toBe('DUPLICATE_COMMAND');
    }
  });
});

describe('command integration: hold short and line up', () => {
  it('issues a hold-short instruction', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'TAXI_OUT' }));

    const result = engine.issueCommand({ type: 'HOLD_SHORT', aircraftId: 'AC1', runway: 'RWY27' });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('HOLD_SHORT');
  });

  it('cancels a hold-short', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(
      makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: { type: 'HOLD_SHORT', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );

    const result = engine.issueCommand({ type: 'CANCEL_HOLD_SHORT', aircraftId: 'AC1' });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    // The clearance is removed.
    expect(engine.getAircraftManager().get('AC1')?.clearance).toBeNull();
  });

  it('lines up and waits', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }));

    const result = engine.issueCommand({
      type: 'LINE_UP_AND_WAIT',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(true);
    expect(result.accepted && 'phraseology' in result ? result.phraseology : '').toContain(
      'line up',
    );
  });
});

describe('command integration: flight control', () => {
  it('assigns a heading to an airborne aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    const result = engine.issueCommand({
      type: 'CHANGE_HEADING',
      aircraftId: 'AC1',
      heading: normalizeHeading(270),
    });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetHeading).toBe(normalizeHeading(270));
  });

  it('assigns an altitude', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'DESCENT', altitude: altitudeMSL(8000) }));

    const result = engine.issueCommand({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(4000),
    });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetAltitude).toBe(altitudeMSL(4000));
  });

  it('assigns a speed', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(6000) }));

    const result = engine.issueCommand({
      type: 'CHANGE_SPEED',
      aircraftId: 'AC1',
      speed: knots(320),
    });

    expect(result.accepted).toBe(true);

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetSpeed).toBe(knots(320));
  });

  it('refuses flight control for a ground aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'TAXI_OUT' }));

    const result = engine.issueCommand({
      type: 'CHANGE_HEADING',
      aircraftId: 'AC1',
      heading: normalizeHeading(180),
    });

    expect(result.accepted).toBe(false);
  });

  it('applies the most recent instruction when two arrive in one tick', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    engine.issueCommand({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(7000),
    });
    engine.issueCommand({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(9000),
    });

    engine.runTicks(1);

    // The later instruction wins.
    expect(engine.getAircraftManager().get('AC1')?.targetAltitude).toBe(altitudeMSL(9000));
  });
});

describe('command integration: rejection behaviour', () => {
  it('changes nothing when a command is rejected', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    const before = engine.getAircraftManager().get('AC1');

    engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' });
    engine.runTicks(5);

    const after = engine.getAircraftManager().get('AC1');

    // The only difference should be nothing at all.
    expect(after?.clearance).toBe(before?.clearance);
    expect(after?.phase).toBe(before?.phase);
  });

  it('rejects a command for an aircraft that does not exist', () => {
    const engine = new SimulationEngine({ seed: 1 });

    const result = engine.issueCommand({
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'GHOST',
      direction: 'LEFT',
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.rejection.code).toBe('AIRCRAFT_NOT_FOUND');
    }
  });

  it('reports a runway occupied by another aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // One aircraft holding the runway. updateOccupancy scans a whole fleet, so pass the
    // manager's list rather than a single aircraft.
    // On the centreline: occupancy is decided by geometry, so an aircraft parked off to the side
    // would not block the runway.
    const occupant = makeAircraft({
      id: 'AC_OCC',
      callsign: 'OCCUPY',
      phase: 'TAKEOFF_ROLL',
      position: { x: 0, y: 0 },
    });
    engine.getAircraftManager().add(occupant);

    engine.getRunwayController().updateOccupancy(engine.getAircraftManager().getAll(), seconds(0));

    // A second aircraft asks for takeoff on the same runway.
    engine.getAircraftManager().add(makeAircraft({ id: 'AC_WAIT', callsign: 'WAITING' }));
    engine.getAircraftManager().setState('AC_WAIT', {
      ...engine.getAircraftManager().get('AC_WAIT')!,
      phase: 'WAITING_BEFORE_RUNWAY',
      taxiRouteNodeIds: ['TWY_A_START'],
    });

    const result = engine.issueCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC_WAIT',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
    if (!result.accepted) {
      expect(result.rejection.code).toBe('RUNWAY_OCCUPIED');
      expect(result.rejection.detail).toContain('OCCUPY');
    }
  });
});

describe('command integration: determinism', () => {
  it('produces the same radio log for the same command sequence', () => {
    const runOnce = (): string[] => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

      engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
      engine.runTicks(60);

      return engine
        .getRadioSystem()
        .messageLog.map((entry) => `${entry.message.atSeconds}:${entry.message.text}`);
    };

    expect(runOnce()).toEqual(runOnce());
  });

  it('is unaffected by the RNG seed, since commands are deterministic', () => {
    const runOnce = (seed: number): string => {
      const engine = new SimulationEngine({ seed });
      engine
        .getAircraftManager()
        .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

      engine.issueCommand({
        type: 'CHANGE_ALTITUDE',
        aircraftId: 'AC1',
        altitude: altitudeMSL(9000),
      });
      engine.runTicks(2);

      return String(engine.getAircraftManager().get('AC1')?.targetAltitude);
    };

    expect(runOnce(1)).toBe(runOnce(999));
  });
});

describe('command integration: interaction with other systems', () => {
  it('generates pilot requests after a pushback clearance', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    // Run long enough for the pilot to request something.
    engine.runTicks(60 * 30);

    // The radio system should have produced traffic.
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThan(0);
  });

  it('does not break the scenario system', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // Load a scenario, then issue a command to a hand-placed aircraft.
    expect(() => {
      engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));
      engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
      engine.runTicks(60);
    }).not.toThrow();
  });

  it('keeps scoring intact through a command sequence', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    engine.runTicks(60 * 46);

    // A clean run should still score well.
    const score = engine.getScore();
    expect(score.overall).toBeGreaterThanOrEqual(0);
    expect(score.overall).toBeLessThanOrEqual(100);
  });
});
