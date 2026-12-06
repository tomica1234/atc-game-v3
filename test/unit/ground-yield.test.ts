import { describe, it, expect } from 'vitest';
import {
  decideYield,
  GroundYieldManager,
  type YieldCommandSink,
} from '../../src/core/ground/ground-yield';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';

function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'JAL123',
    type: 'A320',
    position: { x: 0, y: 0 },
    altitude: altitudeMSL(100),
    speed: knots(10),
    heading: 90,
    verticalSpeed: 0,
    phase: 'TAXI_OUT',
    operation: 'DEPARTURE',
    controlSection: 'GROUND',
    clearance: null,
    taxiRouteNodeIds: ['N1'],
    taxiRouteIndex: 0,
    hasPendingRequest: false,
    pendingRequestId: null,
    scheduledDeparture: seconds(300),
    scheduledArrival: 0,
    assignedGate: 'GATE_1',
    destination: 'RJTT',
    fuelState: 'FULL',
    stoppedOnRunway: false,
    taxiStopped: false,
    pushbackElapsedSeconds: 0,
    gateArrived: false,
    ...overrides,
  } as unknown as AircraftState;
}

function recordingSink(): {
  sink: YieldCommandSink;
  commands: { type: string; aircraftId: string }[];
} {
  const commands: { type: string; aircraftId: string }[] = [];
  return {
    commands,
    sink: {
      issueCommand: (command) => {
        commands.push({
          type: command.type,
          aircraftId: (command as { aircraftId: string }).aircraftId,
        });
        return { accepted: true };
      },
    },
  };
}

describe('decideYield', () => {
  it('makes an arrival yield to a departure', () => {
    const dep = makeAircraft({ id: 'DEP', operation: 'DEPARTURE' });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    expect(decideYield(dep, arr)).toEqual({ yieldAircraftId: 'ARR', reason: 'ARRIVAL_YIELDS' });
    expect(decideYield(arr, dep)).toEqual({ yieldAircraftId: 'ARR', reason: 'ARRIVAL_YIELDS' });
  });

  it('makes the later-scheduled departure yield between two departures', () => {
    const early = makeAircraft({ id: 'EARLY', scheduledDeparture: seconds(100) });
    const late = makeAircraft({ id: 'LATE', scheduledDeparture: seconds(400) });

    expect(decideYield(early, late)).toEqual({ yieldAircraftId: 'LATE', reason: 'LATER_SCHEDULE' });
    expect(decideYield(late, early)).toEqual({ yieldAircraftId: 'LATE', reason: 'LATER_SCHEDULE' });
  });

  it('breaks ties on aircraft id', () => {
    const a = makeAircraft({ id: 'AAA', scheduledDeparture: seconds(100) });
    const b = makeAircraft({ id: 'BBB', scheduledDeparture: seconds(100) });

    expect(decideYield(a, b)).toEqual({ yieldAircraftId: 'BBB', reason: 'ID_TIEBREAK' });
  });
});

describe('GroundYieldManager', () => {
  const conflict = (a1: string, a2: string, distanceMeters: number) => ({
    type: 'GROUND_CONFLICT' as const,
    aircraft1: a1,
    aircraft2: a2,
    distanceMeters,
    severity: 'MODERATE' as const,
    atSeconds: seconds(0),
  });

  it('stops the yielding aircraft when two taxiing aircraft conflict', () => {
    const manager = new GroundYieldManager();
    const { sink, commands } = recordingSink();

    const dep = makeAircraft({
      id: 'DEP',
      operation: 'DEPARTURE',
      scheduledDeparture: seconds(100),
    });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    manager.tick([conflict('DEP', 'ARR', 80)], [dep, arr], sink, seconds(0));

    expect(commands).toHaveLength(1);
    expect(commands[0]!.type).toBe('STOP_TAXI');
    expect(commands[0]!.aircraftId).toBe('ARR');
    expect(manager.heldAircraftId).toBe('ARR');
  });

  it('releases the held aircraft when the conflict clears', () => {
    const manager = new GroundYieldManager();
    const { sink, commands } = recordingSink();

    const dep = makeAircraft({
      id: 'DEP',
      operation: 'DEPARTURE',
      scheduledDeparture: seconds(100),
    });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    manager.tick([conflict('DEP', 'ARR', 80)], [dep, arr], sink, seconds(0));
    expect(manager.heldAircraftId).toBe('ARR');

    // Conflict gone.
    manager.tick([], [dep, arr], sink, seconds(10));

    expect(commands.map((c) => c.type)).toEqual(['STOP_TAXI', 'RESUME_TAXI']);
    expect(manager.heldAircraftId).toBeNull();
  });

  it('does not re-issue a stop while the conflict persists', () => {
    const manager = new GroundYieldManager();
    const { sink, commands } = recordingSink();

    const dep = makeAircraft({
      id: 'DEP',
      operation: 'DEPARTURE',
      scheduledDeparture: seconds(100),
    });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    manager.tick([conflict('DEP', 'ARR', 80)], [dep, arr], sink, seconds(0));
    manager.tick([conflict('DEP', 'ARR', 70)], [dep, arr], sink, seconds(5));

    expect(commands).toHaveLength(1);
  });

  it('ignores conflicts beyond the configured distance', () => {
    const manager = new GroundYieldManager({ conflictDistanceMeters: 100 });
    const { sink, commands } = recordingSink();

    const dep = makeAircraft({
      id: 'DEP',
      operation: 'DEPARTURE',
      scheduledDeparture: seconds(100),
    });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    manager.tick([conflict('DEP', 'ARR', 140)], [dep, arr], sink, seconds(0));

    expect(commands).toHaveLength(0);
  });

  it('reset clears the hold', () => {
    const manager = new GroundYieldManager();
    const { sink } = recordingSink();

    const dep = makeAircraft({
      id: 'DEP',
      operation: 'DEPARTURE',
      scheduledDeparture: seconds(100),
    });
    const arr = makeAircraft({ id: 'ARR', operation: 'ARRIVAL' });

    manager.tick([conflict('DEP', 'ARR', 80)], [dep, arr], sink, seconds(0));
    expect(manager.heldAircraftId).toBe('ARR');

    manager.reset();
    expect(manager.heldAircraftId).toBeNull();
  });
});
