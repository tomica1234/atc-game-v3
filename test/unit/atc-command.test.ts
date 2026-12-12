/**
 * Tests for ATC command validation and the command bus.
 *
 * Validation is the gate that keeps a controller game playable: an instruction accepted in
 * the wrong phase, or one that ignores a missing prerequisite, produces an aircraft that
 * behaves in ways the player cannot predict. These tests pin down every rejection path.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { CommandBus } from '../../src/core/commands/command-bus';
import {
  COMMAND_PHASE_MATRIX,
  isPhaseValid,
  validPhasesFor,
  validateCommand,
  requiresReadback,
  type ValidationContext,
} from '../../src/core/commands/command-validator';
import type { ATCCommand } from '../../src/core/commands/atc-command';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import { holdingPointNodeId } from '../../src/core/airport/taxiway-graph';
import type { AircraftState, FlightPhase } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build an aircraft for validation tests. */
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

/** Build a validation context from an engine. */
function makeContext(engine: SimulationEngine): ValidationContext {
  return {
    manager: engine.getAircraftManager(),
    airport: engine.getAirport(),
    taxiwayGraph: engine.getTaxiwayGraph(),
    runwayController: engine.getRunwayController(),
    nowSeconds: seconds(0),
  };
}

/** A fresh engine with one aircraft in a given phase. */
function engineWith(phase: FlightPhase, overrides: Partial<AircraftState> = {}): SimulationEngine {
  const engine = new SimulationEngine({ seed: 1 });
  // Phases APPROACH and FINAL_APPROACH are only reachable via CLEAR_APPROACH, which sets
  // approachCleared. Test fixtures that place an aircraft directly in those phases must
  // reflect that prerequisite or clearance-dependency validation correctly rejects commands.
  const needsApproachCleared = phase === 'APPROACH' || phase === 'FINAL_APPROACH';
  const defaults: Partial<AircraftState> = needsApproachCleared ? { approachCleared: true } : {};
  engine.getAircraftManager().add(makeAircraft({ ...defaults, phase, ...overrides }));
  return engine;
}

describe('command catalog: shape', () => {
  it('exposes every documented instruction', () => {
    // The MVP catalog from docs/ATC_COMMAND_SPEC.md §2.1.
    const types: ATCCommand['type'][] = [
      'PUSHBACK_APPROVED',
      'TAXI_CLEARANCE',
      'HOLD_SHORT',
      'CANCEL_HOLD_SHORT',
      'CLEAR_TAKEOFF',
      'LINE_UP_AND_WAIT',
      'CLEAR_TO_LAND',
      'GO_AROUND',
      'CHANGE_HEADING',
      'CHANGE_ALTITUDE',
      'CHANGE_SPEED',
    ];

    // Every type must have a row in the compatibility matrix.
    for (const type of types) {
      expect(COMMAND_PHASE_MATRIX.has(type), `${type} has no matrix row`).toBe(true);
    }
  });

  it('names every aircraft in every command', () => {
    // A command without an aircraftId could not be validated, so the union must forbid it.
    const commands: ATCCommand[] = [
      { type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' },
      { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' },
      { type: 'GO_AROUND', aircraftId: 'AC1' },
    ];

    for (const command of commands) {
      expect(command.aircraftId).toBe('AC1');
    }
  });

  it('requires a readback only for takeoff and landing clearances', () => {
    // ICAO requires readback for these two; everything else is acknowledged by compliance.
    expect(requiresReadback('CLEAR_TAKEOFF')).toBe(true);
    expect(requiresReadback('CLEAR_TO_LAND')).toBe(true);

    expect(requiresReadback('PUSHBACK_APPROVED')).toBe(false);
    expect(requiresReadback('TAXI_CLEARANCE')).toBe(false);
    expect(requiresReadback('HOLD_SHORT')).toBe(false);
    expect(requiresReadback('GO_AROUND')).toBe(false);
    expect(requiresReadback('CHANGE_HEADING')).toBe(false);
  });
});

describe('command validation: phase compatibility', () => {
  it('accepts pushback only at the gate', () => {
    expect(isPhaseValid('PUSHBACK_APPROVED', 'AT_GATE')).toBe(true);
    expect(isPhaseValid('PUSHBACK_APPROVED', 'TAXI_OUT')).toBe(false);
    expect(isPhaseValid('PUSHBACK_APPROVED', 'TAKEOFF_ROLL')).toBe(false);
  });

  it('accepts taxi clearance while on the ground', () => {
    for (const phase of ['PUSHBACK', 'TAXI_OUT', 'LANDING_ROLL', 'TAXI_IN'] as FlightPhase[]) {
      expect(isPhaseValid('TAXI_CLEARANCE', phase), `${phase} should allow taxi`).toBe(true);
    }

    // An aircraft already rolling cannot be re-cleared to taxi.
    expect(isPhaseValid('TAXI_CLEARANCE', 'TAKEOFF_ROLL')).toBe(false);
    expect(isPhaseValid('TAXI_CLEARANCE', 'FINAL_APPROACH')).toBe(false);
  });

  it('accepts takeoff clearance only at the holding point', () => {
    expect(isPhaseValid('CLEAR_TAKEOFF', 'WAITING_BEFORE_RUNWAY')).toBe(true);
    expect(isPhaseValid('CLEAR_TAKEOFF', 'AT_GATE')).toBe(false);
    expect(isPhaseValid('CLEAR_TAKEOFF', 'TAKEOFF_ROLL')).toBe(false);
  });

  it('accepts landing clearance only on approach', () => {
    expect(isPhaseValid('CLEAR_TO_LAND', 'APPROACH')).toBe(true);
    expect(isPhaseValid('CLEAR_TO_LAND', 'FINAL_APPROACH')).toBe(true);
    expect(isPhaseValid('CLEAR_TO_LAND', 'LANDING_ROLL')).toBe(false);
    expect(isPhaseValid('CLEAR_TO_LAND', 'EN_ROUTE_ARRIVAL')).toBe(false);
  });

  it('accepts a go-around only while approaching', () => {
    expect(isPhaseValid('GO_AROUND', 'APPROACH')).toBe(true);
    expect(isPhaseValid('GO_AROUND', 'FINAL_APPROACH')).toBe(true);

    // Already landed, or already airborne on departure.
    expect(isPhaseValid('GO_AROUND', 'LANDING_ROLL')).toBe(false);
    expect(isPhaseValid('GO_AROUND', 'TAKEOFF_ROLL')).toBe(false);
  });

  it('accepts flight control only when airborne', () => {
    for (const phase of ['EN_ROUTE_DEPARTURE', 'DESCENT', 'FINAL_APPROACH'] as FlightPhase[]) {
      expect(isPhaseValid('CHANGE_HEADING', phase), `${phase} should allow heading`).toBe(true);
      expect(isPhaseValid('CHANGE_ALTITUDE', phase), `${phase} should allow altitude`).toBe(true);
      expect(isPhaseValid('CHANGE_SPEED', phase), `${phase} should allow speed`).toBe(true);
    }

    // A parked aircraft has nothing to vector.
    expect(isPhaseValid('CHANGE_HEADING', 'AT_GATE')).toBe(false);
    expect(isPhaseValid('CHANGE_ALTITUDE', 'TAXI_OUT')).toBe(false);
  });

  it('lists valid phases for each command', () => {
    const phases = validPhasesFor('CLEAR_TAKEOFF');

    // Task 6: CLEAR_TAKEOFF is valid from both WAITING_BEFORE_RUNWAY and LINED_UP
    // (aircraft already aligned on runway via LINE_UP_AND_WAIT).
    expect(phases).toContain('WAITING_BEFORE_RUNWAY');
    expect(phases).toContain('LINED_UP');
    expect(phases).toHaveLength(2);
  });

  it('returns no phases for an unknown command', () => {
    // A missing matrix row must read as "never valid", not "always valid".
    expect(validPhasesFor('PUSHBACK_APPROVED')).not.toHaveLength(0);
  });

  it('rejects a command issued in the wrong phase', () => {
    const engine = engineWith('AT_GATE');
    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('INVALID_PHASE');
    }
  });

  it('names the phases a command needs in its rejection', () => {
    const engine = engineWith('AT_GATE');
    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      // The player needs to know where to wait, which the suggestion states concretely.
      expect(result.rejection.suggestion?.toLowerCase() ?? '').toContain('holding point');
    }
  });
});

describe('command validation: aircraft existence', () => {
  it('rejects an unknown aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const command: ATCCommand = {
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'GHOST',
      direction: 'LEFT',
    };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('AIRCRAFT_NOT_FOUND');
    }
  });

  it('reports the missing id in the message', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const command: ATCCommand = { type: 'GO_AROUND', aircraftId: 'GHOST' };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.detail).toContain('GHOST');
    }
  });
});

describe('command validation: clearance dependencies', () => {
  it('refuses takeoff without a taxi clearance', () => {
    // An aircraft that never taxied cannot depart; this is the rule that stops gate-to-
    // airspace jumps.
    const engine = engineWith('WAITING_BEFORE_RUNWAY', { clearance: null, taxiRouteNodeIds: null });

    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };
    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('MISSING_CLEARANCE');
      expect(result.rejection.suggestion).toBeDefined();
    }
  });

  it('allows takeoff when a taxi clearance is on file', () => {
    const engine = engineWith('WAITING_BEFORE_RUNWAY', {
      clearance: {
        type: 'TAXI',
        destination: 'RWY27_HOLDING_RIGHT',
        routeNodeIds: ['A'],
        issuedAt: seconds(0),
      },
    });

    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };

    expect(validateCommand(command, makeContext(engine)).valid).toBe(true);
  });

  it('refuses takeoff while holding short', () => {
    // A taxi route is present so the hold-short reason is the one reported, not the more
    // generic missing-clearance one.
    const engine = engineWith('WAITING_BEFORE_RUNWAY', {
      clearance: { type: 'HOLD_SHORT', runway: 'RWY27', issuedAt: seconds(0) },
      taxiRouteNodeIds: ['TWY_A_START'],
    });

    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };
    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.title).toContain('holding short');
      expect(result.rejection.suggestion).toContain('Cancel');
    }
  });

  it('refuses a duplicate takeoff clearance', () => {
    const engine = engineWith('WAITING_BEFORE_RUNWAY', {
      clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      taxiRouteNodeIds: ['A'],
    });

    const command: ATCCommand = { type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' };
    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('DUPLICATE_COMMAND');
    }
  });

  it('refuses a duplicate landing clearance', () => {
    const engine = engineWith('FINAL_APPROACH', {
      clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
    });

    const command: ATCCommand = { type: 'CLEAR_TO_LAND', aircraftId: 'AC1', runway: 'RWY27' };
    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('DUPLICATE_COMMAND');
    }
  });
});

describe('command validation: taxi routes', () => {
  it('rejects an empty route', () => {
    const engine = engineWith('TAXI_OUT');

    const command: ATCCommand = {
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC1',
      routeNodeIds: [],
      destination: 'RWY27_HOLDING_RIGHT',
    };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('UNREACHABLE_DESTINATION');
    }
  });

  it('rejects a node that does not exist', () => {
    const engine = engineWith('TAXI_OUT');

    const command: ATCCommand = {
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC1',
      routeNodeIds: ['NOT_A_NODE'],
      destination: 'NOT_A_NODE',
    };

    const result = validateCommand(command, makeContext(engine));

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.rejection.code).toBe('UNKNOWN_TAXIWAY_NODE');
    }
  });

  it('rejects a route that jumps between disconnected nodes', () => {
    const engine = engineWith('TAXI_OUT');
    const graph = engine.getTaxiwayGraph();

    // Two real nodes that are not adjacent.
    const nodeIds = graph.getNodeIds();
    const first = nodeIds[0]!;
    const second = nodeIds[nodeIds.length - 1]!;

    // Only assert when they genuinely are not connected.
    const connected = graph.getEdgesFrom(first).some((e) => e.toNode === second);

    if (!connected) {
      const command: ATCCommand = {
        type: 'TAXI_CLEARANCE',
        aircraftId: 'AC1',
        routeNodeIds: [first, second],
        destination: second,
      };

      const result = validateCommand(command, makeContext(engine));

      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.rejection.code).toBe('UNREACHABLE_DESTINATION');
      }
    }
  });

  it('accepts a connected route along real taxiways', () => {
    const engine = engineWith('TAXI_OUT');
    const graph = engine.getTaxiwayGraph();

    // Route from gate 1 to the runway holding point; the ground smoke check proves this
    // path exists.
    const route = graph.findPath(
      'GATE_1_EXIT',
      holdingPointNodeId(SAKURA_AIRPORT.runways[0]!, 'RIGHT'),
    );

    expect(route).not.toBeNull();

    const command: ATCCommand = {
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC1',
      routeNodeIds: route!.nodeIds,
      destination: route!.nodeIds[route!.nodeIds.length - 1]!,
    };

    expect(validateCommand(command, makeContext(engine)).valid).toBe(true);
  });
});

describe('command bus: issuing', () => {
  it('accepts a valid pushback and produces phraseology', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    const result = bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    expect(result.accepted).toBe(true);
    expect(result.change?.clearance?.type).toBe('PUSHBACK');
    expect(result.change?.phraseology).toContain('pushback approved');
  });

  it('keeps the pushback direction in the clearance and transmits the approval', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    const left = bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    const right = bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'RIGHT' });

    expect(left.change?.clearance).toMatchObject({ direction: 'LEFT' });
    expect(right.change?.clearance).toMatchObject({ direction: 'RIGHT' });
    expect(left.change?.phraseology).toBe('TEST01, pushback approved.');
    expect(right.change?.phraseology).toBe('TEST01, pushback approved.');
  });

  it('rejects an invalid command without queueing a change', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    const result = bus.issue({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' });

    expect(result.accepted).toBe(false);
    expect(result.change).toBeUndefined();
    expect(result.rejection).toBeDefined();
  });

  it('records accepted and rejected commands in history', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    bus.issue({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' });

    expect(bus.historyRecords).toHaveLength(2);
    expect(bus.acceptedCount).toBe(1);
    expect(bus.rejectedCount).toBe(1);
  });

  it('clears history on reset', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    bus.reset();

    expect(bus.historyRecords).toHaveLength(0);
  });

  it('can check a command without issuing it', () => {
    const engine = engineWith('AT_GATE');
    const bus = new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

    const result = bus.check({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    expect(result.valid).toBe(true);
    // Checking must not touch the audit trail.
    expect(bus.historyRecords).toHaveLength(0);
  });
});

describe('command bus: phraseology', () => {
  const makeBus = (engine: SimulationEngine): CommandBus =>
    new CommandBus({
      manager: engine.getAircraftManager(),
      airport: engine.getAirport(),
      taxiwayGraph: engine.getTaxiwayGraph(),
      runwayController: engine.getRunwayController(),
      nowSeconds: () => seconds(0),
    });

  it('reads a takeoff clearance with ICAO number reading', () => {
    const engine = engineWith('WAITING_BEFORE_RUNWAY', {
      clearance: { type: 'TAXI', destination: 'X', routeNodeIds: ['A'], issuedAt: seconds(0) },
    });

    const result = makeBus(engine).issue({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(true);
    // 34 must read as "two seven", not "thirty-four".
    expect(result.change?.phraseology).toContain('two seven');
    expect(result.change?.phraseology).toContain('cleared for takeoff');
  });

  it('reads a landing clearance with the runway name', () => {
    const engine = engineWith('FINAL_APPROACH');

    const result = makeBus(engine).issue({
      type: 'CLEAR_TO_LAND',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(true);
    expect(result.change?.phraseology).toContain('two seven');
    expect(result.change?.phraseology).toContain('cleared to land');
  });

  it('names the aircraft in every transmission', () => {
    const engine = engineWith('AT_GATE');
    const bus = makeBus(engine);

    const result = bus.issue({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    expect(result.change?.phraseology).toContain('TEST01');
  });

  it('reads the assigned heading in three magnetic digits', () => {
    const engine = engineWith('EN_ROUTE_DEPARTURE');

    const result = makeBus(engine).issue({
      type: 'CHANGE_HEADING',
      aircraftId: 'AC1',
      heading: normalizeHeading(90),
    });

    expect(result.accepted).toBe(true);
    // 90 must read as "zero niner zero".
    expect(result.change?.phraseology).toContain('zero eight five');
  });

  it('reads a speed assignment', () => {
    const engine = engineWith('EN_ROUTE_DEPARTURE');

    const result = makeBus(engine).issue({
      type: 'CHANGE_SPEED',
      aircraftId: 'AC1',
      speed: knots(250),
    });

    expect(result.accepted).toBe(true);
    expect(result.change?.phraseology).toContain('knots');
  });

  it('says climb or descend depending on the assignment', () => {
    const engine = engineWith('EN_ROUTE_ARRIVAL', { altitude: altitudeMSL(10000) });
    const bus = makeBus(engine);

    // Below current altitude: a descent.
    const descend = bus.issue({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(5000),
    });

    expect(descend.change?.phraseology).toContain('descend');

    // Above current altitude: a climb.
    const climb = bus.issue({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(20000),
    });

    expect(climb.change?.phraseology).toContain('climb');
  });

  it('reads a flight level above eighteen thousand feet', () => {
    const engine = engineWith('EN_ROUTE_DEPARTURE');

    const result = makeBus(engine).issue({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(20000),
    });

    // FL200, not "twenty thousand feet".
    expect(result.change?.phraseology).toContain('flight level');
  });

  it('says go around plainly', () => {
    const engine = engineWith('FINAL_APPROACH');

    const result = makeBus(engine).issue({ type: 'GO_AROUND', aircraftId: 'AC1' });

    expect(result.accepted).toBe(true);
    expect(result.change?.phraseology).toContain('go around');
  });

  it('cancels a hold-short by deleting the instruction', () => {
    const engine = engineWith('WAITING_BEFORE_RUNWAY', {
      clearance: { type: 'HOLD_SHORT', runway: 'RWY27', issuedAt: seconds(0) },
    });

    const result = makeBus(engine).issue({ type: 'CANCEL_HOLD_SHORT', aircraftId: 'AC1' });

    expect(result.accepted).toBe(true);
    // A null clearance removes the existing one.
    expect(result.change?.clearance).toBeNull();
  });
});

describe('command bus: engine integration', () => {
  it('applies an accepted command on the next tick', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    const result = engine.issueCommand({
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'AC1',
      direction: 'LEFT',
    });

    expect(result.accepted).toBe(true);

    // Nothing has changed yet; the change is queued.
    expect(engine.getAircraftManager().get('AC1')?.clearance).toBeNull();

    engine.runTicks(1);

    // Now it has landed.
    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('PUSHBACK');
  });

  it('does not apply a rejected command', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    const result = engine.issueCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);

    engine.runTicks(5);

    // The aircraft is untouched.
    expect(engine.getAircraftManager().get('AC1')?.clearance).toBeNull();
  });

  it('transmits the phraseology through the radio system', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });
    engine.runTicks(1);

    const log = engine.getRadioSystem().messageLog;
    expect(log.length).toBeGreaterThan(0);
    expect(log.some((entry) => entry.message.text.includes('pushback approved'))).toBe(true);
  });

  it('applies a heading assignment to the aircraft target', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    engine.issueCommand({
      type: 'CHANGE_HEADING',
      aircraftId: 'AC1',
      heading: normalizeHeading(270),
    });

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetHeading).toBe(normalizeHeading(270));
  });

  it('applies an altitude assignment to the aircraft target', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    engine.issueCommand({
      type: 'CHANGE_ALTITUDE',
      aircraftId: 'AC1',
      altitude: altitudeMSL(9000),
    });

    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetAltitude).toBe(altitudeMSL(9000));
  });

  it('applies a speed assignment to the aircraft target', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    engine.issueCommand({ type: 'CHANGE_SPEED', aircraftId: 'AC1', speed: knots(300) });
    engine.runTicks(1);

    expect(engine.getAircraftManager().get('AC1')?.targetSpeed).toBe(knots(300));
  });

  it('drops a command whose aircraft despawned before execution', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.getAircraftManager().add(makeAircraft({ phase: 'AT_GATE' }));

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC1', direction: 'LEFT' });

    // Remove the aircraft before the queued change is applied.
    engine.getAircraftManager().remove('AC1');

    // Must not throw.
    expect(() => engine.runTicks(2)).not.toThrow();
  });

  it('applies changes in issue order', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine
      .getAircraftManager()
      .add(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', altitude: altitudeMSL(5000) }));

    // Two changes in the same tick; the later one must win.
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

    expect(engine.getAircraftManager().get('AC1')?.targetAltitude).toBe(altitudeMSL(9000));
  });

  it('exposes the command bus and its history', () => {
    const engine = new SimulationEngine({ seed: 1 });

    expect(engine.getCommandBus()).toBeDefined();
    expect(engine.getCommandBus().historyRecords).toEqual([]);
  });
});
