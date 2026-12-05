/**
 * Interpolation helpers.
 *
 * The simulation ticks at a fixed 60 Hz but rendering happens on every display
 * frame. Between two ticks the renderer blends the previous and current state
 * using an alpha in [0, 1) so motion looks smooth on 30 Hz, 60 Hz and 144 Hz
 * screens alike — while the simulation itself stays deterministic.
 */

import type { WorldPosition } from './vector2d';
import { clamp } from './epsilon';

/** Linear interpolation between `a` and `b` at `t`. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Interpolate a world position. Angles are handled by `lerpAngle` instead. */
export function lerpPosition(a: WorldPosition, b: WorldPosition, t: number): WorldPosition {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/**
 * Interpolate between two headings along the shortest arc.
 * Naive `lerp` on 350° → 10° would sweep backwards through 180°.
 */
export function lerpAngle(a: number, b: number, t: number): number {
  let diff = (b - a) % 360;
  if (diff > 180) diff -= 360;
  if (diff <= -180) diff += 360;
  return (a + diff * t + 360) % 360;
}

/** Smoothstep: ease-in/ease-out curve, clamped to [0, 1]. */
export function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Compute the render interpolation alpha from a leftover accumulator.
 * The result is always in [0, 1) because the tick loop drains whole steps.
 */
export function computeRenderAlpha(accumulator: number, fixedDt: number): number {
  if (fixedDt <= 0) throw new RangeError('computeRenderAlpha: fixedDt must be positive');
  return clamp(accumulator / fixedDt, 0, 1);
}
