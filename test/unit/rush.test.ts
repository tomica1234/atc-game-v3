import { expect, test } from 'vitest';
import { Rush, shifts } from '../../src/core/rush';

const plans = [
  [
    [0.5, 3],
    [6, 2],
    [14, 0],
    [25, 4],
    [27, 1],
  ],
  [
    [1, 3],
    [6, 0],
    [15.5, 4],
    [23, 1],
    [35.5, 5],
    [41, 6],
    [47, 2],
    [57, 7],
  ],
  [
    [1, 4],
    [5, 0],
    [14.5, 5],
    [20, 1],
    [30.5, 6],
    [39.5, 7],
    [41, 2],
    [51.5, 8],
    [57, 9],
    [60, 3],
    [70.5, 10],
  ],
] as const;
plans.forEach((plan, i) =>
  test('perfect timing is achievable on shift ' + i, () => {
    const g = new Rush(shifts[i]!);
    if (i === 0) expect(g.extend(g.flights[0]!)).toBe(true);
    for (const [time, idx] of plan) {
      g.advance(time - g.time);
      expect(g.issue(g.flights[idx]!)).toBe(true);
    }
    g.advance(30);
    expect(g.stars).toBe(3);
  }),
);
test('reserved arrivals prevent overlapping takeoffs', () => {
  const g = new Rush(shifts[0]!);
  g.advance(5);
  expect(g.issue(g.flights[0]!)).toBe(true);
  expect(g.issue(g.flights[2]!)).toBe(false);
  expect(g.issue(g.flights[3]!)).toBe(true);
});
test('one speed reduction and a missed approach', () => {
  const g = new Rush(shifts[0]!);
  expect(g.extend(g.flights[0]!)).toBe(true);
  expect(g.extend(g.flights[1]!)).toBe(false);
  g.advance(19);
  expect(g.misses).toBe(1);
  expect(g.flights[0]!.due).toBe(40);
  g.advance(30);
  expect(g.over).toBe(true);
  expect(g.stars).toBe(0);
});
