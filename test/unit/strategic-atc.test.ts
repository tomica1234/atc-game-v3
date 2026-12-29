import { afterEach, describe, expect, it } from 'vitest';
import { selectAirport } from '../../src/content/airports/kansai';
import type { Day } from '../../src/content/airports/rjoo';
import { pose } from '../../src/tower/itami';
import {
  Tower,
  days,
  miles,
  orbitSeconds,
  orbiting,
  readbackPhrase,
} from '../../src/tower/operations';
import { liveryForCallsign } from '../../src/tower/real-aircraft';

afterEach(() => {
  selectAirport(false);
});

describe('Phase 2 & 3: Strategic ATC dynamics, B77W heavy aircraft, and 12 liveries', () => {
  it('executes a smooth C1-continuous 360-degree right holding orbit with zero position jump', () => {
    const game = new Tower(days[0]!);
    const arrival = game.planes.find((p) => p.arriving)!;
    // Advance until inside 10.5 NM (around 9.6 NM at t = 60s)
    game.advance(60);
    expect(miles(arrival, game.time)).toBeLessThanOrEqual(10.5);
    expect(game.options(arrival)).toContain('orbit');
    const before = pose(arrival, game.time);
    const previousEta = arrival.eta;

    expect(game.command(arrival, 'orbit')).toBe(true);
    expect(arrival.eta).toBe(previousEta + orbitSeconds);
    expect(readbackPhrase(arrival, 'orbit')).toBe('making right three sixty');

    const startPose = pose(arrival, game.time);
    expect(
      Math.hypot(before.x - startPose.x, before.z - startPose.z, before.alt - startPose.alt),
    ).toBeLessThan(1e-5);

    // Verify smooth motion every 0.5s across the entire 120s orbit and return to entry point
    let prev = startPose;
    let maxStepError = 0;
    let maxBank = 0;
    for (let step = 1; step <= orbitSeconds * 2; step++) {
      const t = game.time + step * 0.5;
      const cur = pose(arrival, t);
      const dist = Math.hypot(cur.x - prev.x, cur.z - prev.z) * 2;
      maxStepError = Math.max(maxStepError, Math.abs(dist - (cur.speed + prev.speed) * 0.5));
      maxBank = Math.max(maxBank, Math.abs(cur.bank));
      if (step < orbitSeconds * 2) expect(orbiting(arrival, t)).toBe(true);
      prev = cur;
    }
    expect(maxStepError).toBeLessThan(0.25);
    expect(maxBank).toBeGreaterThan(0.2);

    game.advance(orbitSeconds);
    expect(orbiting(arrival, game.time)).toBe(false);
    const afterOrbit = pose(arrival, game.time);
    expect(
      Math.hypot(before.x - afterOrbit.x, before.z - afterOrbit.z, before.alt - afterOrbit.alt),
    ).toBeLessThan(1e-4);
  });

  it('tracks HEAVY wake turbulence on the same physical runway and deducts 25 pt if launched early', () => {
    const wakeDay: Day = {
      title: 'Wake Test',
      hour: 10,
      limit: 1800,
      wind: [320, 8],
      out: [0, 20],
      incoming: [],
      departures: ['B77W', 'B738'],
      arrivals: [],
      reassign: true,
      brief: 'Wake test',
    };
    const game = new Tower(wakeDay);
    const heavy = game.planes[0]!;
    const follower = game.planes[1]!;
    expect(heavy.heavy).toBe(true);
    expect(follower.heavy).toBe(false);
    expect(heavy.strip).toBe('32L');
    expect(follower.strip).toBe('32L');

    // Move heavy to hold at W1 and follower to hold at W2
    heavy.phase = 'hold';
    follower.phase = 'hold';
    expect(game.command(heavy, 'depart')).toBe(true);
    // Advance 71s so heavy is well clear of the runway (depart duration = 70s), leaving 1s of 72s wake timer
    game.advance(71);
    expect(game.reason(follower, 'depart')).toBe('');
    expect(game.risk(follower, 'depart')).toContain('後方乱気流');

    const pointsBefore = game.points;
    expect(game.command(follower, 'depart')).toBe(true);
    expect(game.wakePenalties).toBe(1);
    expect(game.points).toBeLessThan(pointsBefore + 140);
  });

  it('updates active wind on mid-shift windShift, warns on >=10 kt tailwind, and handles birdStrike & medical PAN-PAN', () => {
    const dynamicDay: Day = {
      title: 'Dynamic Shift',
      hour: 14,
      limit: 1800,
      wind: [320, 10],
      windShift: { at: 120, wind: [140, 16] },
      birdStrike: [200, 290],
      out: [0],
      incoming: [320],
      departures: ['E170'],
      arrivals: ['B77W'],
      emergencyArrivals: [{ index: 0, kind: 'medical', personsOnBoard: 298 }],
      brief: 'Dynamic shift test',
    };
    const game = new Tower(dynamicDay);
    const dep = game.planes.find((p) => !p.arriving)!;
    const med = game.planes.find((p) => p.arriving)!;
    expect(med.emergency?.type).toBe('medical');
    expect(game.tailwindKnots('32R')).toBeLessThanOrEqual(0);

    game.advance(125);
    expect(game.currentWind).toEqual([140, 16]);
    expect(game.tailwindKnots('32R')).toBeGreaterThanOrEqual(15);
    dep.phase = 'hold';
    expect(game.risk(dep, 'depart')).toContain('追い風');

    // During birdStrike [200, 290], 32R is closed for emergency inspection
    game.advance(80);
    expect(game.activeClosure).toEqual([200, 290]);
    expect(game.reason(dep, 'depart')).toContain('点検と重複');

    // Clear medical arrival on 32L without go-around -> awards +50 emergency rescue bonus on gate arrival
    expect(game.command(med, 'clear')).toBe(true);
    game.advance(med.eta - game.time + 56);
    expect(med.phase).toBe('returnWait');
    expect(game.command(med, 'cross')).toBe(true);
    game.advance(36);
    expect(game.command(med, 'park')).toBe(true);
    game.advance(135);
    expect(med.phase).toBe('done');
    expect(game.medicalBonus).toBe(50);
    expect(med.award).toBeGreaterThanOrEqual(150);
  });

  it('maps B77W callsigns to all 12 real airline liveries and differentiates takeoff roll by airframe', () => {
    const expected = [
      ['ANA102', 'ANA'],
      ['JAL728', 'JAL'],
      ['AFR291', 'AFR'],
      ['BAW019', 'BAW'],
      ['CPA506', 'CPA'],
      ['EVA131', 'EVA'],
      ['KAL723', 'KAL'],
      ['QTR802', 'QTR'],
      ['SIA620', 'SIA'],
      ['SWR160', 'SWR'],
      ['THY087', 'THY'],
      ['UAE317', 'UAE'],
    ] as const;
    for (const [callsign, livery] of expected) {
      expect(liveryForCallsign(callsign, 'B77W')).toBe(livery);
    }

    // Verify DH8D rotates and climbs earlier than B77W during departure roll
    const perfDay: Day = {
      title: 'Perf Test',
      hour: 9,
      limit: 1800,
      wind: [320, 6],
      out: [0, 0],
      incoming: [],
      departures: ['DH8D', 'B77W'],
      arrivals: [],
      brief: 'Perf',
    };
    const game = new Tower(perfDay);
    const prop = game.planes[0]!;
    const heavy = game.planes[1]!;
    prop.phase = 'depart';
    prop.start = 0;
    prop.end = 70;
    heavy.phase = 'depart';
    heavy.start = 0;
    heavy.end = 70;
    // At t = 25 + 34 = 59s (34s into takeoff roll): DH8D (Vr at 27s) is airborne, B77W (Vr at 41s) is still on ground
    expect(pose(prop, 59).alt).toBeGreaterThan(20);
    expect(pose(heavy, 59).alt).toBe(0);
    // At t = 25 + 45 = 70s (end of depart phase): B77W is safely airborne above 18m
    expect(pose(heavy, 70).alt).toBeGreaterThan(25);
  });
});
