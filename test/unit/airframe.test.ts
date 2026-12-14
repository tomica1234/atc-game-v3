import { describe, it, expect } from 'vitest';
import { airframe, dimensions, regionalSurface, surfaceLoft } from '../../src/tower/loft';

describe('Boeing planform dimensions', () => {
  for (const [wide, span, tail, base] of [
    [false, 35.79, 14.35, 15.6],
    [true, 60.12, 19.81, 22.78],
  ] as const) {
    it(wide ? '787-8' : '737-800W', () => {
      const d = dimensions(wide);
      expect((d.main - d.nose) / d.unit).toBeCloseTo(base, 2);
      for (const stabilizer of [false, true]) {
        const mesh = surfaceLoft(wide, stabilizer);
        mesh.computeBoundingBox();
        const { max, min } = mesh.boundingBox!;
        expect((max.x - min.x) / d.unit).toBeCloseTo(stabilizer ? tail : span, 2);
        expect(min.x).toBeCloseTo(-max.x, 5);
        expect(min.y).toBeGreaterThan(-d.ground);
        expect(max.z).toBeLessThanOrEqual(19);
        expect(Array.from(mesh.getAttribute('normal').array).every(Number.isFinite)).toBe(true);
      }
    });
  }
});

it('preserves chord through both blended 737 winglets', () => {
  const pos = surfaceLoft(false).getAttribute('position');
  for (const sign of [-1, 1]) {
    for (const [y, width] of [
      [0.65, 1.1],
      [3.06, 0.72],
    ] as const) {
      const z: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        if (sign * pos.getX(i) > 16 && Math.abs(pos.getY(i) - y) < 0.015) z.push(pos.getZ(i));
      }
      expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(width);
    }
  }
});

describe('regional planforms and moving control surfaces', () => {
  for (const [type, span, tail, wheelbase] of [
    ['E170', 26, 10, 10.6],
    ['DH8D', 28.42, 9.27, 13.94],
  ] as const) {
    it(type + ' uses the regional airframe dimensions', () => {
      const d = airframe(type);
      expect((d.main - d.nose) / d.unit).toBeCloseTo(wheelbase, 2);
      for (const stabilizer of [true, false]) {
        const surface = regionalSurface(type === 'DH8D', stabilizer);
        surface.computeBoundingBox();
        const { min, max } = surface.boundingBox!;
        expect((max.x - min.x) / d.unit).toBeCloseTo(stabilizer ? tail : span, 2);
        expect(min.x).toBeCloseTo(-max.x, 5);
        expect(min.y).toBeGreaterThan(-d.ground);
      }
    });
  }
  for (const type of ['B738', 'B788', 'DH8D', 'E170'] as const) {
    it(type + ' has finite flap, spoiler and wing flex positions and normals', () => {
      const wing =
        type === 'DH8D' || type === 'E170'
          ? regionalSurface(type === 'DH8D')
          : surfaceLoft(type === 'B788');
      for (const attributes of [wing.morphAttributes.position!, wing.morphAttributes.normal!]) {
        expect(attributes).toHaveLength(3);
        for (const a of attributes) {
          expect(a.count).toBe(wing.getAttribute('position').count);
          expect(a.array.every(Number.isFinite)).toBe(true);
        }
      }
    });
  }
});

it.each(['B738', 'B788', 'DH8D', 'E170'] as const)(
  '%s maps the same registration onto the starboard upper and port lower skin',
  (type) => {
    const g =
      type === 'B738' || type === 'B788'
        ? surfaceLoft(type === 'B788')
        : regionalSurface(type === 'DH8D');
    const p = g.getAttribute('position'),
      n = g.getAttribute('normal'),
      uv = g.getAttribute('uv');
    expect(uv.count).toBe(p.count);
    let upper = 0,
      lower = 0;
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i),
        v = uv.getY(i);
      if (!(u >= 0 && u <= 1 && v >= 0 && v <= 1)) throw new Error('Invalid paint coordinates');
      if (u < 0.78 || u > 0.91 || v < 0.49 || v > 0.76) continue;
      if (n.getY(i) > 0) {
        expect(p.getX(i)).toBeGreaterThan(0);
        upper++;
      } else {
        expect(p.getX(i)).toBeLessThan(0);
        lower++;
      }
    }
    expect(upper).toBeGreaterThan(0);
    expect(lower).toBe(upper);
  },
);
