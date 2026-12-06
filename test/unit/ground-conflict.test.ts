import { describe, it, expect } from 'vitest';
import {
  SafetyChecker,
  GROUND_CONFLICT_DISTANCE_METERS,
} from '../../src/core/safety/safety-checker';
import type { AircraftState } from '../../src/core/domain/aircraft-types';

function makeAircraft(overrides: Partial<AircraftState> & { id: string }): AircraftState {
  return {
    id: overrides.id,
    callsign: overrides.id,
    type: 'A320',
    position: overrides.position ?? { x: 0, y: 0 },
    altitude: (overrides.altitude ?? 100) as AircraftState['altitude'],
    speed: (overrides.speed ?? 20) as AircraftState['speed'],
    heading: (overrides.heading ?? 90) as AircraftState['heading'],
    verticalSpeed: (overrides.verticalSpeed ?? 0) as AircraftState['verticalSpeed'],
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: overrides.phase ?? 'TAXI_OUT',
    controlSection: overrides.controlSection ?? 'GROUND',
    operation: overrides.operation ?? 'DEPARTURE',
    clearance: overrides.clearance ?? null,
    assignedRunway: overrides.assignedRunway ?? null,
    taxiRouteNodeIds: overrides.taxiRouteNodeIds ?? null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    gateArrived: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    approachCleared: false,
    assignedGate: overrides.assignedGate ?? null,
    departureAirport: 'RJAA',
    destinationAirport: 'RJTT',
    scheduledDeparture: 0 as AircraftState['scheduledDeparture'],
    scheduledArrival: 0 as AircraftState['scheduledArrival'],
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    taxiRouteExhausted: overrides.taxiRouteExhausted ?? false,
    climbOutComplete: overrides.climbOutComplete ?? false,
    hasRotated: overrides.hasRotated ?? false,
    touchdownDetected: overrides.touchdownDetected ?? false,
    stabilisedOnFinal: overrides.stabilisedOnFinal ?? false,
  };
}

describe('ground conflict detection', () => {
  it('detects two aircraft close on the same taxiway', () => {
    const checker = new SafetyChecker();

    const a = makeAircraft({ id: 'A1', position: { x: 0, y: 200 } });
    const b = makeAircraft({ id: 'A2', position: { x: 80, y: 200 } });

    // The checker runs on a 6-tick cadence and resets findings between passes. Run enough calls
    // and capture the last pass that produced a finding.
    let lastFindings = checker.findings;
    for (let i = 0; i < 12; i++) {
      checker.checkAll([a, b], i as AircraftState['scheduledDeparture']);
      if (checker.findings.length > 0) lastFindings = checker.findings;
    }

    const conflict = lastFindings.find((f) => f.type === 'GROUND_CONFLICT');
    expect(conflict).toBeDefined();
    expect(conflict!.type).toBe('GROUND_CONFLICT');
  });

  it('does not flag aircraft far apart', () => {
    const checker = new SafetyChecker();

    const a = makeAircraft({ id: 'A1', position: { x: 0, y: 200 } });
    const b = makeAircraft({ id: 'A2', position: { x: 500, y: 200 } });

    for (let i = 0; i < 10; i++) {
      checker.checkAll([a, b], i as AircraftState['scheduledDeparture']);
    }

    const conflict = checker.findings.find((f) => f.type === 'GROUND_CONFLICT');
    expect(conflict).toBeUndefined();
  });

  it('does not flag aircraft on different taxiways (lateral offset)', () => {
    const checker = new SafetyChecker();

    const a = makeAircraft({ id: 'A1', position: { x: 0, y: 200 } });
    const b = makeAircraft({ id: 'A2', position: { x: 80, y: 400 } });

    for (let i = 0; i < 10; i++) {
      checker.checkAll([a, b], i as AircraftState['scheduledDeparture']);
    }

    const conflict = checker.findings.find((f) => f.type === 'GROUND_CONFLICT');
    expect(conflict).toBeUndefined();
  });

  it('flags severe conflict when very close', () => {
    const checker = new SafetyChecker();

    const a = makeAircraft({ id: 'A1', position: { x: 0, y: 200 } });
    const b = makeAircraft({ id: 'A2', position: { x: 30, y: 200 } });

    let lastFindings = checker.findings;
    for (let i = 0; i < 12; i++) {
      checker.checkAll([a, b], i as AircraftState['scheduledDeparture']);
      if (checker.findings.length > 0) lastFindings = checker.findings;
    }

    const conflict = lastFindings.find((f) => f.type === 'GROUND_CONFLICT');
    expect(conflict).toBeDefined();
    if (conflict?.type === 'GROUND_CONFLICT') {
      expect(conflict.severity).toBe('SEVERE');
    }
  });

  it('exempts airborne aircraft from ground conflict', () => {
    const checker = new SafetyChecker();

    const a = makeAircraft({ id: 'A1', position: { x: 0, y: 200 }, phase: 'INITIAL_CLIMB' });
    const b = makeAircraft({ id: 'A2', position: { x: 80, y: 200 }, phase: 'TAXI_OUT' });

    for (let i = 0; i < 10; i++) {
      checker.checkAll([a, b], i as AircraftState['scheduledDeparture']);
    }

    const conflict = checker.findings.find((f) => f.type === 'GROUND_CONFLICT');
    expect(conflict).toBeUndefined();
  });

  it('uses the documented conflict distance threshold', () => {
    expect(GROUND_CONFLICT_DISTANCE_METERS).toBe(150);
  });
});
