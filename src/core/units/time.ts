/**
 * Time units.
 *
 * The simulation advances in seconds of *simulation* time, never wall-clock
 * time. Keeping the brand distinct from plain `number` stops a frame delta in
 * milliseconds from being fed to a physics step that expects seconds.
 */

declare const timeBrand: unique symbol;

type Brand<B extends string> = { readonly [timeBrand]: B };

/** A duration or timestamp in simulation seconds. */
export type Seconds = number & Brand<'Seconds'>;

/** Create a value in simulation seconds. */
export function seconds(value: number): Seconds {
  return value as Seconds;
}

/** Milliseconds to simulation seconds. */
export function msToSeconds(ms: number): Seconds {
  return seconds(ms / 1000);
}

/** Simulation seconds to milliseconds. */
export function secondsToMs(s: Seconds): number {
  return s * 1000;
}

/** Minutes to simulation seconds. */
export function minutesToSeconds(min: number): Seconds {
  return seconds(min * 60);
}

/** Simulation seconds to minutes. */
export function secondsToMinutes(s: Seconds): number {
  return s / 60;
}

/** Hours to simulation seconds. */
export function hoursToSeconds(h: number): Seconds {
  return seconds(h * 3600);
}

/**
 * Format simulation seconds as a clock time `HH:MM:SS` offset from midnight.
 * Pure formatting: no dependency on the host clock.
 */
export function formatClockTime(s: Seconds): string {
  const total = Math.max(0, Math.floor(s));
  const h = Math.floor(total / 3600) % 24;
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${pad2(h)}:${pad2(m)}:${pad2(sec)}`;
}

function pad2(n: number): string {
  return n.toString().padStart(2, '0');
}
