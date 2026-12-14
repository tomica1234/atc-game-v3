import { describe, expect, it } from 'vitest';
import { days, Tower, timing, miles, onFinal, returning } from '../../src/tower/operations';
import { inspectionPose, pose, runways, type Pose } from '../../src/tower/itami';

function separation(a: Pose, b: Pose): number {
  return Math.hypot(a.x - b.x, a.z - b.z, a.alt - b.alt);
}
function angle(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}
describe('Itami arrivals in the shared map and 3D frame', () => {
  it('keeps a constant along-track speed and adjusts ETA for the staggered runways', () => {
    const game = new Tower(days[1]!);
    const p = game.planes.find((p) => p.arriving)!;
    game.advance(30);
    const before = pose(p, game.time),
      eta = p.eta;
    expect(game.command(p, 'change')).toBe(true);
    const after = pose(p, game.time);
    expect(separation(before, after)).toBeLessThan(0.0001);
    expect((eta - p.eta) * before.speed).toBeCloseTo(
      runways['32R'].touchdown - runways['32L'].touchdown,
    );
    expect(game.command(p, 'change')).toBe(false);
    const mid = pose(p, 56);
    expect(mid.z).toBeCloseTo(154);
    expect(mid.x - before.x).toBeCloseTo(26 * before.speed);
    expect(pose(p, 82).z).toBeCloseTo(0);
    expect(pose(p, 82).bank).toBeCloseTo(0);
    game.advance(p.eta - game.time - 170);
    expect(game.command(p, 'clear')).toBe(true);
    game.advance(p.eta - game.time);
    const touchdown = pose(p, game.time);
    expect(touchdown).toMatchObject({ alt: 0, z: 0, gear: 1, flaps: 1 });
    expect(touchdown.x).toBeCloseTo(runways['32L'].touchdown);
    expect(pose(p, game.time + 2).spoilers).toBe(1);
  });
  it.each([60, 80, 125, 220, 235])(
    'joins the 8 NM final without an altitude or speed jump after a go-around at %is',
    (time) => {
      const game = new Tower(days[1]!);
      const p = game.planes.find((p) => p.arriving)!;
      game.advance(59);
      game.command(p, 'change');
      expect(game.command(p, 'clear')).toBe(true);
      game.advance(time - 59);
      const previous = pose(p, time);
      expect(game.command(p, 'around')).toBe(true);
      expect(separation(previous, pose(p, time))).toBeLessThan(1e-5);
      let prior = previous,
        err = 0,
        bank = 0,
        maxSpeed = 0,
        turn = 0;
      for (let i = 1; i <= timing.circuit * 4 + 1; i++) {
        const a = pose(p, time + i / 4);
        const horizontal = Math.hypot(a.x - prior.x, a.z - prior.z) * 4;
        err = Math.max(err, Math.abs(horizontal - (a.speed + prior.speed) / 2));
        bank = Math.max(bank, Math.abs(a.bank));
        maxSpeed = Math.max(maxSpeed, a.speed);
        turn = Math.max(turn, angle(prior.yaw, a.yaw) * 4);
        prior = a;
      }
      expect(err).toBeLessThan(0.1);
      expect(bank).toBeLessThan(0.61);
      expect(maxSpeed).toBeLessThan(111);
      expect(turn).toBeLessThan(0.065);
      game.advance(timing.circuit - 0.4);
      expect(returning(p, game.time)).toBe(true);
      expect(game.command(p, 'clear')).toBe(false);
      game.advance(0.4);
      expect(miles(p, game.time)).toBeCloseTo(8);
      expect(onFinal(p, game.time)).toBe(true);
      expect(game.command(p, 'clear')).toBe(true);
      game.advance(p.eta - game.time);
      expect(game.time - time).toBeCloseTo(480);
      expect(p.phase).toBe('land');
    },
  );
  it('allows tower clearances in either order so route geometry can resolve conflicts', () => {
    for (const issueArrivalFirst of [false, true]) {
      const game = new Tower({ ...days[1]!, incoming: [309] });
      const inbound = game.planes.find((f) => f.arriving)!;
      const out = game.planes.find((f) => !f.arriving)!;
      game.command(out, 'push');
      game.advance(90);
      game.command(out, 'taxi');
      game.advance(150);
      if (issueArrivalFirst) {
        expect(game.command(inbound, 'clear')).toBe(true);
        expect(game.command(out, 'depart')).toBe(true);
      } else {
        expect(game.command(out, 'depart')).toBe(true);
        expect(game.command(inbound, 'clear')).toBe(true);
      }
    }
  });
});

describe('Itami runway inspection', () => {
  it('follows C7 to C1 only for the scheduled closure and takes C2 if the threshold is occupied', () => {
    const game = new Tower(days[2]!);
    const [start, end] = game.day.closure!;
    game.time = start - 0.01;
    expect(inspectionPose(game)).toBeUndefined();
    game.time = start;
    expect(inspectionPose(game)).toMatchObject({ x: 3413, z: 378, travel: 0 });
    game.time = (start + end) / 2;
    const mid = inspectionPose(game)!;
    expect(mid.z).toBeCloseTo(308);
    expect(mid.x).toBeGreaterThan(2000);
    game.time = end - 0.01;
    expect(inspectionPose(game)!.x).toBeCloseTo(1360, 0);
    const plane = game.planes[0]!;
    plane.strip = '32R';
    plane.phase = 'lined';
    expect(inspectionPose(game)!.x).toBeCloseTo(1740, 0);
    expect(inspectionPose(game)!.z).toBeCloseTo(384, 0);
    game.time = end;
    expect(inspectionPose(game)).toBeUndefined();
    expect(inspectionPose(new Tower(days[0]!))).toBeUndefined();
  });
});
