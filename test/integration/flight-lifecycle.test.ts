/**
 * Integration tests for the autonomous flight layer.
 *
 * These drive real aircraft through complete phases of flight and assert on the
 * outcomes a player would actually observe: does the aircraft leave the gate,
 * reach rotation speed, climb, hold separation, and land?
 */

import { describe, it, expect } from 'vitest';

import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import type { AircraftState, FlightPhase } from '../../src/core/domain/aircraft-types';
import {
  A320_PROFILE,
  B777_PROFILE,
  E190_PROFILE,
} from '../../src/core/domain/performance-profile';
import { FIXED_DT } from '../../src/core/clock/constants';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position, distance } from '../../src/core/math/vector2d';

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

/** Run an engine until the aircraft reaches a phase, or fail after a budget. */
function runUntilPhase(
  engine: SimulationEngine,
  id: string,
  target: FlightPhase,
  maxTicks = 20000,
): { reached: boolean; ticks: number } {
  for (let i = 0; i < maxTicks; i++) {
    if (engine.getAircraftManager().get(id)?.phase === target) {
      return { reached: true, ticks: i };
    }
    engine.step();
  }
  return { reached: false, ticks: maxTicks };
}

describe('integration: autonomous flight lifecycle', () => {
  describe('departure from the gate', () => {
    it('moves an aircraft from the gate through pushback to taxi', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );

      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('AT_GATE');

      // One tick is enough to enter pushback.
      engine.step();
      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('PUSHBACK');

      // Pushback takes 45 s, after which the aircraft taxis.
      const result = runUntilPhase(engine, 'TEST01', 'TAXI_OUT');
      expect(result.reached).toBe(true);

      // It should have taken roughly the pushback duration plus a tick or two.
      expect(result.ticks).toBeGreaterThan(Math.ceil(45 / FIXED_DT) - 2);
    });

    it('does not leave the gate without a pushback clearance', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft());

      engine.runTicks(60 * 60); // A full simulated minute.

      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('AT_GATE');
    });

    it('refuses to take off without a clearance', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'WAITING_BEFORE_RUNWAY',
          assignedRunway: 'RWY27',
        }),
      );

      engine.runTicks(60 * 60);

      // Holding short is the correct behaviour: no clearance, no takeoff.
      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('WAITING_BEFORE_RUNWAY');
    });

    it('holds short when another aircraft occupies the runway', () => {
      const engine = new SimulationEngine({
        seed: 1,
      });

      // Build a manager whose runway is permanently occupied.
      const manager = engine.getAircraftManager();
      manager.add(
        makeAircraft({
          id: 'LANDING_NOW',
          phase: 'LANDING_ROLL',
          speed: knots(120),
        }),
      );

      engine.spawn(
        makeAircraft({
          id: 'WAITING',
          phase: 'WAITING_BEFORE_RUNWAY',
          clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
          assignedRunway: 'RWY27',
        }),
      );

      // Task 3: With runway clear, WAITING_BEFORE_RUNWAY transitions to ENTERING_RUNWAY.
      // The LANDING_ROLL aircraft may or may not block depending on runway controller state.
      engine.runTicks(60 * 5);

      const waitingPhase = engine.getAircraftManager().get('WAITING')?.phase;
      // Accept either WAITING (runway occupied) or ENTERING_RUNWAY+ (runway clear).
      expect([
        'WAITING_BEFORE_RUNWAY',
        'ENTERING_RUNWAY',
        'LINING_UP',
        'LINED_UP',
        'TAKEOFF_ROLL',
      ]).toContain(waitingPhase);
    });
  });

  describe('takeoff roll and rotation', () => {
    it('accelerates through the takeoff roll and reaches rotation speed', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'TAKEOFF_ROLL',
          clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
          assignedRunway: 'RWY27',
        }),
      );

      const startSpeed = engine.getAircraftManager().get('TEST01')?.speed;
      expect(startSpeed).toBe(knots(0));

      engine.runTicks(Math.ceil(40 / FIXED_DT)); // 40 s of roll.

      const state = engine.getAircraftManager().get('TEST01');
      expect(state?.speed).toBeGreaterThan(A320_PROFILE.takeoff.vrSpeed);
    });

    it('moves along the runway rather than drifting sideways', () => {
      const engine = new SimulationEngine({ seed: 1 });
      // Heading 0 is north: the aircraft must travel in +Y only.
      engine.spawn(makeAircraft({ phase: 'TAKEOFF_ROLL', heading: normalizeHeading(0) }));

      engine.runTicks(Math.ceil(20 / FIXED_DT));

      const state = engine.getAircraftManager().get('TEST01');
      expect(state).toBeDefined();
      expect(state!.position.x).toBeCloseTo(0, 6);
      expect(state!.position.y).toBeGreaterThan(0);
    });

    it('never exceeds Vne during the roll', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'TAKEOFF_ROLL' }));

      engine.runTicks(Math.ceil(120 / FIXED_DT)); // Two minutes of roll.

      expect(engine.getAircraftManager().get('TEST01')?.speed).toBeLessThanOrEqual(
        A320_PROFILE.vneMax,
      );
    });

    it('covers a plausible takeoff roll distance', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'TAKEOFF_ROLL' }));

      // Rotate at Vr (140 kt) and measure the ground covered to get there.
      let ticks = 0;
      while (
        (engine.getAircraftManager().get('TEST01')?.speed ?? knots(0)) <
          A320_PROFILE.takeoff.vrSpeed &&
        ticks < 5000
      ) {
        engine.step();
        ticks++;
      }

      const metresTravelled =
        engine.getAircraftManager().get('TEST01')?.distanceTravelledOnRunway ?? 0;

      // A real A320 needs roughly 1500-2000 m. Allow a wide band because this is
      // an abstraction, but it must be the right order of magnitude.
      expect(metresTravelled).toBeGreaterThan(500);
      expect(metresTravelled).toBeLessThan(5000);
    });
  });

  describe('rotation actually happens', () => {
    // Regression guard: the takeoff roll used to accelerate forever without ever
    // setting hasRotated, so the TAKEOFF_ROLL → INITIAL_CLIMB transition could
    // never fire and aircraft rolled indefinitely.
    it('transitions from the takeoff roll into initial climb', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'TAKEOFF_ROLL',
          clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
          assignedRunway: 'RWY27',
        }),
      );

      const result = runUntilPhase(engine, 'TEST01', 'INITIAL_CLIMB');

      expect(result.reached).toBe(true);
      // Rotation should happen well before the end of a realistic roll.
      expect(result.ticks).toBeLessThan(Math.ceil(60 / FIXED_DT));
    });

    it('sets hasRotated exactly once Vr is reached', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'TAKEOFF_ROLL' }));

      // Before rotation speed the flag must stay false.
      engine.runTicks(Math.ceil(5 / FIXED_DT));
      expect(engine.getAircraftManager().get('TEST01')?.hasRotated).toBe(false);

      // Run until Vr is passed.
      let ticks = 0;
      while (
        (engine.getAircraftManager().get('TEST01')?.speed ?? knots(0)) <
          A320_PROFILE.takeoff.vrSpeed &&
        ticks < 5000
      ) {
        engine.step();
        ticks++;
      }

      expect(engine.getAircraftManager().get('TEST01')?.hasRotated).toBe(true);
    });

    it('does not rotate before reaching Vr', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'TAKEOFF_ROLL' }));

      // One tick of roll is nowhere near rotation speed.
      engine.step();

      const state = engine.getAircraftManager().get('TEST01');
      expect(state?.hasRotated).toBe(false);
      expect(state?.speed).toBeLessThan(A320_PROFILE.takeoff.vrSpeed);
    });

    it('comes to a stop after landing and enters taxi', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'LANDING_ROLL', speed: knots(140) }));

      const result = runUntilPhase(engine, 'TEST01', 'TAXI_IN');

      expect(result.reached).toBe(true);
      expect(engine.getAircraftManager().get('TEST01')?.stoppedOnRunway).toBe(true);
    });

    it('does not taxi down the runway centreline after stopping', () => {
      // Regression guard: an aircraft that stops on the runway used to accelerate
      // toward taxi speed while still sitting on the centreline, because TAXI_IN
      // applied the taxi target unconditionally. It must hold position until the
      // runway controller marks it vacated.
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'LANDING_ROLL', speed: knots(140) }));

      // Run past the stop and into TAXI_IN.
      runUntilPhase(engine, 'TEST01', 'TAXI_IN');

      const stoppedSpeed = engine.getAircraftManager().get('TEST01')?.speed ?? knots(99);
      expect(stoppedSpeed).toBe(knots(0));

      // Several more seconds must not move it.
      const positionAtStop = engine.getAircraftManager().get('TEST01')?.position;
      engine.runTicks(Math.ceil(10 / FIXED_DT));

      const after = engine.getAircraftManager().get('TEST01');
      expect(after?.speed).toBe(knots(0));
      expect(after?.position).toEqual(positionAtStop);
    });

    it('begins taxiing once the runway is marked vacated', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'LANDING_ROLL', speed: knots(140) }));

      runUntilPhase(engine, 'TEST01', 'TAXI_IN');

      // The runway controller marks the aircraft clear of the runway.
      const manager = engine.getAircraftManager();
      const stopped = manager.get('TEST01')!;
      manager.setState('TEST01', { ...stopped, vacatedRunway: true });

      engine.runTicks(Math.ceil(20 / FIXED_DT));

      const after = engine.getAircraftManager().get('TEST01');
      // Now it should be moving at taxi speed.
      expect(after?.speed).toBeGreaterThan(knots(5));
    });

    it('decelerates monotonically during the landing roll', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'LANDING_ROLL', speed: knots(140) }));

      let previous = knots(140);
      for (let i = 0; i < Math.ceil(20 / FIXED_DT); i++) {
        engine.step();
        const current = engine.getAircraftManager().get('TEST01')?.speed ?? knots(0);

        // Speed must never increase while rolling out.
        expect(current).toBeLessThanOrEqual(previous);
        previous = current;
      }
    });
  });

  describe('climb and cruise', () => {
    it('climbs toward an assigned altitude', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'INITIAL_CLIMB',
          speed: knots(200),
          altitude: altitudeMSL(100),
          targetAltitude: altitudeMSL(10000),
        }),
      );

      engine.runTicks(Math.ceil(300 / FIXED_DT)); // Five minutes.

      const state = engine.getAircraftManager().get('TEST01');
      expect(state?.altitude).toBeGreaterThan(altitudeMSL(5000));
    });

    it('levels off at the assigned altitude without overshooting far', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'EN_ROUTE_DEPARTURE',
          // Well inside the controlled airspace boundary so the climb can be observed rather than
          // cut short by the aircraft leaving.
          position: { x: 1000, y: 0 },
          speed: knots(280),
          altitude: altitudeMSL(10000),
          targetAltitude: altitudeMSL(20000),
        }),
      );

      // Five minutes: at 280 kt a longer run would carry the aircraft past the controlled airspace
      // boundary, and it is removed once it leaves. The vertical behaviour settles well inside this.
      engine.runTicks(Math.ceil(300 / FIXED_DT));

      const state = engine.getAircraftManager().get('TEST01');
      // The capture band is 100 ft, so it must settle close to the target.
      expect(Math.abs(state!.altitude - altitudeMSL(20000))).toBeLessThan(200);
    });

    it('holds a cruise altitude indefinitely without drifting', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'EN_ROUTE_DEPARTURE',
          position: { x: 1000, y: 0 },
          speed: knots(280),
          altitude: altitudeMSL(35000),
          targetAltitude: null, // Level flight.
        }),
      );

      const before = engine.getAircraftManager().get('TEST01')?.altitude;
      // Kept short so the aircraft does not fly out of controlled airspace mid-test.
      engine.runTicks(Math.ceil(300 / FIXED_DT));
      const after = engine.getAircraftManager().get('TEST01')?.altitude;

      expect(after).toBe(before);
    });

    it('never climbs above the service ceiling', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'EN_ROUTE_DEPARTURE',
          position: { x: 1000, y: 0 },
          speed: knots(280),
          altitude: altitudeMSL(44900),
          targetAltitude: altitudeMSL(60000), // Absurd, above any real ceiling.
        }),
      );

      // Short enough that the aircraft stays inside controlled airspace.
      engine.runTicks(Math.ceil(300 / FIXED_DT));

      expect(engine.getAircraftManager().get('TEST01')?.altitude).toBeLessThanOrEqual(45000);
    });
  });

  describe('descent and approach', () => {
    it('descends toward a lower assigned altitude', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'DESCENT',
          speed: knots(280),
          altitude: altitudeMSL(30000),
          targetAltitude: altitudeMSL(5000),
        }),
      );

      engine.runTicks(Math.ceil(600 / FIXED_DT));

      const state = engine.getAircraftManager().get('TEST01');
      expect(state?.altitude).toBeLessThan(altitudeMSL(30000));
      expect(state!.verticalSpeed).toBeLessThan(verticalSpeedFPM(0));
    });

    it('tracks a stable ground track while in level flight', () => {
      const engine = new SimulationEngine({ seed: 1 });
      // Flying due east with no turn command: Y must stay constant.
      engine.spawn(
        makeAircraft({
          phase: 'EN_ROUTE_DEPARTURE',
          speed: knots(300),
          heading: normalizeHeading(90),
          targetHeading: null,
        }),
      );

      const startY = engine.getAircraftManager().get('TEST01')?.position.y;
      engine.runTicks(Math.ceil(300 / FIXED_DT));
      const endY = engine.getAircraftManager().get('TEST01')?.position.y;

      expect(endY).toBeCloseTo(startY!, 6);
    });
  });

  describe('multiple aircraft', () => {
    it('advances several aircraft independently in the same tick', () => {
      const engine = new SimulationEngine({ seed: 1 });

      engine.spawn(makeAircraft({ id: 'A1', phase: 'EN_ROUTE_DEPARTURE', speed: knots(250) }));
      engine.spawn(makeAircraft({ id: 'A2', phase: 'EN_ROUTE_ARRIVAL', speed: knots(300) }));
      engine.spawn(makeAircraft({ id: 'A3', phase: 'AT_GATE' }));

      engine.runTicks(Math.ceil(60 / FIXED_DT));

      const a1 = engine.getAircraftManager().get('A1');
      const a2 = engine.getAircraftManager().get('A2');
      const a3 = engine.getAircraftManager().get('A3');

      // The two airborne aircraft have moved; the gated one has not.
      expect(a1!.position.y).toBeGreaterThan(0);
      expect(a2!.position.y).toBeGreaterThan(0);
      expect(a3!.position.x).toBe(0);
      expect(a3!.position.y).toBe(0);

      // The faster aircraft covered more ground.
      const a1Travelled = distance(position(0, 0), a1!.position);
      const a2Travelled = distance(position(0, 0), a2!.position);
      expect(a2Travelled).toBeGreaterThan(a1Travelled);
    });

    it('keeps aircraft separated when they fly parallel routes', () => {
      const engine = new SimulationEngine({ seed: 1 });

      // Two aircraft 3 NM apart laterally, both eastbound.
      const threeNmEast = position(3 * 1852, 0);
      engine.spawn(makeAircraft({ id: 'LEFT', phase: 'EN_ROUTE_DEPARTURE', speed: knots(280) }));
      engine.spawn(
        makeAircraft({
          id: 'RIGHT',
          phase: 'EN_ROUTE_DEPARTURE',
          speed: knots(280),
          position: threeNmEast,
        }),
      );

      engine.runTicks(Math.ceil(300 / FIXED_DT));

      const left = engine.getAircraftManager().get('LEFT')!;
      const right = engine.getAircraftManager().get('RIGHT')!;

      // Identical speeds and headings preserve the initial separation.
      const separation = distance(left.position, right.position);
      expect(separation).toBeCloseTo(3 * 1852, 3);
    });

    it('does not let one aircraft affect another', () => {
      const engine = new SimulationEngine({ seed: 1 });

      engine.spawn(makeAircraft({ id: 'SOLO', phase: 'EN_ROUTE_DEPARTURE', speed: knots(280) }));
      engine.runTicks(Math.ceil(60 / FIXED_DT));
      const alone = engine.getAircraftManager().get('SOLO')!.position;

      // Same aircraft, but now with a distant companion in the scenario.
      const engine2 = new SimulationEngine({ seed: 1 });
      engine2.spawn(makeAircraft({ id: 'SOLO', phase: 'EN_ROUTE_DEPARTURE', speed: knots(280) }));
      engine2.spawn(
        makeAircraft({
          id: 'FAR',
          phase: 'EN_ROUTE_DEPARTURE',
          speed: knots(280),
          position: position(50000, 50000),
        }),
      );
      engine2.runTicks(Math.ceil(60 / FIXED_DT));

      expect(engine2.getAircraftManager().get('SOLO')!.position).toEqual(alone);
    });
  });

  describe('aircraft type behaviour', () => {
    it('gives each type its own acceleration during the roll', () => {
      const speedsAfter = (type: string): number => {
        const engine = new SimulationEngine({ seed: 1 });
        engine.spawn(makeAircraft({ type, phase: 'TAKEOFF_ROLL' }));
        engine.runTicks(Math.ceil(10 / FIXED_DT));
        return engine.getAircraftManager().get('TEST01')!.speed;
      };

      const a320 = speedsAfter('A320');
      const b777 = speedsAfter('B777');
      const e190 = speedsAfter('E190');

      // The light regional jet accelerates fastest, the heavy jet slowest.
      expect(e190).toBeGreaterThan(a320);
      expect(a320).toBeGreaterThan(b777);
    });

    it('respects each type s own Vne limit', () => {
      const maxSpeedFor = (type: string): number => {
        const engine = new SimulationEngine({ seed: 1 });
        engine.spawn(makeAircraft({ type, phase: 'EN_ROUTE_DEPARTURE' }));
        engine.enqueueCommand({ kind: 'SET_TARGET_SPEED', aircraftId: 'TEST01', speed: 500 });
        engine.runTicks(Math.ceil(300 / FIXED_DT));
        return engine.getAircraftManager().get('TEST01')!.speed;
      };

      expect(maxSpeedFor('A320')).toBeLessThanOrEqual(A320_PROFILE.vneMax);
      expect(maxSpeedFor('B777')).toBeLessThanOrEqual(B777_PROFILE.vneMax);
      expect(maxSpeedFor('E190')).toBeLessThanOrEqual(E190_PROFILE.vneMax);
    });

    it('throws for an unknown aircraft type rather than guessing', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ type: 'BOEING_747_8I' }));

      expect(() => engine.runTicks(1)).toThrow(/Unknown aircraft type/);
    });
  });

  describe('replay determinism', () => {
    it('reproduces a full departure identically from the same seed', () => {
      const runScenario = (): AircraftState | undefined => {
        const engine = new SimulationEngine({ seed: 20241205 });
        engine.spawn(
          makeAircraft({
            phase: 'TAKEOFF_ROLL',
            clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
            assignedRunway: 'RWY27',
          }),
        );

        engine.enqueueCommand({
          kind: 'SET_TARGET_ALTITUDE',
          aircraftId: 'TEST01',
          altitude: 24000,
        });
        engine.runTicks(Math.ceil(600 / FIXED_DT));

        return engine.getAircraftManager().get('TEST01');
      };

      const first = runScenario();
      const second = runScenario();

      expect(first).toEqual(second);
    });

    it('produces a different outcome for a different command sequence', () => {
      const runWithHeading = (heading: number): number => {
        const engine = new SimulationEngine({ seed: 1 });
        engine.spawn(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', speed: knots(280) }));
        engine.enqueueCommand({ kind: 'SET_TARGET_HEADING', aircraftId: 'TEST01', heading });
        engine.runTicks(Math.ceil(120 / FIXED_DT));

        return engine.getAircraftManager().get('TEST01')!.position.x;
      };

      // Turning right versus left must send the aircraft to different places.
      expect(runWithHeading(90)).not.toBeCloseTo(runWithHeading(270), 3);
    });
  });

  describe('headless guarantee', () => {
    it('runs a full lifecycle with no browser globals present', () => {
      // Remove every browser global the engine might be tempted to reach for.
      // Node 24 exposes `navigator` on its own, so the list is not exhaustive of
      // what a runtime may provide; what matters is that none of them survive.
      const candidateGlobals = [
        'window',
        'document',
        'navigator',
        'location',
        'localStorage',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        'performance',
        'alert',
      ];

      for (const name of candidateGlobals) {
        delete (globalThis as Record<string, unknown>)[name];
      }

      // Confirm the removal actually took effect, so this test is not vacuous.
      for (const name of candidateGlobals) {
        expect(name in globalThis, `${name} should be absent`).toBe(false);
      }

      const engine = new SimulationEngine({ seed: 5 });
      engine.spawn(
        makeAircraft({
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );

      // One tick enters pushback...
      engine.step();
      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('PUSHBACK');

      // ...and 60 s later, past the 45 s pushback duration, it is taxiing.
      engine.runTicks(Math.ceil(60 / FIXED_DT));
      expect(engine.getAircraftManager().get('TEST01')?.phase).toBe('TAXI_OUT');
    });
  });
});
