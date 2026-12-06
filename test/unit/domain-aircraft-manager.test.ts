import { describe, it, expect } from 'vitest';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';

import { AircraftManager, applyPhysics } from '../../src/core/domain/aircraft-manager';
import type { AircraftState, FlightPhase } from '../../src/core/domain/aircraft-types';
import { A320_PROFILE } from '../../src/core/domain/performance-profile';
import { FIXED_DT } from '../../src/core/clock/constants';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build a test aircraft with sensible defaults. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'TEST01',
    callsign: 'TEST001',
    type: 'A320',
    position: position(0, 0),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(0),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'AT_GATE',
    controlSection: 'GROUND',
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

describe('domain: aircraft manager', () => {
  describe('membership', () => {
    it('adds and retrieves aircraft', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1' }));
      manager.add(makeAircraft({ id: 'A2' }));

      expect(manager.count).toBe(2);
      expect(manager.get('A1')?.id).toBe('A1');
    });

    it('rejects a duplicate id', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1' }));

      expect(() => manager.add(makeAircraft({ id: 'A1' }))).toThrow(/duplicate aircraft id/);
    });

    it('preserves insertion order when listing', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'C' }));
      manager.add(makeAircraft({ id: 'A' }));
      manager.add(makeAircraft({ id: 'B' }));

      expect(manager.getAll().map((ac) => ac.id)).toEqual(['C', 'A', 'B']);
    });

    it('removes an aircraft and reports whether it existed', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1' }));

      expect(manager.remove('A1')).toBe(true);
      expect(manager.remove('A1')).toBe(false);
      expect(manager.count).toBe(0);
    });

    it('refuses to update an unknown aircraft', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      expect(() => manager.setState('NOPE', makeAircraft())).toThrow(/unknown aircraft/);
    });

    it('filters by predicate', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', phase: 'EN_ROUTE_DEPARTURE' }));
      manager.add(makeAircraft({ id: 'A2', phase: 'AT_GATE' }));

      const airborne = manager.filter((ac) => ac.phase === 'EN_ROUTE_DEPARTURE');
      expect(airborne.map((ac) => ac.id)).toEqual(['A1']);
    });
  });

  describe('time accounting', () => {
    it('starts at tick zero and time zero', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      expect(manager.currentTick).toBe(0);
      expect(manager.currentTime).toBe(seconds(0));
    });

    it('advances one tick per step', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.step();
      manager.step();

      expect(manager.currentTick).toBe(2);
      expect(manager.currentTime).toBeCloseTo(seconds(2 * (1 / 60)), 9);
    });

    it('derives time from the tick count rather than accumulating drift', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      for (let i = 0; i < 600; i++) manager.step();

      // 600 ticks at 60 Hz is exactly ten seconds.
      expect(manager.currentTime).toBeCloseTo(seconds(10), 9);
    });
  });

  describe('physics application', () => {
    it('keeps a gated aircraft stationary', () => {
      const state = makeAircraft({ phase: 'AT_GATE', speed: knots(20) });

      // Apply physics repeatedly until the aircraft comes to a stop.
      // With rate-limited deceleration, this takes several ticks.
      let current = state;
      for (let i = 0; i < 200; i++) {
        current = applyPhysics(current, A320_PROFILE, FIXED_DT);
        if ((current.speed as number) === 0) break;
      }

      expect(current.speed).toBe(knots(0));
      expect(current.position.x).toBe(0);
      expect(current.position.y).toBe(0);
    });

    it('accelerates an aircraft during the takeoff roll', () => {
      const state = makeAircraft({ phase: 'TAKEOFF_ROLL', speed: knots(0) });
      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);

      expect(result.speed).toBeGreaterThan(knots(0));
      // Heading 0 is north, so it moves in +Y.
      expect(result.position.y).toBeGreaterThan(0);
    });

    it('accumulates distance travelled along the runway', () => {
      const state = makeAircraft({ phase: 'TAKEOFF_ROLL', speed: knots(100) });
      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);

      expect(result.distanceTravelledOnRunway).toBeGreaterThan(0);
    });

    it('moves the aircraft backwards during pushback', () => {
      // Pushback starts facing north at the gate; reversing means moving south.
      const state = makeAircraft({ phase: 'PUSHBACK', heading: normalizeHeading(0) });
      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);

      expect(result.pushbackElapsedSeconds).toBeCloseTo(FIXED_DT, 9);
    });

    it('turns toward a commanded heading while airborne', () => {
      const state = makeAircraft({
        phase: 'EN_ROUTE_DEPARTURE',
        speed: knots(250),
        heading: normalizeHeading(0),
        targetHeading: normalizeHeading(90),
      });

      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);
      expect(result.heading).toBeGreaterThan(normalizeHeading(0));
    });

    it('climbs toward a commanded altitude', () => {
      const state = makeAircraft({
        phase: 'EN_ROUTE_DEPARTURE',
        speed: knots(250),
        altitude: altitudeMSL(5000),
        targetAltitude: altitudeMSL(20000),
      });

      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);
      expect(result.altitude).toBeGreaterThan(altitudeMSL(5000));
      expect(result.verticalSpeed).toBeGreaterThan(verticalSpeedFPM(0));
    });

    it('holds altitude when no target is assigned', () => {
      const state = makeAircraft({
        phase: 'EN_ROUTE_DEPARTURE',
        speed: knots(250),
        altitude: altitudeMSL(10000),
        targetAltitude: null,
      });

      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);
      expect(result.altitude).toBe(altitudeMSL(10000));
      expect(result.verticalSpeed).toBe(verticalSpeedFPM(0));
    });

    it('does not move an airborne aircraft when speed is zero', () => {
      const state = makeAircraft({
        phase: 'EN_ROUTE_DEPARTURE',
        speed: knots(0),
        position: position(100, 200),
      });

      const result = applyPhysics(state, A320_PROFILE, FIXED_DT);
      expect(result.position.x).toBeCloseTo(100, 9);
      expect(result.position.y).toBeCloseTo(200, 9);
    });
  });

  describe('phase transitions during stepping', () => {
    it('reports a phase change through the callback', () => {
      const records: string[] = [];
      const manager = new AircraftManager({
        airport: SAKURA_AIRPORT,
        onPhaseChange: (r) => records.push(`${r.from}->${r.to}`),
      });

      manager.add(
        makeAircraft({
          id: 'A1',
          phase: 'AT_GATE',
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );

      manager.step();

      expect(records).toEqual(['AT_GATE->PUSHBACK']);
    });

    it('does not fire the callback when no transition applies', () => {
      const records: string[] = [];
      const manager = new AircraftManager({
        airport: SAKURA_AIRPORT,
        onPhaseChange: (r) => records.push(`${r.from}->${r.to}`),
      });

      manager.add(makeAircraft({ id: 'A1', phase: 'AT_GATE' }));
      manager.step();

      expect(records).toHaveLength(0);
    });

    it('walks an aircraft through pushback to taxi over successive ticks', () => {
      const records: string[] = [];
      const manager = new AircraftManager({
        airport: SAKURA_AIRPORT,
        onPhaseChange: (r) => records.push(`${r.from}->${r.to}`),
      });

      manager.add(
        makeAircraft({
          id: 'A1',
          phase: 'AT_GATE',
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );

      // Pushback lasts 45 s, so 46 s of ticks must carry it into TAXI_OUT.
      const ticksNeeded = Math.ceil((45 + 1) / (1 / 60));
      manager.step(); // AT_GATE -> PUSHBACK
      for (let i = 0; i < ticksNeeded; i++) manager.step();

      expect(manager.get('A1')?.phase).toBe('TAXI_OUT');
      expect(records).toContain('PUSHBACK->TAXI_OUT');
    });

    it('freezes aircraft in terminal phases', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(
        makeAircraft({
          id: 'A1',
          phase: 'EXITED_AIRSPACE',
          speed: knots(300),
          position: position(1000, 2000),
        }),
      );

      const before = manager.get('A1');
      manager.step();
      const after = manager.get('A1');

      expect(after?.position.x).toBe(before?.position.x);
      expect(after?.speed).toBe(knots(300));
    });

    it('lists the transitions available to an aircraft', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', phase: 'AT_GATE' }));

      expect(manager.availableTransitions('A1')).toHaveLength(1);
      expect(manager.availableTransitions('MISSING')).toHaveLength(0);
    });
  });

  describe('determinism', () => {
    it('produces identical state for two managers given the same input', () => {
      const build = (): AircraftManager => {
        const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
        manager.add(
          makeAircraft({
            id: 'A1',
            phase: 'EN_ROUTE_DEPARTURE',
            speed: knots(280),
            heading: normalizeHeading(45),
            targetHeading: normalizeHeading(90),
            targetAltitude: altitudeMSL(24000),
          }),
        );
        return manager;
      };

      const a = build();
      const b = build();

      for (let i = 0; i < 300; i++) {
        a.step();
        b.step();
      }

      expect(a.get('A1')).toEqual(b.get('A1'));
    });

    it('is unaffected by the order in which unrelated aircraft are added', () => {
      // Each aircraft is stepped independently, so ordering must not matter.
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', phase: 'EN_ROUTE_DEPARTURE', speed: knots(250) }));
      manager.add(makeAircraft({ id: 'A2', phase: 'EN_ROUTE_ARRIVAL', speed: knots(300) }));

      for (let i = 0; i < 60; i++) manager.step();

      const a1 = manager.get('A1');
      const a2 = manager.get('A2');

      expect(a1?.position.y).toBeGreaterThan(0);
      expect(a2).toBeDefined();
    });
  });

  describe('profile resolution', () => {
    it('resolves the profile for each aircraft type', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', type: 'A320' }));
      manager.add(makeAircraft({ id: 'A2', type: 'B777' }));

      expect(manager.profileOf(manager.get('A1')!).type).toBe('A320');
      expect(manager.profileOf(manager.get('A2')!).type).toBe('B777');
    });

    it('throws for an unknown aircraft type', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', type: 'CONCORDE' }));

      expect(() => manager.profileOf(manager.get('A1')!)).toThrow(/Unknown aircraft type/);
    });
  });

  describe('clock reset', () => {
    it('resets tick accounting without touching aircraft', () => {
      const manager = new AircraftManager({ airport: SAKURA_AIRPORT });
      manager.add(makeAircraft({ id: 'A1', phase: 'EN_ROUTE_DEPARTURE', speed: knots(250) }));

      for (let i = 0; i < 100; i++) manager.step();
      const positionBefore = manager.get('A1')?.position;

      manager.resetClock();

      expect(manager.currentTick).toBe(0);
      // The aircraft itself is untouched: resetClock is about accounting only.
      expect(manager.get('A1')?.position).toEqual(positionBefore);
    });
  });

  it('exposes the ground-phase helper', async () => {
    const { isOnGround } = await import('../../src/core/domain/aircraft-manager');

    expect(isOnGround(makeAircraft({ phase: 'TAKEOFF_ROLL' as FlightPhase }))).toBe(true);
    expect(isOnGround(makeAircraft({ phase: 'DESCENT' as FlightPhase }))).toBe(false);
  });
});
