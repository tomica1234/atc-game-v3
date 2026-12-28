import { afterEach, describe, expect, test } from 'vitest';
import { kixDays, selectAirport } from '../../src/content/airports/kansai';
import { level } from '../../src/tower/flightpath';
import { apronAircraft, inspectionPose, pose, spans, stand } from '../../src/tower/itami';
import { Tower, days, type Order, type Phase } from '../../src/tower/operations';

afterEach(() => {
  selectAirport(false);
});

function clearance(game: Tower): { gap: number; pair: string } {
  const activeSpots = new Set(game.planes.map((p) => p.spot));
  const points = game.planes
    .filter((p) => (p.arriving ? p.release <= game.time : p.phase !== 'done'))
    .map((p) => ({ ...pose(p, game.time), radius: spans[p.type] / 2, id: p.id + ':' + p.phase }));
  for (const [spot, type] of apronAircraft) {
    if (activeSpots.has(spot)) continue;
    const [x, z] = stand(spot, type);
    points.push({ ...level(x, z, 0), radius: spans[type] / 2, id: 'static:' + spot });
  }
  const van = inspectionPose(game);
  if (van) points.push({ ...van, radius: 2.5, id: 'inspection' });
  let gap = Infinity;
  let pair = '';
  for (const [i, a] of points.entries()) {
    for (let j = i + 1; j < points.length; j++) {
      const b = points[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z, a.alt - b.alt);
      const margin = d - a.radius - b.radius;
      if (margin < gap) {
        gap = margin;
        pair = a.id + ' / ' + b.id + ' at ' + game.time + 's';
      }
    }
  }
  return { gap, pair };
}

describe('Kansai International Airport (RJBB / KIX) operations', () => {
  kixDays.forEach((day, index) => {
    test(`KIX scenario ${index + 1} (${day.title}) finishes with 3 stars and safe clearance`, () => {
      selectAirport(true);
      expect(days[index]?.title).toBe(day.title);
      const g = new Tower(day);
      const choices: Partial<Record<Phase, Order>> = {
        gate: 'push',
        ready: 'taxi',
        hold: 'depart',
        exit: 'park',
        inbound: 'clear',
      };
      let margin = { gap: Infinity, pair: '' };
      while (!g.finished) {
        const ordered = g.visible.sort(
          (a, b) =>
            Number(Boolean(b.emergency)) - Number(Boolean(a.emergency)) ||
            Number(b.arriving) - Number(a.arriving) ||
            a.eta - b.eta,
        );
        for (const p of ordered) {
          if (p.phase === 'ready') {
            // If full-length holding point is busy or runway A is about to close for inspection,
            // use intersection A12/A3 or switch across J3 to Island 2 (06L/24R).
            const closingSoon =
              day.closure &&
              g.time + 165 >= day.closure[0] &&
              g.time < day.closure[1] - 40 &&
              !p.changed;
            if (closingSoon && !g.reason(p, 'change')) {
              expect(g.command(p, 'change')).toBe(true);
            }
            const taxiOrder: Order = !g.reason(p, 'taxi')
              ? 'taxi'
              : g.options(p).includes('taxiW2') && !g.reason(p, 'taxiW2')
                ? 'taxiW2'
                : !p.changed && !g.reason(p, 'change')
                  ? 'change'
                  : 'taxi';
            if (taxiOrder === 'change') {
              expect(g.command(p, 'change')).toBe(true);
              if (!g.reason(p, 'taxi')) expect(g.command(p, 'taxi')).toBe(true);
              continue;
            }
            if (!g.reason(p, taxiOrder)) expect(g.command(p, taxiOrder)).toBe(true);
            continue;
          }
          // When two arrivals are tightly spaced or emergency needs priority, shift parallel runway if blocked.
          if (
            p.phase === 'inbound' &&
            !p.changed &&
            p.eta - g.time >= 185 &&
            g.planes.some(
              (q) =>
                q !== p &&
                q.arriving &&
                q.strip === p.strip &&
                ['inbound', 'final'].includes(q.phase) &&
                Math.abs(q.eta - p.eta) < 70,
            ) &&
            !g.reason(p, 'change')
          ) {
            expect(g.command(p, 'change')).toBe(true);
          }
          const o = choices[p.phase];
          if (!o || g.reason(p, o) || g.risk(p, o)) continue;
          expect(g.command(p, o)).toBe(true);
        }
        for (let sec = 0; sec < 2; sec++) {
          if (g.finished) break;
          const sample = clearance(g);
          if (sample.gap < margin.gap) margin = sample;
          g.advance(1);
        }
      }
      expect(g.accident).toBeUndefined();
      expect(g.completed).toBe(g.planes.length);
      expect(g.misses).toBe(0);
      expect(g.stars).toBe(3);
      expect(margin.gap, margin.pair).toBeGreaterThan(5);
    });
  });

  test('supports intersection departures (A12) and Island 2 departures (06L via J3) without teleportation', () => {
    selectAirport(true);
    const g = new Tower(kixDays[2]!);
    const heavy = g.planes.find((p) => !p.arriving && p.heavy)!;
    const narrow = g.planes.find((p) => !p.arriving && !p.heavy)!;
    expect(g.command(heavy, 'push')).toBe(true);
    g.advance(90);
    // Switch the 787 to Island 2 (06L via J3 -> Y -> B14) and verify zero position jump.
    const beforeChange = pose(heavy, g.time);
    expect(g.command(heavy, 'change')).toBe(true);
    const afterChange = pose(heavy, g.time);
    expect(Math.hypot(beforeChange.x - afterChange.x, beforeChange.z - afterChange.z)).toBeLessThan(
      1e-5,
    );
    expect(g.command(heavy, 'taxi')).toBe(true);
    expect(g.phrase(heavy, 'taxi')).toContain('Juliet three, Yankee, Bravo one four');

    // Advance until narrowbody is ready and send it via intersection A12 on 06R.
    g.advance(Math.max(0, narrow.release - g.time));
    expect(g.command(narrow, 'push')).toBe(true);
    g.advance(90);
    expect(g.options(narrow)).toContain('taxiW2');
    expect(g.command(narrow, 'taxiW2')).toBe(true);
    expect(g.phrase(narrow, 'taxiW2')).toContain('Alpha one two');
    g.advance(150);
    expect(pose(narrow, g.time).x).toBeCloseTo(1371.5, 0);
    expect(pose(narrow, g.time).z).toBeCloseTo(2200, 0);
  });

  test('runs 06R runway inspection along Runway A and shortens via A10 when occupied', () => {
    selectAirport(true);
    const g = new Tower(kixDays[3]!);
    const [start, end] = g.day.closure!;
    g.time = start - 0.1;
    expect(inspectionPose(g)).toBeUndefined();
    g.time = start;
    expect(inspectionPose(g)).toMatchObject({ x: 3925.4, z: 2155, travel: 0 });
    g.time = (start + end) / 2;
    expect(inspectionPose(g)!.z).toBeCloseTo(2300, 0);
    g.time = end - 0.01;
    expect(inspectionPose(g)!.x).toBeCloseTo(986.5, 0);
    const dep = g.planes.find((p) => !p.arriving)!;
    dep.strip = '32R';
    dep.phase = 'lined';
    expect(inspectionPose(g)!.x).toBeCloseTo(1833.5, 0);
  });
});
