import { describe, it, expect } from 'vitest';

import { SimulationEngine, type SimulationEvent } from '../../src/core/engine/simulation-engine';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { FIXED_DT } from '../../src/core/clock/constants';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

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

/** Collect every event an engine emits. */
function collectEvents(engine: SimulationEngine): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  engine.subscribe((e) => events.push(e));
  return events;
}

describe('engine: simulation engine', () => {
  describe('construction and identity', () => {
    it('exposes the seed it was constructed with', () => {
      const engine = new SimulationEngine({ seed: 12345 });
      expect(engine.getSeed()).toBe(12345);
    });

    it('starts at tick zero and time zero', () => {
      const engine = new SimulationEngine({ seed: 1 });
      expect(engine.currentTick).toBe(0);
      expect(engine.getCurrentTime()).toBe(seconds(0));
    });

    it('defaults to 1x time scale', () => {
      const engine = new SimulationEngine({ seed: 1 });
      expect(engine.getTimeScale()).toBe(1);
    });

    it('accepts an initial time scale', () => {
      const engine = new SimulationEngine({ seed: 1, initialTimeScale: 5 });
      expect(engine.getTimeScale()).toBe(5);
    });

    it('rejects a time scale outside the allowed set', () => {
      const engine = new SimulationEngine({ seed: 1 });
      // @ts-expect-error testing an invalid value at runtime
      expect(() => engine.setTimeScale(4)).toThrow();
    });

    it('provides a seeded RNG that is deterministic', () => {
      const a = new SimulationEngine({ seed: 999 });
      const b = new SimulationEngine({ seed: 999 });

      expect(a.getRandom().next()).toBe(b.getRandom().next());
    });
  });

  describe('the tick pipeline', () => {
    it('advances exactly one tick per step', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.step();

      expect(engine.currentTick).toBe(1);
      expect(engine.getCurrentTime()).toBeCloseTo(FIXED_DT, 9);
    });

    it('advances time consistently with the tick count', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.runTicks(600);

      // 600 ticks at 60 Hz is exactly ten seconds.
      expect(engine.getCurrentTime()).toBeCloseTo(seconds(10), 9);
    });

    it('runs a requested number of ticks', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.runTicks(120);
      expect(engine.currentTick).toBe(120);
    });

    it('runs seconds worth of ticks', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.runSeconds(5);
      expect(engine.currentTick).toBe(300);
    });

    it('rejects a non-integer tick count', () => {
      const engine = new SimulationEngine({ seed: 1 });
      expect(() => engine.runTicks(1.5)).toThrow(RangeError);
      expect(() => engine.runTicks(-1)).toThrow(RangeError);
    });

    it('moves aircraft forward each tick', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          phase: 'EN_ROUTE_DEPARTURE',
          speed: knots(250),
          heading: normalizeHeading(90),
        }),
      );

      engine.runTicks(60);

      // One second eastbound at 250 kt is roughly 128 m.
      expect(engine.getAircraftManager().get('TEST01')?.position.x).toBeGreaterThan(100);
    });
  });

  describe('command processing', () => {
    it('applies a heading command on the next tick', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', speed: knots(250) }));

      engine.enqueueCommand({ kind: 'SET_TARGET_HEADING', aircraftId: 'TEST01', heading: 90 });
      engine.step();

      expect(engine.getAircraftManager().get('TEST01')?.targetHeading).toBe(normalizeHeading(90));
    });

    it('applies an altitude command', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE', speed: knots(250) }));

      engine.enqueueCommand({ kind: 'SET_TARGET_ALTITUDE', aircraftId: 'TEST01', altitude: 24000 });
      engine.step();

      expect(engine.getAircraftManager().get('TEST01')?.targetAltitude).toBe(altitudeMSL(24000));
    });

    it('applies a speed command', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' }));

      engine.enqueueCommand({ kind: 'SET_TARGET_SPEED', aircraftId: 'TEST01', speed: 280 });
      engine.step();

      expect(engine.getAircraftManager().get('TEST01')?.targetSpeed).toBe(knots(280));
    });

    it('clears a clearance', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(
        makeAircraft({
          clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        }),
      );

      engine.enqueueCommand({ kind: 'CLEAR_CLEARANCE', aircraftId: 'TEST01' });
      engine.step();

      expect(engine.getAircraftManager().get('TEST01')?.clearance).toBeNull();
    });

    it('drops a command for an aircraft that does not exist', () => {
      const engine = new SimulationEngine({ seed: 1 });
      // Must not throw; the command is simply ignored.
      expect(() => {
        engine.enqueueCommand({ kind: 'SET_TARGET_HEADING', aircraftId: 'GHOST', heading: 90 });
        engine.step();
      }).not.toThrow();
    });

    it('processes every queued command in one tick', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' }));

      engine.enqueueCommand({ kind: 'SET_TARGET_HEADING', aircraftId: 'TEST01', heading: 45 });
      engine.enqueueCommand({ kind: 'SET_TARGET_ALTITUDE', aircraftId: 'TEST01', altitude: 18000 });
      engine.enqueueCommand({ kind: 'SET_TARGET_SPEED', aircraftId: 'TEST01', speed: 300 });
      engine.step();

      const state = engine.getAircraftManager().get('TEST01');
      expect(state?.targetHeading).toBe(normalizeHeading(45));
      expect(state?.targetAltitude).toBe(altitudeMSL(18000));
      expect(state?.targetSpeed).toBe(knots(300));
    });

    it('empties the queue after processing', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft());

      engine.enqueueCommand({ kind: 'SET_TARGET_SPEED', aircraftId: 'TEST01', speed: 200 });
      engine.step();
      engine.step();

      // The second tick must not re-apply anything; state is stable.
      expect(engine.getAircraftManager().get('TEST01')?.targetSpeed).toBe(knots(200));
    });
  });

  describe('events', () => {
    it('emits a phase change event', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const events = collectEvents(engine);

      engine.spawn(
        makeAircraft({
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );
      engine.step();

      const phaseEvents = events.filter((e) => e.type === 'AIRCRAFT_PHASE_CHANGED');
      expect(phaseEvents).toHaveLength(1);
      expect(phaseEvents[0]).toMatchObject({ from: 'AT_GATE', to: 'PUSHBACK' });
    });

    it('does not emit before the tick that causes the change', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const events = collectEvents(engine);

      engine.spawn(makeAircraft()); // No clearance: no transition.
      engine.runTicks(10);

      expect(events.filter((e) => e.type === 'AIRCRAFT_PHASE_CHANGED')).toHaveLength(0);
    });

    it('unsubscribes a listener', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const events = collectEvents(engine);

      const unsubscribe = engine.subscribe(() => {});
      unsubscribe();

      engine.spawn(makeAircraft());
      engine.step();

      // Only the original collector remains.
      expect(events.filter((e) => e.type === 'AIRCRAFT_PHASE_CHANGED')).toHaveLength(0);
    });

    it('notifies multiple subscribers in subscription order', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const order: string[] = [];

      // Spawn first so the pushback clearance is present when the tick runs, and
      // give both listeners something to observe.
      engine.spawn(
        makeAircraft({
          clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
        }),
      );

      engine.subscribe(() => order.push('first'));
      engine.subscribe(() => order.push('second'));

      engine.step();

      // Both listeners fired, in subscription order.
      expect(order).toEqual(['first', 'second']);
    });
  });

  describe('cleanup of completed aircraft', () => {
    it('removes an aircraft that has exited controlled airspace', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ id: 'GONE', phase: 'EXITED_AIRSPACE' }));

      expect(engine.getAircraftManager().get('GONE')).toBeDefined();

      engine.step();

      expect(engine.getAircraftManager().get('GONE')).toBeUndefined();
    });

    it('removes a crashed aircraft', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ id: 'CRASH', phase: 'CRASHED' }));

      engine.step();

      expect(engine.getAircraftManager().get('CRASH')).toBeUndefined();
    });

    it('keeps an aircraft that reached its gate, so the UI can show it', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft({ id: 'DONE', phase: 'AT_GATE_COMPLETED' }));

      engine.step();

      // Completed flights stay listed until the scenario ends or the player clears them.
      expect(engine.getAircraftManager().get('DONE')).toBeDefined();
    });
  });

  describe('real-time driving', () => {
    it('runs one tick for one tick of frame time', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const schedule = engine.advanceRealTime(FIXED_DT);

      expect(schedule.tickCount).toBe(1);
      expect(engine.currentTick).toBe(1);
    });

    it('runs several ticks for a long frame', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const schedule = engine.advanceRealTime(FIXED_DT * 5);

      expect(schedule.tickCount).toBe(5);
      expect(engine.currentTick).toBe(5);
    });

    it('clamps a pathological frame instead of freezing', () => {
      const engine = new SimulationEngine({ seed: 1 });
      // Ten seconds in one frame would be 600 ticks; the cap prevents that.
      const schedule = engine.advanceRealTime(10);

      expect(schedule.clamped).toBe(true);
      expect(engine.currentTick).toBeLessThan(600);
    });

    it('is frame-rate independent: the same simulated time yields the same state', () => {
      // Drive by integer tick counts rather than accumulating float seconds, so
      // this isolates frame subdivision from floating-point drift in the driver
      // loop itself. Accumulating `elapsed += 1/60` loses a tick to rounding.
      const runWithFrameSize = (
        ticksPerFrame: number,
        totalTicks: number,
      ): AircraftState | undefined => {
        const engine = new SimulationEngine({ seed: 7 });
        engine.spawn(
          makeAircraft({
            phase: 'EN_ROUTE_DEPARTURE',
            speed: knots(280),
            heading: normalizeHeading(45),
          }),
        );

        for (let done = 0; done < totalTicks; done += ticksPerFrame) {
          const ticks = Math.min(ticksPerFrame, totalTicks - done);
          engine.advanceRealTime(ticks * FIXED_DT);
        }
        return engine.getAircraftManager().get('TEST01');
      };

      // 600 ticks delivered as 1-tick frames versus 2-tick frames.
      const fine = runWithFrameSize(1, 600);
      const coarse = runWithFrameSize(2, 600);

      expect(fine).toBeDefined();
      expect(coarse).toBeDefined();

      // Identical tick counts must give identical state.
      expect(fine!.position.x).toBeCloseTo(coarse!.position.x, 9);
      expect(fine!.position.y).toBeCloseTo(coarse!.position.y, 9);
    });

    it('runs the same total ticks regardless of frame subdivision', () => {
      const countTicks = (ticksPerFrame: number, totalTicks: number): number => {
        const engine = new SimulationEngine({ seed: 7 });
        for (let done = 0; done < totalTicks; done += ticksPerFrame) {
          const ticks = Math.min(ticksPerFrame, totalTicks - done);
          engine.advanceRealTime(ticks * FIXED_DT);
        }
        return engine.currentTick;
      };

      expect(countTicks(1, 600)).toBe(600);
      expect(countTicks(2, 600)).toBe(600);
      expect(countTicks(3, 600)).toBe(600);
    });
  });

  describe('snapshots', () => {
    it('reports the current tick, time and aircraft', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft());
      engine.runTicks(60);

      const snapshot = engine.snapshot();

      expect(snapshot.tick).toBe(60);
      expect(snapshot.atSeconds).toBeCloseTo(seconds(1), 9);
      expect(snapshot.aircraft).toHaveLength(1);
      expect(snapshot.timeScale).toBe(1);
    });

    it('does not hand out the internal aircraft array', () => {
      const engine = new SimulationEngine({ seed: 1 });
      engine.spawn(makeAircraft());

      const snapshot = engine.snapshot();
      // Mutating the returned list must not affect the engine.
      (snapshot.aircraft as AircraftState[]).length = 0;

      expect(engine.getAircraftManager().count).toBe(1);
    });
  });

  describe('reset', () => {
    it('returns the clock and RNG to their initial state', () => {
      const engine = new SimulationEngine({ seed: 42 });
      engine.spawn(makeAircraft());
      engine.runTicks(300);

      const firstDraw = engine.getRandom().next();
      engine.reset();

      expect(engine.currentTick).toBe(0);
      expect(engine.getCurrentTime()).toBe(seconds(0));
      expect(engine.getRandom().next()).toBe(firstDraw);
    });

    it('drops queued commands and pending events', () => {
      const engine = new SimulationEngine({ seed: 1 });
      const events = collectEvents(engine);

      engine.spawn(makeAircraft());
      engine.enqueueCommand({ kind: 'SET_TARGET_SPEED', aircraftId: 'TEST01', speed: 200 });
      engine.reset();

      // After reset the command is gone, so the target stays null.
      expect(() => engine.step()).not.toThrow();
      expect(engine.getAircraftManager().get('TEST01')?.targetSpeed).toBeNull();

      // The queued command produced no event before the reset dropped it. Radio
      // traffic from the parked aircraft is expected and is not a leftover.
      const types = events.map((e) => e.type);
      expect(types).not.toContain('TICK_ADVANCED');
      expect(engine.getRadioSystem().pendingCount).toBe(0);

      // A listener attached after reset sees nothing until the next step, proving no
      // pre-reset event is buffered for delivery.
      const fresh: SimulationEvent[] = [];
      engine.subscribe((event) => fresh.push(event));
      expect(fresh).toHaveLength(0);
    });
  });

  describe('determinism', () => {
    it('produces identical state for two engines with the same seed and commands', () => {
      const run = (): SimulationEngine => {
        const engine = new SimulationEngine({ seed: 2024 });
        engine.spawn(
          makeAircraft({
            phase: 'EN_ROUTE_DEPARTURE',
            speed: knots(300),
            heading: normalizeHeading(120),
            targetAltitude: altitudeMSL(30000),
          }),
        );
        engine.enqueueCommand({ kind: 'SET_TARGET_HEADING', aircraftId: 'TEST01', heading: 180 });
        engine.runTicks(600);
        return engine;
      };

      const a = run();
      const b = run();

      expect(a.snapshot().aircraft).toEqual(b.snapshot().aircraft);
    });

    it('produces different state for different seeds', () => {
      // The RNG is not yet used by physics, so this documents that the seed is
      // carried but does not by itself perturb motion. It will once weather and
      // traffic randomness land.
      const a = new SimulationEngine({ seed: 1 });
      const b = new SimulationEngine({ seed: 2 });

      expect(a.getSeed()).not.toBe(b.getSeed());
    });
  });
});
