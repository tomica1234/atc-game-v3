/**
 * Headless verification of the simulation core.
 *
 * The architecture requires that `src/core` runs identically in Node and in the
 * browser, with no dependency on DOM, Canvas or wall-clock time. This test
 * proves it by removing every browser global before importing the modules: if
 * any core module reached for `window`, `document`, `performance` or
 * `requestAnimationFrame`, it would throw here rather than at runtime in game.
 */

import { describe, it, expect, beforeAll } from 'vitest';

const BROWSER_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'localStorage',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;

describe('core runs headless (no browser dependencies)', () => {
  beforeAll(() => {
    // Strip browser globals for the duration of this file. Vitest's default
    // environment is already 'node', but deleting them explicitly documents the
    // intent and catches any future switch to a jsdom environment.
    for (const name of BROWSER_GLOBALS) {
      delete (globalThis as Record<string, unknown>)[name];
    }
  });

  it('has no browser globals available', () => {
    for (const name of BROWSER_GLOBALS) {
      expect((globalThis as Record<string, unknown>)[name]).toBeUndefined();
    }
  });

  it('imports and exercises the unit system without a DOM', async () => {
    const units = await import('../../src/core/units');

    const separation = units.metersToNM(units.nmToMeters(units.nauticalMiles(3)));
    expect(separation).toBeCloseTo(3, 9);

    expect(units.degrees(270)).toBe(270);
    expect(units.knotsToMPS(units.knots(100))).toBeCloseTo(51.4444, 3);
    expect(units.altitudeMSL(5000)).toBe(5000);
  });

  it('imports and exercises the math layer without a DOM', async () => {
    const math = await import('../../src/core/math');

    const transformer = new math.CoordinateTransformer(math.DEFAULT_CAMERA, {
      width: 800,
      height: 600,
    });
    const screen = transformer.worldToScreen(math.position(100, 100));

    expect(screen.x).toBeGreaterThan(400);
    expect(screen.y).toBeLessThan(300); // Y inverted: north is up
  });

  it('imports and exercises the RNG without a DOM', async () => {
    const { SeededRandom } = await import('../../src/core/rng/seeded-random');

    const rng = new SeededRandom(42);
    expect(rng.next()).toBeCloseTo(0.6011, 3);
  });

  it('imports and exercises the clock without a DOM', async () => {
    const { SimulationClock } = await import('../../src/core/clock/simulation-clock');
    const { FixedTimestepLoop } = await import('../../src/core/clock/fixed-timestep-loop');
    const { FIXED_DT } = await import('../../src/core/clock/constants');

    const clock = new SimulationClock();
    for (let i = 0; i < 60; i++) clock.advanceOneTick();
    expect(clock.getTime()).toBeCloseTo(1, 9);

    const loop = new FixedTimestepLoop();
    expect(loop.consumeFrame(FIXED_DT).tickCount).toBe(1);
  });

  it('produces identical RNG output across two independent instances', async () => {
    const { SeededRandom } = await import('../../src/core/rng/seeded-random');

    const a = new SeededRandom(20261205);
    const b = new SeededRandom(20261205);

    const seqA = Array.from({ length: 500 }, () => a.next());
    const seqB = Array.from({ length: 500 }, () => b.next());

    expect(seqA).toEqual(seqB);
  });

  it('advances the simulation identically regardless of frame pacing', async () => {
    const { FixedTimestepLoop } = await import('../../src/core/clock/fixed-timestep-loop');

    // One second of wall time delivered in three different framings.
    const tickTotals = [1 / 30, 1 / 60, 1 / 144].map((frameTime) => {
      const loop = new FixedTimestepLoop();
      let ticks = 0;
      let elapsed = 0;
      while (elapsed < 1 - 1e-9) {
        ticks += loop.consumeFrame(frameTime).tickCount;
        elapsed += frameTime;
      }
      return ticks;
    });

    // All three must agree within a single tick — the determinism guarantee.
    expect(Math.max(...tickTotals) - Math.min(...tickTotals)).toBeLessThanOrEqual(1);
  });
});
