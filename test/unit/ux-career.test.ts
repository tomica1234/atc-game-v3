import { beforeEach, describe, expect, it } from 'vitest';
import type { Day } from '../../src/content/airports/rjoo';
import {
  computeScoreBreakdown,
  currentRank,
  loadCareer,
  recordShiftCareer,
} from '../../src/tower/achievements';
import { conflictedCallsigns, detectConflicts } from '../../src/tower/alerts';
import { Tower } from '../../src/tower/operations';

function installMemoryStorage(): void {
  const map = new Map<string, string>();
  const storage: Storage = {
    get length(): number {
      return map.size;
    },
    clear(): void {
      map.clear();
    },
    getItem(key: string): string | null {
      return map.get(key) ?? null;
    },
    key(index: number): string | null {
      return [...map.keys()][index] ?? null;
    },
    removeItem(key: string): void {
      map.delete(key);
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: storage,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  installMemoryStorage();
});

describe('Phase 4: STCA / Runway conflict prediction, Score breakdown, and Career progression', () => {
  it('detects imminent STCA arrival separation conflict and runway occupancy alert', () => {
    const conflictDay: Day = {
      title: 'STCA Test',
      hour: 10,
      limit: 1800,
      wind: [320, 8],
      out: [0],
      incoming: [300, 330],
      departures: ['E170'],
      arrivals: ['B738', 'DH8D'],
      brief: 'Conflict test',
    };
    const game = new Tower(conflictDay);
    game.advance(120);
    const alerts = detectConflicts(game);
    expect(alerts.some((a) => a.kind === 'stca')).toBe(true);
    const ids = conflictedCallsigns(alerts);
    expect(ids.has('ANA202')).toBe(true);
    expect(ids.has('ANA216')).toBe(true);

    // Put departure lined up on 32R while ANA202 is 30s from touchdown
    game.advance(150);
    const dep = game.planes.find((p) => !p.arriving)!;
    dep.strip = '32R';
    dep.phase = 'lined';
    const rwyAlerts = detectConflicts(game);
    expect(rwyAlerts.some((a) => a.kind === 'runway')).toBe(true);
  });

  it('computes detailed score breakdown and unlocks achievements & controller ranks', () => {
    const rainHeavyDay: Day = {
      title: 'Career Test',
      hour: 12,
      limit: 1800,
      rain: true,
      wind: [320, 9],
      out: [0, 300, 600],
      incoming: [320],
      departures: ['B77W', 'B788', 'B77W'],
      arrivals: ['B77W'],
      emergencyArrivals: [{ index: 0, kind: 'medical', personsOnBoard: 280 }],
      brief: 'Career test',
    };
    const game = new Tower(rainHeavyDay);
    for (const p of game.planes) {
      p.phase = 'done';
      p.award = p.emergency ? 160 : 120;
      p.groundWait = 18;
    }
    game.points = 520;
    game.maxChain = 4;
    game.medicalBonus = 50;

    const breakdown = computeScoreBreakdown(game);
    expect(breakdown.onTimeCount).toBe(4);
    expect(breakdown.basePoints).toBe(400);
    expect(breakdown.medicalBonus).toBe(50);
    expect(breakdown.chainAndWaitBonus).toBe(70);
    expect(breakdown.totalPoints).toBe(520);
    expect(breakdown.averageGroundWaitSeconds).toBe(18);

    const unlocked = recordShiftCareer(game, rainHeavyDay, 'ITM');
    const ids = unlocked.map((a) => a.id);
    expect(ids).toContain('first_clear');
    expect(ids).toContain('perfect_shift');
    expect(ids).toContain('rain_master');
    expect(ids).toContain('emergency_rescue');
    expect(ids).toContain('heavy_handler');

    const career = loadCareer();
    expect(career.handledFlights).toBe(4);
    expect(currentRank(0).title).toBe('訓練生');
    expect(currentRank(16).title).toBe('主任管制官');
    expect(currentRank(42).title).toBe('首席管制官');
  });
});
