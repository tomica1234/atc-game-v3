/**
 * Fixed-timestep accumulator loop.
 *
 * This class contains **no** browser APIs. It is fed frame deltas by whoever
 * owns the render loop (`requestAnimationFrame` in the app layer, a manual
 * driver in tests) and reports how many simulation ticks to run plus the
 * interpolation alpha for rendering. That separation is what lets the exact
 * same code path be exercised headlessly in Node during determinism tests.
 */

import { FIXED_DT, MAX_FRAME_TIME, ALLOWED_TIME_SCALES, type TimeScale } from './constants';

/** Result of feeding one frame's worth of real time into the loop. */
export interface FrameSchedule {
  /** How many fixed simulation ticks to run this frame. */
  readonly tickCount: number;
  /** Leftover fraction of a tick, in [0, 1), for render interpolation. */
  readonly alpha: number;
  /** Seconds of real time actually consumed (after the MAX_FRAME_TIME cap). */
  readonly consumedSeconds: number;
  /** True when the incoming frame exceeded the cap and time was discarded. */
  readonly clamped: boolean;
}

export class FixedTimestepLoop {
  private accumulator = 0;
  private timeScale: TimeScale = 1;
  private totalTicksRun = 0;
  private droppedSeconds = 0;

  /** Leftover sub-tick time, exposed for tests and debugging. */
  getAccumulator(): number {
    return this.accumulator;
  }

  /** Current speed multiplier. */
  getTimeScale(): TimeScale {
    return this.timeScale;
  }

  /** Total simulation ticks executed since construction or last reset. */
  getTotalTicksRun(): number {
    return this.totalTicksRun;
  }

  /** Simulation seconds discarded because frames overran MAX_FRAME_TIME. */
  getDroppedSeconds(): number {
    return this.droppedSeconds;
  }

  /**
   * Set the speed multiplier. Only the documented values are accepted so that a
   * replay driven at 5x is reproducible.
   */
  setTimeScale(scale: number): void {
    if (!(ALLOWED_TIME_SCALES as readonly number[]).includes(scale)) {
      throw new RangeError(
        `Invalid time scale: ${scale}. Must be one of ${ALLOWED_TIME_SCALES.join(', ')}.`,
      );
    }
    this.timeScale = scale as TimeScale;
  }

  /**
   * Consume one frame of real time and decide how many ticks to run.
   *
   * @param frameSeconds Elapsed real time since the previous frame, in seconds.
   */
  consumeFrame(frameSeconds: number): FrameSchedule {
    if (!Number.isFinite(frameSeconds) || frameSeconds < 0) {
      throw new RangeError(
        `consumeFrame: frameSeconds must be a non-negative finite number, got ${frameSeconds}`,
      );
    }

    const clamped = frameSeconds > MAX_FRAME_TIME;
    const effective = Math.min(frameSeconds, MAX_FRAME_TIME);

    if (clamped) {
      this.droppedSeconds += frameSeconds - MAX_FRAME_TIME;
    }

    // Time scaling changes how much real time maps to simulation time; the tick
    // size never changes, which is why determinism survives 2x and 10x.
    this.accumulator += effective * this.timeScale;

    let tickCount = 0;
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      tickCount++;
    }

    this.totalTicksRun += tickCount;

    return {
      tickCount,
      alpha: this.accumulator / FIXED_DT,
      consumedSeconds: effective,
      clamped,
    };
  }

  /** Discard accumulated time (e.g. after a pause or a load). */
  reset(): void {
    this.accumulator = 0;
    this.totalTicksRun = 0;
    this.droppedSeconds = 0;
  }
}
