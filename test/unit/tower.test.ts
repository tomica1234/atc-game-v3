import { expect, test } from 'vitest';
import { Tower, days, miles, timing, type Order, type Phase } from '../../src/tower/operations';
days.forEach((day, i) =>
  test('day ' + (i + 1) + ' can finish every flight on time within its 30 minute shift', () => {
    const g = new Tower(day);
    expect(day.limit).toBe(1800);
    const choices: Partial<Record<Phase, Order>> = {
      gate: 'push',
      ready: 'taxi',
      crossWait: 'cross',
      returnWait: 'cross',
      hold: 'depart',
      exit: 'park',
      inbound: 'clear',
    };
    while (!g.finished) {
      for (const p of g.visible.sort((a, b) => Number(b.arriving) - Number(a.arriving))) {
        const o = p.phase === 'ready' && p.heavy ? 'far' : choices[p.phase];
        if (!o || g.reason(p, o) || g.risk(p, o)) continue;
        // Send the next departure down Alpha first so it can beat the inspection.
        if (i === 2 && p.id === 'ANA202' && o === 'park' && g.time < 355) continue;
        expect(g.command(p, o)).toBe(true);
      }
      g.advance(5);
    }
    expect(g.time).toBeGreaterThan(1500);
    expect(g.stars).toBe(3);
  }),
);
test('tower receives a 12 NM track and accepts clearance at 8 NM', () => {
  const g = new Tower(days[0]!);
  const p = g.planes.find((p) => p.arriving)!;
  expect(miles(p, 0)).toBe(12);
  g.advance(99);
  expect(g.command(p, 'clear')).toBe(false);
  g.advance(1);
  expect(miles(p, g.time)).toBe(8);
  expect(g.command(p, 'clear')).toBe(true);
  g.advance(200);
  expect(p.phase).toBe('land');
  g.advance(timing.land);
  expect(p.phase).toBe('exit');
});
test('continue is not a landing clearance and the aircraft goes around before touchdown', () => {
  const g = new Tower(days[0]!);
  const p = g.planes.find((p) => p.arriving)!;
  g.command(p, 'continue');
  g.advance(284);
  expect(g.misses).toBe(0);
  g.advance(1);
  expect(g.misses).toBe(1);
  expect(p.eta).toBe(765);
  expect(g.command(p, 'clear')).toBe(false);
  g.advance(281);
  expect(g.command(p, 'clear')).toBe(true);
});
test('speed reduction preserves distance and moves the clearance window', () => {
  const g = new Tower(days[0]!);
  const p = g.planes.find((p) => p.arriving)!;
  g.advance(50);
  expect(g.command(p, 'slow')).toBe(true);
  expect(miles(p, g.time)).toBeCloseTo(10);
  g.advance(50);
  expect(g.command(p, 'clear')).toBe(false);
  g.advance(6);
  expect(g.command(p, 'clear')).toBe(true);
});
test('crossings are protected from a cleared arrival, landing and inspection', () => {
  const g = new Tower(days[5]!);
  const p = g.planes[0]!,
    a = g.planes.find((p) => p.arriving)!;
  g.command(p, 'push');
  g.advance(90);
  expect(g.command(p, 'taxi')).toBe(false);
  g.command(p, 'far');
  g.advance(210);
  expect(g.command(a, 'clear')).toBe(true);
  expect(g.command(p, 'cross')).toBe(false);
  g.advance(40);
  expect(g.command(p, 'cross')).toBe(false);
  g.advance(400);
  expect(g.command(p, 'cross')).toBe(false);
  g.advance(145);
  expect(g.command(p, 'cross')).toBe(true);
});
test('line up holds the runway until released', () => {
  const g = new Tower(days[0]!);
  const p = g.planes[0]!;
  g.command(p, 'push');
  g.advance(90);
  g.command(p, 'taxi');
  g.advance(150);
  g.command(p, 'lineup');
  g.advance(25);
  expect(g.occupied('09')).toBe(p);
  expect(p.phase).toBe('lined');
  expect(g.command(p, 'depart')).toBe(true);
  g.advance(45);
  expect(g.occupied('09')).toBeUndefined();
});
