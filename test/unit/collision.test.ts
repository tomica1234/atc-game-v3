import { describe, expect, it } from 'vitest';
import { airConflict, runwayConflict } from '../../src/tower/collision';
import { Tower, days } from '../../src/tower/operations';

describe('runway conflict prediction', () => {
  it('allows an aircraft to line up after a landing aircraft has physically cleared its entry position', () => {
    const game = new Tower(days[0]!);
    game.time = 500;
    const departure = game.planes.find((p) => p.id === 'JAL103')!;
    Object.assign(departure, { phase: 'hold', release: 0, start: 500, end: 500 });
    const arrival = game.planes.find((p) => p.id === 'ANA202')!;
    Object.assign(arrival, {
      strip: departure.strip,
      entry: departure.entry,
      phase: 'land',
      release: 0,
      start: 440,
      end: 495,
    });
    expect(runwayConflict(game, departure, 'lineup')).toBeUndefined();
  });

  it('detects a departure crossing the position of an aircraft already lined up', () => {
    const game = new Tower(days[0]!);
    game.time = 500;
    const departure = game.planes.find((p) => p.id === 'JAL103')!;
    Object.assign(departure, { phase: 'hold', release: 0, start: 500, end: 500 });
    const lined = game.planes.find((p) => p.id === 'JAL121')!;
    Object.assign(lined, {
      strip: departure.strip,
      entry: departure.entry,
      phase: 'lined',
      release: 0,
      start: 490,
      end: 500,
    });
    game.collisionCheck = (plane, order) => runwayConflict(game, plane, order);
    expect(game.command(departure, 'depart')).toBe(true);
    expect(game.accident).toContain('JAL103 と JAL121');
    expect(game.finished).toBe(true);
  });
});

it('detects a midair impact between simulation samples during a time jump', () => {
  const game = new Tower(days[0]!);
  const flights = game.planes.filter((p) => p.arriving);
  const first = flights[0]!;
  const second = flights[1]!;
  for (const plane of game.planes) plane.phase = 'done';
  game.time = 100;
  // They overtake at the middle of a scan interval. Both endpoints miss the collision volume.
  Object.assign(first, { phase: 'inbound', speed: 1, eta: 100.125 + 225, release: 0 });
  Object.assign(second, {
    phase: 'inbound',
    speed: 7,
    eta: 100.125 + 225 / 7,
    release: 0,
    strip: first.strip,
  });
  expect(airConflict(game, 100, 100)).toBeUndefined();
  expect(airConflict(game, 100.25, 100.25)).toBeUndefined();
  game.advance(20);
  expect(game.time).toBe(100.25);
  expect(game.finished).toBe(true);
  expect(game.impact).toMatchObject({ first: first.id, second: second.id });
  expect(game.impact!.y).toBeGreaterThan(0);
});
