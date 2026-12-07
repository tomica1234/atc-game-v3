/**
 * Phase B tests for the runway selection wind component computation.
 *
 * Vhead = Vwind × cos(windDir − rwyHdg)
 * Vcross = Vwind × sin(windDir − rwyHdg)
 *
 * The formula is verified against hand-computed values and the itami-crosswind-01
 * scenario weather (290° / 25 kt) against both Itami runway headings.
 */

import { describe, it, expect } from 'vitest';
import { computeWindComponents } from '../../src/ui/runway-selection-panel';

describe('computeWindComponents', () => {
  it('pure headwind on aligned runway gives full headwind and zero crosswind', () => {
    // Wind from 315° at 20 kt, runway heading 315° → angle diff 0.
    const c = computeWindComponents(315, 20, 315);
    expect(c.headwind).toBeCloseTo(20, 6);
    expect(c.crosswind).toBeCloseTo(0, 6);
  });

  it('pure tailwind on aligned runway gives negative headwind', () => {
    // Wind from 135° at 20 kt, runway heading 315° → angle diff 180°.
    const c = computeWindComponents(135, 20, 315);
    expect(c.headwind).toBeCloseTo(-20, 6);
    expect(Math.abs(c.crosswind)).toBeLessThan(1e-9);
  });

  it('pure crosswind from the right gives zero headwind and positive crosswind', () => {
    // Wind from 045° at 20 kt, runway heading 315° → angle diff 90°.
    const c = computeWindComponents(45, 20, 315);
    expect(Math.abs(c.headwind)).toBeLessThan(1e-9);
    expect(c.crosswind).toBeCloseTo(20, 6);
  });

  it('pure crosswind from the left gives negative crosswind', () => {
    // Wind from 225° at 20 kt, runway heading 315° → angle diff −90°.
    const c = computeWindComponents(225, 20, 315);
    expect(Math.abs(c.headwind)).toBeLessThan(1e-9);
    expect(c.crosswind).toBeCloseTo(-20, 6);
  });

  it('calm wind gives zero components', () => {
    const c = computeWindComponents(315, 0, 315);
    expect(c.headwind).toBe(0);
    expect(c.crosswind).toBe(0);
  });

  it('components preserve magnitude: headwind² + crosswind² = windSpeed²', () => {
    const windSpeed = 25;
    for (const [windDir, rwyHdg] of [
      [290, 315.48],
      [45, 270],
      [180, 32],
      [90, 315],
    ] as const) {
      const c = computeWindComponents(windDir, windSpeed, rwyHdg);
      const magnitude = Math.sqrt(c.headwind ** 2 + c.crosswind ** 2);
      expect(magnitude).toBeCloseTo(windSpeed, 6);
    }
  });

  it('itami-crosswind-01 weather (290°/25kt) on RWY32L (315.48°) gives headwind and left crosswind', () => {
    // Wind from 290°, runway 315.48° → diff −25.48°: cos > 0 (headwind), sin < 0 (from left).
    const c = computeWindComponents(290, 25, 315.48);
    expect(c.headwind).toBeGreaterThan(0);
    expect(c.crosswind).toBeLessThan(0);
    // Hand-computed: cos(−25.48°) ≈ 0.9028 → 22.6 kt; sin(−25.48°) ≈ −0.4301 → −10.8 kt.
    expect(c.headwind).toBeCloseTo(22.57, 1);
    expect(c.crosswind).toBeCloseTo(-10.75, 1);
  });

  it('itami-crosswind-01 weather on SAKURA RWY27 (270°) gives headwind and right crosswind', () => {
    // Wind from 290°, runway 270° → diff +20°: both positive.
    const c = computeWindComponents(290, 25, 270);
    expect(c.headwind).toBeGreaterThan(0);
    expect(c.crosswind).toBeGreaterThan(0);
    // cos(20°) ≈ 0.9397 → 23.5 kt; sin(20°) ≈ 0.3420 → 8.6 kt.
    expect(c.headwind).toBeCloseTo(23.49, 1);
    expect(c.crosswind).toBeCloseTo(8.55, 1);
  });

  it('wrap-around heading difference is handled by trigonometric identity', () => {
    // Wind from 350°, runway 010° → diff −20° ≡ 340°. cos/sin are periodic so this is fine.
    const c = computeWindComponents(350, 10, 10);
    expect(c.headwind).toBeCloseTo(10 * Math.cos((-20 * Math.PI) / 180), 6);
    expect(c.crosswind).toBeCloseTo(10 * Math.sin((-20 * Math.PI) / 180), 6);
  });
});
