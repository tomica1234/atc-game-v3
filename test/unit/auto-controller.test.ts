import { describe, it, expect } from 'vitest';
import { AutoController, type AutoCommandSink } from '../../src/core/engine/auto-controller';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import { buildTaxiwayGraph } from '../../src/core/airport/taxiway-graph';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { seconds } from '../../src/core/units/time';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots } from '../../src/core/units/speed';

/** Minimal aircraft factory for auto-controller tests. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'JAL123',
    type: 'A320',
    position: { x: 0, y: 0 },
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: 90,
    verticalSpeed: 0,
    phase: 'AT_GATE',
    operation: 'DEPARTURE',
    controlSection: 'GROUND',
    clearance: null,
    taxiRouteNodeIds: null,
    taxiRouteIndex: 0,
    hasPendingRequest: false,
    pendingRequestId: null,
    scheduledDeparture: 0,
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

/** A sink that records commands and accepts everything. */
function recordingSink(): { sink: AutoCommandSink; commands: unknown[] } {
  const commands: unknown[] = [];
  return {
    commands,
    sink: {
      issueCommand: (command) => {
        commands.push(command);
        return { accepted: true };
      },
    },
  };
}

describe('AutoController', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('pushes back an aircraft at the gate outside the player duty', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink, commands } = recordingSink();
    const aircraft = makeAircraft({ phase: 'AT_GATE', controlSection: 'GROUND' });

    const issued = controller.tick(aircraft, sink, seconds(0));

    expect(issued).toBe(1);
    expect(commands).toHaveLength(1);
    expect((commands[0] as { type: string }).type).toBe('PUSHBACK_APPROVED');
  });

  it('leaves aircraft in the player duty alone', () => {
    const controller = new AutoController({
      playerDuty: 'GROUND',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink, commands } = recordingSink();
    const aircraft = makeAircraft({ phase: 'AT_GATE', controlSection: 'GROUND' });

    const issued = controller.tick(aircraft, sink, seconds(0));

    expect(issued).toBe(0);
    expect(commands).toHaveLength(0);
  });

  it('does not repeat a pushback for the same aircraft', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink } = recordingSink();
    const aircraft = makeAircraft({ phase: 'AT_GATE', controlSection: 'GROUND' });

    controller.tick(aircraft, sink, seconds(0));
    const second = controller.tick(aircraft, sink, seconds(1));

    expect(second).toBe(0);
  });

  it('clears takeoff at the holding point', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink, commands } = recordingSink();
    const aircraft = makeAircraft({
      phase: 'WAITING_BEFORE_RUNWAY',
      // The player's duty is TOWER in this test, so the auto-controller only acts on
      // aircraft outside it. Use DEPARTURE to prove the auto path fires.
      controlSection: 'DEPARTURE',
      // The validator requires a taxi clearance before takeoff.
      clearance: {
        type: 'TAXI',
        routeNodeIds: ['N1'],
        destination: 'HOLD',
        issuedAt: seconds(0),
      },
    });

    controller.tick(aircraft, sink, seconds(0));

    expect(commands).toHaveLength(1);
    expect((commands[0] as { type: string }).type).toBe('CLEAR_TAKEOFF');
  });

  it('starts the descent of a high arrival', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink, commands } = recordingSink();
    const aircraft = makeAircraft({
      phase: 'EN_ROUTE_ARRIVAL',
      operation: 'ARRIVAL',
      controlSection: 'APPROACH',
      altitude: altitudeMSL(9000),
    });

    controller.tick(aircraft, sink, seconds(0));

    expect(commands).toHaveLength(1);
    expect((commands[0] as { type: string }).type).toBe('CHANGE_ALTITUDE');
  });

  it('clears an arrival to land on final approach', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink, commands } = recordingSink();
    const aircraft = makeAircraft({
      phase: 'FINAL_APPROACH',
      operation: 'ARRIVAL',
      // Not the player's duty (TOWER), so the auto-controller handles it.
      controlSection: 'APPROACH',
    });

    controller.tick(aircraft, sink, seconds(0));

    expect(commands).toHaveLength(1);
    expect((commands[0] as { type: string }).type).toBe('CLEAR_TO_LAND');
  });

  it('release forgets an aircraft so its id can be reused', () => {
    const controller = new AutoController({
      playerDuty: 'TOWER',
      airport: SAKURA_AIRPORT,
      graph,
    });

    const { sink } = recordingSink();
    const aircraft = makeAircraft({ phase: 'AT_GATE', controlSection: 'GROUND' });

    controller.tick(aircraft, sink, seconds(0));
    controller.release('AC1');
    const afterRelease = controller.tick(aircraft, sink, seconds(1));

    expect(afterRelease).toBe(1);
  });
});
