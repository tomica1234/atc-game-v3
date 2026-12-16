import { expect, test } from 'vitest';
import { Tower, days, miles, timing, type Order, type Phase } from '../../src/tower/operations';
import { level } from '../../src/tower/flightpath';
import { apronAircraft, inspectionPose, pose, spans, stand } from '../../src/tower/itami';
// Sample once per simulation second, including uncalled departures at their
// gates, parked arrivals, apron scenery and the inspection vehicle.
function clearance(game: Tower): { gap: number; pair: string } {
  const points = game.planes
    .filter((p) => (p.arriving ? p.release <= game.time : p.phase !== 'done'))
    .map((p) => ({ ...pose(p, game.time), radius: spans[p.type] / 2, id: p.id + ':' + p.phase }));
  for (const [spot, type] of apronAircraft) {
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
    let margin = { gap: Infinity, pair: '' };
    while (!g.finished) {
      for (const p of g.visible.sort((a, b) => Number(b.arriving) - Number(a.arriving))) {
        const o = p.phase === 'ready' && p.heavy ? 'far' : choices[p.phase];
        if (!o || g.reason(p, o) || g.risk(p, o)) continue;
        // Send the next departure down Alpha first so it can beat the inspection.
        if (i === 3 && p.id === 'ANA202' && o === 'park' && g.time < 300) continue;
        expect(g.command(p, o)).toBe(true);
      }
      for (let sec = 0; sec < 5; sec++) {
        const sample = clearance(g);
        if (sample.gap < margin.gap) margin = sample;
        g.advance(1);
      }
    }
    expect(g.time).toBeGreaterThan(1500);
    expect(g.stars).toBe(3);
    expect(margin.gap, margin.pair).toBeGreaterThan(5);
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
  const g = new Tower(days[1]!);
  const p = g.planes.find((p) => p.arriving)!;
  g.advance(5);
  expect(g.command(p, 'slow')).toBe(true);
  expect(miles(p, g.time)).toBeCloseTo(10);
  g.advance(50);
  expect(g.command(p, 'clear')).toBe(false);
  g.advance(6);
  expect(g.command(p, 'clear')).toBe(true);
});
test('crossing clearances are evaluated by aircraft position and runway inspection', () => {
  const g = new Tower(days[5]!);
  const p = g.planes[0]!,
    a = g.planes.find((p) => p.arriving)!;
  g.command(p, 'push');
  g.advance(90);
  g.command(p, 'far');
  g.advance(210);
  expect(g.command(a, 'clear')).toBe(true);
  expect(g.command(p, 'cross')).toBe(true);
  g.advance(40);
  expect(p.phase).toBe('bravo');
});
test('line up holds the runway until released', () => {
  const g = new Tower(days[1]!);
  const p = g.planes[0]!;
  g.command(p, 'push');
  g.advance(90);
  g.command(p, 'taxi');
  g.advance(150);
  g.command(p, 'lineup');
  g.advance(25);
  expect(g.occupied('32R')).toBe(p);
  expect(p.phase).toBe('lined');
  expect(g.command(p, 'depart')).toBe(true);
  g.advance(45);
  expect(g.occupied('32R')).toBeUndefined();
});

test('hold position brakes along the taxi route and resumes from the stopped position', () => {
  const game = new Tower(days[0]!);
  const departure = game.planes.find((p) => !p.arriving)!;
  expect(game.command(departure, 'push')).toBe(true);
  game.advance(timing.push);
  expect(game.command(departure, 'taxi')).toBe(true);
  game.advance(43);
  const before = pose(departure, game.time);
  expect(before.speed).toBeGreaterThan(0);
  expect(game.command(departure, 'groundHold')).toBe(true);
  expect(pose(departure, game.time)).toEqual(before);
  game.advance(0.4);
  expect(pose(departure, game.time).speed).toBeGreaterThan(0);
  expect(game.command(departure, 'resumeGround')).toBe(false);
  game.advance(1.7);
  expect(pose(departure, game.time).speed).toBeLessThan(before.speed);
  game.advance(2);
  const stopped = pose(departure, game.time);
  expect(stopped.speed).toBe(0);
  expect(Math.hypot(stopped.x - before.x, stopped.z - before.z)).toBeGreaterThan(2);
  game.advance(5);
  expect(pose(departure, game.time)).toEqual(stopped);
  expect(game.command(departure, 'resumeGround')).toBe(true);
  expect(pose(departure, game.time)).toEqual(stopped);
  game.advance(1);
  expect(pose(departure, game.time).speed).toBeGreaterThan(0);
  expect(pose(departure, game.time).speed).toBeLessThan(before.speed);
});

test('allows another continue approach and accelerates back to normal without moving the aircraft', () => {
  const game = new Tower(days[1]!);
  const arrival = game.planes.find((p) => p.arriving)!;
  game.advance(5);
  expect(game.command(arrival, 'continue')).toBe(true);
  expect(game.command(arrival, 'continue')).toBe(true);
  expect(game.command(arrival, 'slow')).toBe(true);
  const slowPose = pose(arrival, game.time);
  const slowEta = arrival.eta;
  expect(game.command(arrival, 'resumeSpeed')).toBe(true);
  expect(arrival.eta).toBeLessThan(slowEta);
  expect(pose(arrival, game.time).x).toBeCloseTo(slowPose.x);
  expect(pose(arrival, game.time).speed).toBeCloseTo(slowPose.speed);
  game.advance(4);
  const accelerating = pose(arrival, game.time).speed;
  expect(accelerating).toBeGreaterThan(slowPose.speed);
  game.advance(4);
  expect(pose(arrival, game.time).speed).toBeGreaterThan(accelerating);
  expect(game.command(arrival, 'slow')).toBe(true);
});
