/**
 * Simulation clock.
 *
 * The only source of "now" inside the simulation. It counts ticks and derives
 * elapsed time from them, so it never consults `Date.now()` or
 * `performance.now()` — that is what makes two runs with the same seed and the
 * same commands produce byte-identical state.
 */

import type { Seconds } from '../units/time';
import { seconds } from '../units/time';
import { FIXED_DT, TICKS_PER_SECOND } from './constants';

export class SimulationClock {
  private tickCount = 0;

  /** Total ticks advanced so far. */
  getTick(): number {
    return this.tickCount;
  }

  /** Elapsed simulation time in seconds, derived from the tick count. */
  getTime(): Seconds {
    // Multiplying rather than accumulating avoids drifting float error: the
    // value is always exactly tick * FIXED_DT.
    return seconds(this.tickCount * FIXED_DT);
  }

  /** Elapsed whole seconds, floored. Handy for timetable comparisons. */
  getWholeSeconds(): number {
    return Math.floor(this.getTime());
  }

  /** Advance by exactly one fixed tick. */
  advanceOneTick(): void {
    this.tickCount++;
  }

  /**
   * Advance by a duration that must be a whole number of ticks.
   * Throws otherwise: partial advances would desynchronize the clock from the
   * physics steps that consume `FIXED_DT`.
   */
  advance(dt: Seconds): void {
    const rawTicks = dt / FIXED_DT;
    const ticks = Math.round(rawTicks);

    // Compare against the unrounded ratio, so 0.6 of a tick is rejected rather
    // than silently rounded up to one.
    if (ticks < 1) {
      throw new RangeError(`advance: dt (${dt}s) is smaller than one tick (${FIXED_DT}s)`);
    }
    if (!Number.isInteger(rawTicks)) {
      throw new RangeError(
        `advance: dt (${dt}s) is not a whole number of ticks (${rawTicks} ticks)`,
      );
    }

    this.tickCount += ticks;
  }

  /** Wall-clock-style timestamp of the current tick, for event logs. */
  getTimestampMs(): number {
    return Math.round(this.getTime() * 1000);
  }

  /** Reset to t = 0. Used when restarting a scenario with the same seed. */
  reset(): void {
    this.tickCount = 0;
  }

  /** Human-readable elapsed time, e.g. "12:34". */
  formatElapsed(): string {
    const total = this.getWholeSeconds();
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  /** Ticks corresponding to a number of simulated seconds. */
  static ticksForSeconds(s: Seconds): number {
    return Math.round(s * TICKS_PER_SECOND);
  }
}
