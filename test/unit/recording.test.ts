import { afterEach, expect, it, vi } from 'vitest';
import { Tower, days } from '../../src/tower/operations';
import { loadRecording, reviewPoint, replayTo, type Cue } from '../../src/tower/recording';
import { pose } from '../../src/tower/itami';

const cues: Cue[] = [
  { at: 0.337, flight: 'JAL103', order: 'push' },
  { at: 12.512, flight: 'ANA202', order: 'change' },
  { at: 21.47, flight: 'ANA202', order: 'continue' },
  { at: 24.59, flight: 'ANA202', order: 'slow' },
  { at: 90.337, flight: 'JAL103', order: 'taxi' },
  { at: 105.16, flight: 'ANA202', order: 'clear' },
  { at: 134.11, flight: 'ANA202', order: 'around' },
  { at: 249.001, flight: 'JAL103', order: 'depart' },
  { at: 417, flight: 'ANA202', order: 'clear' },
];
afterEach(() => vi.unstubAllGlobals());

it('rebuilds a sidestep, speed change and go-around without replacing any selected planes', () => {
  const g = new Tower(days[1]!);
  const stable = [...g.planes];
  const a = stable.find((p) => p.id === 'ANA202')!;
  const end = replayTo(g, cues, 0, 482.14);
  expect(end).toBe(cues.length);
  expect(a.phase).toBe('final');
  expect(a.strip).toBe('32L');
  expect(g.misses).toBe(1);
  expect(g.completed).toBe(1);
  const state = structuredClone(g.planes);
  const before = pose(a, g.time);
  g.reset();
  expect(stable.every((p, i) => g.planes[i] === p)).toBe(true);
  expect(g.planes).toEqual(new Tower(days[1]!).planes);
  let cursor = 0;
  for (const t of [14, 90.33, 90.337, 205.571, 360, 482.14]) {
    cursor = replayTo(g, cues, cursor, t, { order: () => {}, update: () => {} });
    if (t === 14) expect(a.strip).toBe('32L');
    if (t === 205.571) expect(a.circuitStart).toBeDefined();
  }
  expect(g.planes).toEqual(state);
  expect(pose(a, g.time)).toEqual(before);
});

it('ignores malformed, out-of-order and no longer playable stored actions', () => {
  const saved = { stage: 1, version: 1, until: 545, finished: false, cues };
  const getItem = vi.fn(() => JSON.stringify(saved));
  vi.stubGlobal('localStorage', { getItem });
  expect(loadRecording(1)).toEqual(saved);
  expect(loadRecording(2)).toBeUndefined();
  for (const bad of [
    [null],
    [...cues].reverse(),
    [{ ...cues[0], flight: 'BOGUS' }],
    [{ ...cues[0], order: 'depart' }],
    [{ ...cues[0], at: 546 }],
  ]) {
    getItem.mockReturnValueOnce(JSON.stringify({ ...saved, cues: bad }));
    expect(loadRecording(1)).toBeUndefined();
  }
  getItem.mockImplementationOnce(() => {
    throw Error('no storage');
  });
  expect(loadRecording(1)).toBeUndefined();
});

it('finds meaningful review points within the recorded lifetime of an aircraft', () => {
  const g = new Tower(days[1]!);
  const a = g.planes.find((p) => p.id === 'ANA202')!;
  const d = g.planes.find((p) => p.id === 'JAL103')!;
  replayTo(g, cues, 0, 482.14);
  expect(reviewPoint(a, g.time)).toEqual({ at: a.missed - 45, label: '復行前' });
  expect(reviewPoint(d, g.time)).toEqual({ at: d.start - 32, label: '離陸' });
  const delayed = { ...d, delay: true };
  expect(reviewPoint(delayed, 900).at).toEqual(d.eta - 90);
  expect(reviewPoint({ ...a, missed: -1 }, a.eta + 1).at).toBeCloseTo(a.eta - 23);
  expect(reviewPoint({ ...a, missed: a.release + 7 }, g.time).at).toBe(a.release);
});
