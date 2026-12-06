/**
 * Simulation timing constants.
 *
 * These values are part of the simulation's contract: changing them changes
 * every result, so replays and saved command logs are only valid for the
 * constants they were produced with.
 */

/** Ticks per second of simulation time. */
export const SIMULATION_HZ = 60;

/** Duration of one simulation tick, in seconds (≈ 16.67 ms). */
export const FIXED_DT = 1 / SIMULATION_HZ;

/**
 * Upper bound on a single frame's contribution, in seconds.
 * Without this cap a stalled tab would accumulate minutes of backlog and then
 * try to simulate it all in one frame — the "spiral of death".
 */
export const MAX_FRAME_TIME = 0.25;

/** Allowed time-scale multipliers. Anything else would break replay expectations. */
// Spec §6 asks for 1/2/3/5/10. The old set skipped 3, which left no comfortable
// "wait it out" speed between real time and the fast-forward used during lulls.
export const ALLOWED_TIME_SCALES = [1, 2, 3, 5, 10] as const;

/** A member of `ALLOWED_TIME_SCALES`. */
export type TimeScale = (typeof ALLOWED_TIME_SCALES)[number];

/** Ticks required to advance one simulated second. */
export const TICKS_PER_SECOND = Math.round(1 / FIXED_DT);
