import { describe, expect, it } from 'vitest';
import { GroundRouter } from '../../src/content/airports/ground-network';
import { finalPosition, runwayPoint } from '../../src/content/airports/runway-frame';
import { activeAirport, tileToWorld, worldToTile } from '../../src/content/airports';
import { airfoil } from '../../src/content/aircraft/wing';
import { fuselageGeometry } from '../../src/content/aircraft/fuselage';

describe('content routing and geometry', () => {
  it('requires a crossing clearance and respects aircraft span', () => {
    const router = new GroundRouter({
      nodes: [
        { id: 'stand', position: [0, 0] },
        { id: 'hold', position: [100, 0] },
        { id: 'exit', position: [100, 60] },
      ],
      edges: [
        {
          id: 'A',
          from: 'stand',
          to: 'hold',
          path: [
            [0, 0],
            [100, 0],
          ],
          taxiway: 'A',
          maxSpan: 36,
        },
        {
          id: 'X',
          from: 'hold',
          to: 'exit',
          path: [
            [100, 0],
            [100, 60],
          ],
          taxiway: 'X',
          crossing: '09/27',
          oneWay: true,
        },
      ],
    });
    expect(router.route('stand', 'exit', { wingspan: 35 })).toBeNull();
    const clearedCrossings = new Set(['09/27']);
    expect(router.route('stand', 'exit', { wingspan: 35, clearedCrossings })?.distance).toBe(160);
    expect(router.route('stand', 'exit', { wingspan: 60, clearedCrossings })).toBeNull();
    expect(router.route('exit', 'hold', { clearedCrossings })).toBeNull();
  });

  it('supports arbitrary runway headings and inverse terrain projection', () => {
    const runway = {
      threshold: [0, 0] as [number, number],
      end: [0, 1000] as [number, number],
      width: 45,
    };
    expect(runwayPoint(runway, 300)).toEqual([0, 300]);
    expect(finalPosition(runway, 1000).z).toBe(-1000);
    const [u, v] = activeAirport.referenceTile;
    const world = tileToWorld(activeAirport, u + 2, v - 3);
    const tile = worldToTile(activeAirport, ...world);
    expect(tile[0]).toBeCloseTo(u + 2);
    expect(tile[1]).toBeCloseTo(v - 3);
  });

  it('creates finite reusable fuselage geometry', () => {
    const hull = fuselageGeometry([
      [-19, 0.01, 0, 0.01],
      [0, 2, 0, 2],
      [19, 0.01, 0, 0.01],
    ]);
    expect(hull.getAttribute('position').count).toBeGreaterThan(100);
    expect([...hull.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    hull.dispose();
  });

  it('generates a wing with independent control-surface morph targets', () => {
    const geometry = airfoil(
      15,
      [
        [0, -3, 2, 0, 0.5],
        [1, 1, 2, 0.5, 0.05],
      ],
      0,
      false,
      false,
      false,
      (fraction) => fraction * fraction,
    );
    expect(geometry.morphAttributes.position).toHaveLength(3);
    expect([...geometry.getAttribute('position').array].every(Number.isFinite)).toBe(true);
    geometry.dispose();
  });
});
