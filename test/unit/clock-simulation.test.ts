import { describe, it, expect } from 'vitest';
import { SimulationClock } from '../../src/core/clock/simulation-clock';
import { FixedTimestepLoop } from '../../src/core/clock/fixed-timestep-loop';
import {
  FIXED_DT,
  MAX_FRAME_TIME,
  SIMULATION_HZ,
  TICKS_PER_SECOND,
} from '../../src/core/clock/constants';
import { seconds } from '../../src/core/units/time';

describe('timing constants', () => {
  it('defines a 60 Hz simulation', () => {
    expect(SIMULATION_HZ).toBe(60);
    expect(FIXED_DT).toBeCloseTo(1 / 60, 12);
    expect(TICKS_PER_SECOND).toBe(60);
  });

  it('caps a single frame at 250 ms', () => {
    expect(MAX_FRAME_TIME).toBe(0.25);
  });
});

describe('SimulationClock', () => {
  it('starts at zero', () => {
    const clock = new SimulationClock();
    expect(clock.getTick()).toBe(0);
    expect(clock.getTime()).toBe(0);
    expect(clock.getWholeSeconds()).toBe(0);
  });

  it('advances one tick at a time', () => {
    const clock = new SimulationClock();
    clock.advanceOneTick();
    expect(clock.getTick()).toBe(1);
    expect(clock.getTime()).toBeCloseTo(FIXED_DT, 12);
  });

  it('derives elapsed time from the tick count rather than accumulating', () => {
    const clock = new SimulationClock();
    for (let i = 0; i < 3600; i++) clock.advanceOneTick();

    // Exactly one simulated minute after 3600 ticks.
    expect(clock.getTick()).toBe(3600);
    expect(clock.getTime()).toBeCloseTo(60, 9);
    expect(clock.getWholeSeconds()).toBe(60);
  });

  it('advances by a whole number of ticks', () => {
    const clock = new SimulationClock();
    clock.advance(seconds(5));
    expect(clock.getTick()).toBe(300);
    expect(clock.getTime()).toBeCloseTo(5, 9);
  });

  it('rejects a duration smaller than one tick', () => {
    const clock = new SimulationClock();
    // Below half a tick, rounding yields zero ticks — nothing happens.
    expect(() => clock.advance(seconds(FIXED_DT / 4))).toThrow(/smaller than one tick/);
    expect(() => clock.advance(seconds(0))).toThrow(/smaller than one tick/);
  });

  it('rejects a duration that is not a whole number of ticks', () => {
    const clock = new SimulationClock();
    // 1.5 ticks' worth: rounds to 2, so the sub-tick guard passes but the
    // integrality check must still reject it.
    expect(() => clock.advance(seconds(FIXED_DT * 1.5))).toThrow(/not a whole number of ticks/);

    // 0.5 of a tick also rounds up to 1, so it is rejected by the same guard —
    // the important property is that it never silently advances one tick.
    expect(() => clock.advance(seconds(FIXED_DT / 2))).toThrow(/not a whole number of ticks/);
    expect(clock.getTick()).toBe(0);

    // A duration below half a tick rounds down to zero and trips the other guard.
    const tiny = new SimulationClock();
    expect(() => tiny.advance(seconds(FIXED_DT / 4))).toThrow(/smaller than one tick/);
  });

  it('accepts exact multiples of a tick', () => {
    const clock = new SimulationClock();
    clock.advance(seconds(FIXED_DT * 7));
    expect(clock.getTick()).toBe(7);
  });

  it('resets to t = 0', () => {
    const clock = new SimulationClock();
    clock.advance(seconds(120));
    clock.reset();

    expect(clock.getTick()).toBe(0);
    expect(clock.getTime()).toBe(0);
  });

  it('produces a millisecond timestamp for event logs', () => {
    const clock = new SimulationClock();
    clock.advance(seconds(1.5));
    expect(clock.getTimestampMs()).toBe(1500);
  });

  it('formats elapsed time as MM:SS', () => {
    const clock = new SimulationClock();
    clock.advance(seconds(754));
    expect(clock.formatElapsed()).toBe('12:34');
  });

  it('converts seconds to a tick count', () => {
    expect(SimulationClock.ticksForSeconds(seconds(10))).toBe(600);
  });

  it('is deterministic: two clocks advance identically', () => {
    const a = new SimulationClock();
    const b = new SimulationClock();

    for (let i = 0; i < 1000; i++) {
      a.advanceOneTick();
      b.advanceOneTick();
    }

    expect(a.getTick()).toBe(b.getTick());
    expect(a.getTime()).toBe(b.getTime());
  });
});

describe('FixedTimestepLoop', () => {
  it('runs no ticks when the frame is shorter than one tick', () => {
    const loop = new FixedTimestepLoop();
    const schedule = loop.consumeFrame(FIXED_DT / 2);

    expect(schedule.tickCount).toBe(0);
    expect(schedule.alpha).toBeCloseTo(0.5, 9);
  });

  it('runs exactly one tick per frame at 60 FPS', () => {
    const loop = new FixedTimestepLoop();
    const schedule = loop.consumeFrame(FIXED_DT);

    expect(schedule.tickCount).toBe(1);
    expect(schedule.alpha).toBeCloseTo(0, 9);
  });

  it('catches up after a slow frame', () => {
    const loop = new FixedTimestepLoop();
    // A 100 ms frame is six ticks' worth of time.
    const schedule = loop.consumeFrame(0.1);

    expect(schedule.tickCount).toBe(6);
    expect(schedule.consumedSeconds).toBeCloseTo(0.1, 12);
    expect(schedule.clamped).toBe(false);
  });

  it('clamps oversized frames and records the dropped time', () => {
    const loop = new FixedTimestepLoop();
    const schedule = loop.consumeFrame(5); // A five-second stall.

    expect(schedule.clamped).toBe(true);
    expect(schedule.consumedSeconds).toBe(MAX_FRAME_TIME);
    // 0.25 s of simulation time is accepted; the rest is discarded.
    expect(schedule.tickCount).toBe(Math.floor(MAX_FRAME_TIME / FIXED_DT));
    expect(loop.getDroppedSeconds()).toBeCloseTo(4.75, 9);
  });

  it('never accumulates unbounded backlog across many stalled frames', () => {
    const loop = new FixedTimestepLoop();
    let totalTicks = 0;

    for (let i = 0; i < 100; i++) {
      totalTicks += loop.consumeFrame(10).tickCount;
    }

    // Without the cap this would be ~36,000 ticks; with it, ~900.
    expect(totalTicks).toBeLessThanOrEqual(Math.ceil((MAX_FRAME_TIME / FIXED_DT) * 100));
    expect(loop.getAccumulator()).toBeLessThan(FIXED_DT);
  });

  it('keeps the accumulator below one tick', () => {
    const loop = new FixedTimestepLoop();
    for (const frame of [0.001, 0.037, 0.1, 0.25, 0.016]) {
      loop.consumeFrame(frame);
      expect(loop.getAccumulator()).toBeLessThan(FIXED_DT);
      expect(loop.getAccumulator()).toBeGreaterThanOrEqual(0);
    }
  });

  it('reports an alpha always in [0, 1)', () => {
    const loop = new FixedTimestepLoop();
    for (const frame of [0.005, 0.0167, 0.0333, 0.1]) {
      const { alpha } = loop.consumeFrame(frame);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThan(1);
    }
  });

  describe('time scaling', () => {
    it('accepts only the documented multipliers', () => {
      const loop = new FixedTimestepLoop();
      // Spec §6: 1/2/3/5/10.
      for (const scale of [1, 2, 3, 5, 10]) {
        expect(() => loop.setTimeScale(scale)).not.toThrow();
        expect(loop.getTimeScale()).toBe(scale);
      }

      expect(() => loop.setTimeScale(4)).toThrow(RangeError);
      expect(() => loop.setTimeScale(0)).toThrow(RangeError);
      expect(() => loop.setTimeScale(-1)).toThrow(RangeError);
    });

    it('runs proportionally more ticks at 2x', () => {
      const normal = new FixedTimestepLoop();
      const fast = new FixedTimestepLoop();
      fast.setTimeScale(2);

      expect(fast.consumeFrame(1).tickCount).toBe(normal.consumeFrame(1).tickCount * 2);
    });

    it('still emits fixed-size ticks regardless of scale', () => {
      const loop = new FixedTimestepLoop();
      loop.setTimeScale(10);

      // The tick size never changes, only how many run per frame.
      const schedule = loop.consumeFrame(FIXED_DT);
      expect(schedule.tickCount).toBe(10);
    });
  });

  it('rejects negative or non-finite frame times', () => {
    const loop = new FixedTimestepLoop();
    expect(() => loop.consumeFrame(-1)).toThrow(RangeError);
    expect(() => loop.consumeFrame(Number.NaN)).toThrow(RangeError);
    expect(() => loop.consumeFrame(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it('resets accumulated state', () => {
    const loop = new FixedTimestepLoop();
    loop.consumeFrame(1);
    loop.reset();

    expect(loop.getAccumulator()).toBe(0);
    expect(loop.getTotalTicksRun()).toBe(0);
    expect(loop.getDroppedSeconds()).toBe(0);
  });

  it('counts total ticks run', () => {
    const loop = new FixedTimestepLoop();
    loop.consumeFrame(FIXED_DT);
    loop.consumeFrame(FIXED_DT);
    loop.consumeFrame(FIXED_DT * 3);

    expect(loop.getTotalTicksRun()).toBe(5);
  });

  describe('frame-rate independence', () => {
    it('produces the same tick count at 30, 60 and 144 FPS for one second', () => {
      const durations = [1 / 30, 1 / 60, 1 / 144];
      const results = durations.map((frameTime) => {
        const loop = new FixedTimestepLoop();
        let ticks = 0;
        // Simulate exactly one second of wall time.
        let elapsed = 0;
        while (elapsed < 1 - 1e-9) {
          ticks += loop.consumeFrame(frameTime).tickCount;
          elapsed += frameTime;
        }
        return ticks;
      });

      // All three frame rates must land within one tick of each other.
      expect(Math.max(...results) - Math.min(...results)).toBeLessThanOrEqual(1);
    });
  });
});
