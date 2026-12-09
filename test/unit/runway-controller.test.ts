/**
 * Tests for the runway controller.
 *
 * Occupancy is what prevents two aircraft being cleared onto the same runway, so
 * the transitions in and out of "occupied" are tested explicitly, including the
 * cases that used to be wrong: a gate-adjacent position reading as an incursion,
 * and a stopped aircraft counting as still committed.
 */

import { describe, it, expect } from 'vitest';
import {
  MIN_LANDING_SPACING_SECONDS,
  RunwayController,
  type RunwayEvent,
} from '../../src/core/airport/runway-controller';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build a minimal aircraft for controller tests. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'TEST01',
    type: 'A320',
    // On the runway centreline. Occupancy is decided by geometry now, so a fixture parked off to
    // the side would not count as occupying the surface.
    position: position(0, 0),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(270),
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

describe('runway: constants', () => {
  it('uses a three minute landing spacing', () => {
    expect(MIN_LANDING_SPACING_SECONDS).toBe(180);
  });
});

describe('runway: occupancy tracking', () => {
  it('starts with the runway clear', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    expect(controller.isRunwayClear()).toBe(true);
    expect(controller.occupant()).toBeNull();
  });

  it('reports occupancy when an aircraft is in the takeoff roll', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [makeAircraft({ phase: 'TAKEOFF_ROLL', position: position(-1400, 0) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(false);
    expect(controller.occupant()).toBe('AC1');
  });

  it('reports occupancy when an aircraft is in the landing roll', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [makeAircraft({ phase: 'LANDING_ROLL', position: position(-1400, 0) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(false);
    expect(controller.occupant()).toBe('AC1');
  });

  it('does not treat an aircraft parked at a gate as occupying the runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    // At the gate, well north of the runway.
    const aircraft = [makeAircraft({ phase: 'AT_GATE', position: position(-1000, 400) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(true);
  });

  it('does not treat an aircraft at the airport reference point as occupying the runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    // The origin sits on the centreline, but a parked aircraft is not an occupant.
    const aircraft = [makeAircraft({ phase: 'AT_GATE', position: position(0, 0) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(true);
  });

  it('treats a taxiing aircraft over the surface as occupying it', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    // Taxiing out and already across the centreline.
    const aircraft = [makeAircraft({ phase: 'TAXI_OUT', position: position(0, 0) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(false);
    expect(controller.occupant()).toBe('AC1');
  });

  it('does not treat a taxiing aircraft still short of the runway as occupying it', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    // Taxiing out but still on the parallel taxiway.
    const aircraft = [makeAircraft({ phase: 'TAXI_OUT', position: position(0, 200) })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(true);
  });

  it('ignores an aircraft assigned to a different runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [
      makeAircraft({
        phase: 'TAKEOFF_ROLL',
        assignedRunway: 'RWY16',
        position: position(-1400, 0),
      }),
    ];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.isRunwayClear()).toBe(true);
  });

  it('emits RUNWAY_OCCUPIED when an aircraft takes the runway', () => {
    const events: RunwayEvent[] = [];
    const controller = new RunwayController({
      airport: SAKURA_AIRPORT,
      onEvent: (e) => events.push(e),
    });

    controller.updateOccupancy([makeAircraft({ phase: 'TAKEOFF_ROLL' })], seconds(0));

    expect(events).toEqual([{ type: 'RUNWAY_OCCUPIED', runway: 'RWY27', aircraftId: 'AC1' }]);
  });

  it('emits RUNWAY_VACATED when the aircraft leaves', () => {
    const events: RunwayEvent[] = [];
    const controller = new RunwayController({
      airport: SAKURA_AIRPORT,
      onEvent: (e) => events.push(e),
    });

    // Occupied, then clear.
    controller.updateOccupancy([makeAircraft({ phase: 'TAKEOFF_ROLL' })], seconds(0));
    controller.updateOccupancy([makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' })], seconds(30));

    expect(events).toHaveLength(2);
    expect(events[1]).toEqual({ type: 'RUNWAY_VACATED', runway: 'RWY27', aircraftId: 'AC1' });
  });

  it('does not re-emit occupancy while the same aircraft stays on', () => {
    const events: RunwayEvent[] = [];
    const controller = new RunwayController({
      airport: SAKURA_AIRPORT,
      onEvent: (e) => events.push(e),
    });

    for (let i = 0; i < 5; i++) {
      controller.updateOccupancy([makeAircraft({ phase: 'TAKEOFF_ROLL' })], seconds(i));
    }

    // One transition in, no repeats.
    expect(events.filter((e) => e.type === 'RUNWAY_OCCUPIED')).toHaveLength(1);
  });

  it('records when the runway became occupied', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    controller.updateOccupancy([makeAircraft({ phase: 'TAKEOFF_ROLL' })], seconds(42));

    expect(controller.getOccupancy().occupiedSinceSeconds).toBe(seconds(42));
  });
});

describe('runway: sequencing', () => {
  it('lists aircraft cleared to land in order', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [
      makeAircraft({
        id: 'LEAD',
        phase: 'FINAL_APPROACH',
        clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      }),
      makeAircraft({
        id: 'TRAIL',
        phase: 'DESCENT',
        clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(1) },
      }),
    ];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.getLandingSequence()).toEqual(['LEAD', 'TRAIL']);
  });

  it('lists aircraft waiting before the runway as the departure queue', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [makeAircraft({ id: 'DEP', phase: 'WAITING_BEFORE_RUNWAY' })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.getDepartureQueue()).toEqual(['DEP']);
  });

  it('does not queue an airborne aircraft for departure', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' })];

    controller.updateOccupancy(aircraft, seconds(0));

    expect(controller.getDepartureQueue()).toEqual([]);
  });
});

describe('runway: touchdown tracking', () => {
  it('records a touchdown and measures elapsed time', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    controller.recordTouchdown('AC1', seconds(100));

    expect(controller.getTouchdownTime('AC1')).toBe(seconds(100));
    expect(controller.secondsSinceTouchdown('AC1', seconds(160))).toBe(60);
  });

  it('returns null for an aircraft that has not landed', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    expect(controller.getTouchdownTime('NOPE')).toBeNull();
    expect(controller.secondsSinceTouchdown('NOPE', seconds(0))).toBeNull();
  });

  it('clears touchdown records on reset', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    controller.recordTouchdown('AC1', seconds(100));
    controller.reset();

    expect(controller.getTouchdownTime('AC1')).toBeNull();
  });
});

describe('runway: conflict detection', () => {
  it('reports no conflicts for a single aircraft on final', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const aircraft = [makeAircraft({ phase: 'FINAL_APPROACH', position: position(-5000, 0) })];

    expect(controller.detectConflicts(aircraft)).toEqual([]);
  });

  it('reports a landing spacing violation between two aircraft on final', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    // Two aircraft on final, close together so the time gap is small.
    const lead = makeAircraft({
      id: 'LEAD',
      phase: 'FINAL_APPROACH',
      position: position(-5000, 0),
    });
    const trail = makeAircraft({
      id: 'TRAIL',
      phase: 'FINAL_APPROACH',
      position: position(-6000, 0),
      speed: knots(140),
    });

    const conflicts = controller.detectConflicts([lead, trail]);
    const spacing = conflicts.find((c) => c.type === 'LANDING_SPACING_VIOLATION');

    expect(spacing).toBeDefined();
    expect(spacing?.severity).toBe('SEVERE');
  });

  it('reports a mixed operation conflict when landing and departing together', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    const landing = makeAircraft({
      id: 'LAND',
      phase: 'FINAL_APPROACH',
      position: position(-5000, 0),
    });
    const departing = makeAircraft({
      id: 'DEP',
      phase: 'TAKEOFF_ROLL',
      position: position(-1400, 0),
      clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
    });

    const conflicts = controller.detectConflicts([landing, departing]);

    expect(conflicts.some((c) => c.type === 'MIXED_OPERATION_CONFLICT')).toBe(true);
  });

  it('reports an aircraft taxiing onto the runway without clearance', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    // Taxiing in and over the surface, with no landing or takeoff clearance.
    const taxiing = makeAircraft({
      id: 'TAXI',
      phase: 'TAXI_IN',
      position: position(0, 0),
      clearance: null,
    });

    const conflicts = controller.detectConflicts([taxiing]);
    const incursion = conflicts.find((c) => c.type === 'UNAUTHORIZED_RUNWAY_ENTRY');

    expect(incursion).toBeDefined();
    expect(incursion?.severity).toBe('SEVERE');
  });

  it('does not report an incursion for an aircraft with a valid clearance', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    const taxiing = makeAircraft({
      id: 'TAXI',
      phase: 'TAXI_IN',
      position: position(0, 0),
      clearance: { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
    });

    const conflicts = controller.detectConflicts([taxiing]);

    expect(conflicts.filter((c) => c.type === 'UNAUTHORIZED_RUNWAY_ENTRY')).toHaveLength(0);
  });

  it('does not report an incursion for an aircraft short of the runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    // On the parallel taxiway, not the pavement.
    const taxiing = makeAircraft({ id: 'TAXI', phase: 'TAXI_OUT', position: position(0, 200) });

    expect(controller.detectConflicts([taxiing])).toEqual([]);
  });

  it('returns null spacing when the lead aircraft is not moving', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    const stopped = makeAircraft({ id: 'LEAD', phase: 'FINAL_APPROACH', speed: knots(0) });
    const trail = makeAircraft({
      id: 'TRAIL',
      phase: 'FINAL_APPROACH',
      position: position(-6000, 0),
    });

    // A zero approach speed makes the time estimate meaningless.
    expect(controller.landingSpacing(stopped, trail)).toBeNull();
  });
});

describe('runway: reset', () => {
  it('clears occupancy and queues', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    controller.updateOccupancy(
      [
        makeAircraft({ phase: 'TAKEOFF_ROLL' }),
        makeAircraft({
          id: 'DEP',
          phase: 'WAITING_BEFORE_RUNWAY',
        }),
      ],
      seconds(0),
    );

    expect(controller.isRunwayClear()).toBe(false);

    controller.reset();

    expect(controller.isRunwayClear()).toBe(true);
    expect(controller.getLandingSequence()).toEqual([]);
    expect(controller.getDepartureQueue()).toEqual([]);
  });
});

describe('runway: airport accessors', () => {
  it('exposes the active runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    expect(controller.activeRunway.id).toBe(getActiveRunway(SAKURA_AIRPORT).id);
  });

  it('looks up a runway by id', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    expect(controller.runway('RWY27').designation).toBe('27');
  });

  it('throws for an unknown runway', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    expect(() => controller.runway('RWY99')).toThrow(/Unknown runway/);
  });
});

describe('runway: occupancy release on exit', () => {
  it('releases the runway once an aircraft rolls clear of the pavement', () => {
    const events: RunwayEvent[] = [];
    const controller = new RunwayController({
      airport: SAKURA_AIRPORT,
      onEvent: (e) => events.push(e),
    });

    // On the surface and rolling out.
    controller.updateOccupancy([makeAircraft({ phase: 'LANDING_ROLL' })], seconds(0));
    expect(controller.getOccupancy('RWY27').isOccupied).toBe(true);

    // Still in LANDING_ROLL, but past the far end of the runway: it has vacated through an exit and
    // is taxiing clear. Holding the runway behind it would block every following movement.
    controller.updateOccupancy(
      [makeAircraft({ phase: 'LANDING_ROLL', position: position(-3000, 0) })],
      seconds(60),
    );

    expect(controller.getOccupancy('RWY27').isOccupied).toBe(false);
    expect(events).toContainEqual({ type: 'RUNWAY_VACATED', runway: 'RWY27', aircraftId: 'AC1' });
  });

  it('retains occupancy despite a stale vacated flag while still on the pavement', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    controller.updateOccupancy(
      [makeAircraft({ phase: 'LANDING_ROLL', vacatedRunway: true })],
      seconds(0),
    );

    expect(controller.getOccupancy('RWY27').isOccupied).toBe(true);
  });

  it('keeps an arrival occupying the runway during taxi-in until it is geometrically clear', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const arrival = makeAircraft({ phase: 'TAXI_IN', vacatedRunway: true });

    controller.updateOccupancy([arrival], seconds(0));
    expect(controller.occupant()).toBe(arrival.id);

    controller.updateOccupancy([{ ...arrival, position: position(0, 100) }], seconds(1));
    expect(controller.isRunwayClear()).toBe(true);
  });

  it('reserves the runway for an entering aircraft and excludes only the requester', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });
    const entering = makeAircraft({
      id: 'ENTRY',
      phase: 'ENTERING_RUNWAY',
      position: position(0, 100),
    });
    expect(controller.blockingAircraft('RWY27', [entering], 'OTHER')).toBe('ENTRY');
    expect(controller.blockingAircraft('RWY27', [entering], 'ENTRY')).toBeNull();

    const linedUp = { ...entering, phase: 'LINED_UP' as const, position: position(0, 0) };
    controller.updateOccupancy([linedUp], seconds(1));
    expect(controller.occupant()).toBe('ENTRY');
    expect(controller.blockingAircraft('RWY27', [linedUp], 'ENTRY')).toBeNull();

    const arrival = makeAircraft({ id: 'ARR', phase: 'TAXI_IN' });
    expect(controller.blockingAircraft('RWY27', [linedUp, arrival], 'ENTRY')).toBe('ARR');
  });

  it('lets a following aircraft be cleared once the runway is clear', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    controller.updateOccupancy([makeAircraft({ phase: 'LANDING_ROLL' })], seconds(0));
    expect(controller.getOccupancy('RWY27').isOccupied).toBe(true);

    // The leader rolls off; the follower is no longer blocked.
    controller.updateOccupancy(
      [makeAircraft({ phase: 'LANDING_ROLL', position: position(-3000, 0) })],
      seconds(60),
    );

    expect(controller.getOccupancy('RWY27').occupyingAircraftId).toBeNull();
  });
});

describe('taxi crossing authorisation', () => {
  it('does not report an incursion for a taxi clearance bound for the holding point', () => {
    // Every path from the parallel taxiway to the holding point crosses the paved surface, so a
    // gate-to-holding-point taxi must not score as an unauthorised entry.
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    const aircraft = makeAircraft({
      phase: 'TAXI_OUT',
      position: position(0, 0), // On the runway surface at exit B.
      clearance: {
        type: 'TAXI',
        destination: 'RWY27_HOLDING_RIGHT',
        routeNodeIds: ['TWY_A_START', 'RWY27_EXIT_B', 'RWY27_HOLDING_RIGHT'],
        issuedAt: seconds(0),
      },
    });

    const conflicts = controller.detectConflicts([aircraft]);
    expect(conflicts.filter((c) => c.type === 'UNAUTHORIZED_RUNWAY_ENTRY')).toHaveLength(0);
  });

  it('reports an incursion for a taxi clearance bound elsewhere', () => {
    const controller = new RunwayController({ airport: SAKURA_AIRPORT });

    const aircraft = makeAircraft({
      phase: 'TAXI_OUT',
      position: position(0, 0),
      clearance: {
        type: 'TAXI',
        destination: 'GATE_3_EXIT',
        routeNodeIds: ['RWY27_EXIT_B', 'TWY_A_START'],
        issuedAt: seconds(0),
      },
    });

    const conflicts = controller.detectConflicts([aircraft]);
    expect(conflicts.filter((c) => c.type === 'UNAUTHORIZED_RUNWAY_ENTRY')).toHaveLength(1);
  });
});
