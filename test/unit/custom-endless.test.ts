import { beforeEach, describe, expect, it } from 'vitest';
import {
  bestEndless,
  customConfigToSearch,
  DEFAULT_CUSTOM_CONFIG,
  makeCustomDay,
  makeEndlessDay,
  parseCustomConfigFromSearch,
  saveEndlessBest,
} from '../../src/tower/custom-endless';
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

describe('Phase 5: Endless Survival Mode and Custom Flight Builder', () => {
  it('generates a deterministic 44-flight endless schedule that ends on 3 missed approaches or manual banking', () => {
    const dayA = makeEndlessDay(123456);
    const dayB = makeEndlessDay(123456);
    expect(dayA).toEqual(dayB);
    expect(dayA.endless).toBe(true);
    expect(dayA.out).toHaveLength(20);
    expect(dayA.incoming).toHaveLength(24);

    const game = new Tower(dayA);
    expect(game.planes).toHaveLength(44);
    expect(game.finished).toBe(false);

    // 3 missed approaches end the survival shift
    game.misses = 3;
    expect(game.finished).toBe(true);

    // Manual banking ends the shift cleanly and records high score
    const game2 = new Tower(dayA);
    for (let i = 0; i < 21; i++) game2.planes[i]!.phase = 'done';
    game2.endEndless();
    expect(game2.finished).toBe(true);
    expect(game2.stars).toBe(3);

    expect(saveEndlessBest(21, 2650)).toBe(true);
    expect(bestEndless()).toEqual({ flights: 21, points: 2650 });
    expect(saveEndlessBest(18, 3000)).toBe(false);
  });

  it('round-trips Custom Flight Builder configs via shareable URL search params and builds playable Tower shifts', () => {
    const cfg = {
      ...DEFAULT_CUSTOM_CONFIG,
      departures: 7,
      arrivals: 11,
      spacing: 'rush' as const,
      hour: 18,
      rain: true,
      windShift: true,
      birdStrike: true,
      emergency: 'fuel' as const,
      heavyMix: true,
      seed: 987654321,
    };
    const params = customConfigToSearch(cfg);
    const parsed = parseCustomConfigFromSearch(params);
    expect(parsed).toEqual(cfg);

    const customDay = makeCustomDay(parsed);
    expect(customDay.out).toHaveLength(7);
    expect(customDay.incoming).toHaveLength(11);
    expect(customDay.rain).toBe(true);
    expect(customDay.windShift).toBeDefined();
    expect(customDay.birdStrike).toBeDefined();
    expect(customDay.emergencyArrivals?.[0]?.kind).toBe('fuel');

    const game = new Tower(customDay);
    expect(game.planes).toHaveLength(18);
    expect(game.planes.every((p) => Number.isInteger(p.spot))).toBe(true);
  });
});
