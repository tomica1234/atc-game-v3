import { describe, expect, it } from 'vitest';
import {
  TowerEngine,
  runwayWords,
  timing,
  type EngineDay,
  type EngineRules,
  type PlaneState,
} from '../../src/tower/engine';
import {
  days,
  labels,
  parallel,
  physicalStrip,
  reciprocal,
  Tower,
} from '../../src/tower/operations';
import { level } from '../../src/tower/flightpath';
import type { Strip as ItamiStrip } from '../../src/content/airports/rjoo';

type Strip = '09' | '27';
type Entry = 'A';
type TestPlane = PlaneState<Strip, Entry>;

type TestEngine = TowerEngine<Strip, Entry, EngineDay>;

function fixture(arriving = false, closure?: [number, number]): TestEngine {
  const day: EngineDay = { limit: 1800, wind: [90, 5], ...(closure ? { closure } : {}) };
  const rules: EngineRules<Strip, Entry, EngineDay> = {
    near: '09',
    physical: () => '09/27',
    parallel: () => undefined,
    reciprocal: (strip) => (strip === '09' ? '27' : '09'),
    makePlanes: (): TestPlane[] => [
      {
        ...new Tower(days[0]!).planes[0]!,
        id: 'TEST1',
        strip: '09',
        entry: 'A',
        arriving,
        phase: arriving ? 'inbound' : 'gate',
        eta: arriving ? 300 : 540,
      },
    ],
    approach: () => level(0, 0, 0),
    phrase: (p, order) => runwayWords(p.strip) + ' ' + order,
    labels,
    readyOptions: () => ['taxi', 'change', 'reverse'],
    apronReason: () => '',
    crossingReason: () => '',
    queueOccupied: () => false,
    taxiEntry: () => 'A',
    afterTaxi: () => 'hold',
    afterLand: () => 'exit',
    crossOutDuration: () => 0,
    changeSeconds: () => 0,
    nextGroundEvent: () => undefined,
  };
  return new TowerEngine(day, rules);
}

describe('shared tower engine without Itami runway identifiers', () => {
  it('handles a single-runway departure and preserves aircraft identity on reset', () => {
    const game = fixture();
    const p = game.planes[0]!;
    expect(game.command(p, 'push')).toBe(true);
    game.advance(timing.push);
    expect(game.options(p)).not.toContain('change');
    expect(game.command(p, 'reverse')).toBe(true);
    expect(p.strip).toBe('27');
    expect(game.command(p, 'taxi')).toBe(true);
    game.advance(timing.taxi);
    expect(p.phase).toBe('hold');
    expect(game.command(p, 'depart')).toBe(true);
    game.advance(timing.depart);
    expect(game.stars).toBe(3);
    game.reset();
    expect(game.planes[0]).toBe(p);
    expect(p.phase).toBe('gate');
    expect(p.strip).toBe('09');
  });

  it('handles an arrival without requiring a parallel runway or crossing', () => {
    const game = fixture(true);
    const p = game.planes[0]!;
    expect(game.options(p)).not.toContain('change');
    game.advance(100);
    expect(game.command(p, 'clear')).toBe(true);
    game.advance(200 + timing.land);
    expect(p.phase).toBe('exit');
    expect(game.command(p, 'park')).toBe(true);
    game.advance(timing.park);
    expect(game.finished).toBe(true);
  });

  it('applies inspection to both directions of the same physical runway', () => {
    const game = fixture(false, [200, 500]);
    const p = game.planes[0]!;
    game.command(p, 'push');
    game.advance(timing.push);
    game.command(p, 'reverse');
    game.command(p, 'taxi');
    game.advance(timing.taxi);
    expect(game.reason(p, 'depart')).toBe('点検と重複');
    expect(runwayWords('09')).toBe('zero niner');
    expect(runwayWords('18C')).toBe('one eight center');
  });
});

describe('Itami runway designators', () => {
  it('keeps the first departure on 32R after its single runway change', () => {
    const game = new Tower(days[0]!);
    const p = game.planes.find((plane) => plane.id === 'JAL103')!;
    expect(p.strip).toBe('32L');
    expect(game.command(p, 'push')).toBe(true);
    game.advance(timing.push);
    expect(p.phase).toBe('ready');
    expect(game.command(p, 'change')).toBe(true);
    expect(p.strip).toBe('32R');
    expect(game.options(p)).not.toContain('change');
    expect(game.command(p, 'change')).toBe(false);
    expect(p.strip).toBe('32R');
  });

  it('maps parallel and reciprocal directions consistently for all runway ends', () => {
    const expected = {
      '32L': { parallel: '32R', reciprocal: '14R', physical: '32L' },
      '32R': { parallel: '32L', reciprocal: '14L', physical: '32R' },
      '14L': { parallel: '14R', reciprocal: '32R', physical: '32R' },
      '14R': { parallel: '14L', reciprocal: '32L', physical: '32L' },
    } as const;
    for (const [strip, mapping] of Object.entries(expected) as [
      ItamiStrip,
      (typeof expected)[ItamiStrip],
    ][]) {
      expect(parallel(strip)).toBe(mapping.parallel);
      expect(reciprocal(strip)).toBe(mapping.reciprocal);
      expect(physicalStrip(strip)).toBe(mapping.physical);
    }
  });
});
