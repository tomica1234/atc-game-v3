import { afterEach, describe, expect, test } from 'vitest';
import { fukDays } from '../../src/content/airports/fukuoka';
import { selectAirport } from '../../src/content/airports/kansai';
import { level } from '../../src/tower/flightpath';
import { apronAircraft, inspectionPose, pose, spans, stand } from '../../src/tower/itami';
import { Tower, days, type Order, type Phase } from '../../src/tower/operations';

afterEach(() => {
  selectAirport('ITM');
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

describe('Fukuoka Airport (RJFF / FUK) dual-runway & dual-terminal operations', () => {
  fukDays.forEach((day, index) => {
    test(`FUK scenario ${index + 1} (${day.title}) finishes with 3 stars and safe clearance`, () => {
      selectAirport('FUK');
      expect(days[index]?.title).toBe(day.title);
      const g = new Tower(day);
      const choices: Partial<Record<Phase, Order>> = {
        gate: 'push',
        ready: 'taxi',
        hold: 'depart',
        climb: 'handoff',
        returnWait: 'cross',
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
          if (p.phase === 'returnWait' && (g.reason(p, 'cross') || g.risk(p, 'cross'))) {
            if (!g.reason(p, 'far')) expect(g.command(p, 'far')).toBe(true);
            continue;
          }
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

  test('routes Domestic East stands and International West stands to 34R/34L with ICAO phraseology', () => {
    selectAirport('FUK');
    const g = new Tower(fukDays[2]!);
    const intlDep = g.planes.find((p) => !p.arriving && p.id === 'SIA655')!;
    const domDep = g.planes.find((p) => !p.arriving && p.id === 'ANA252')!;
    expect(intlDep.spot).toBeGreaterThanOrEqual(50);
    expect(domDep.spot).toBeLessThan(30);
    expect(g.phrase(intlDep, 'taxi')).toContain('Bravo, Charlie niner, Alpha, Echo one three');
    expect(g.phrase(domDep, 'taxiW2')).toContain('Alpha, Echo one zero');
  });
});
