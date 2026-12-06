import { describe, it, expect } from 'vitest';
import {
  loadProgress,
  recordResult,
  clearProgress,
  createDefaultProgressStorage,
  type ProgressStorage,
} from '../../src/core/progress/progress-store';

function memoryStorage(): ProgressStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

describe('progress store', () => {
  it('starts empty when nothing is stored', () => {
    expect(loadProgress(memoryStorage())).toEqual({});
  });

  it('records a first result', () => {
    const storage = memoryStorage();
    const updated = recordResult(storage, 'stage-1', 82, 'A', true);

    expect(updated['stage-1']).toEqual({
      bestScore: 82,
      bestGrade: 'A',
      completed: true,
      plays: 1,
    });
    expect(loadProgress(storage)['stage-1']?.bestScore).toBe(82);
  });

  it('keeps the best score across plays', () => {
    const storage = memoryStorage();
    recordResult(storage, 'stage-1', 60, 'C', false);
    const updated = recordResult(storage, 'stage-1', 91, 'S', true);

    expect(updated['stage-1']?.bestScore).toBe(91);
    expect(updated['stage-1']?.bestGrade).toBe('S');
    expect(updated['stage-1']?.completed).toBe(true);
    expect(updated['stage-1']?.plays).toBe(2);
  });

  it('does not downgrade the best grade', () => {
    const storage = memoryStorage();
    recordResult(storage, 'stage-1', 95, 'S', true);
    const updated = recordResult(storage, 'stage-1', 40, 'D', false);

    expect(updated['stage-1']?.bestGrade).toBe('S');
    expect(updated['stage-1']?.bestScore).toBe(95);
  });

  it('keeps completion once achieved', () => {
    const storage = memoryStorage();
    recordResult(storage, 'stage-1', 70, 'B', true);
    const updated = recordResult(storage, 'stage-1', 30, 'D', false);

    expect(updated['stage-1']?.completed).toBe(true);
  });

  it('survives corrupt stored data', () => {
    const storage = memoryStorage();
    storage.setItem('atc-game-v3.progress.v1', '{not json');
    expect(loadProgress(storage)).toEqual({});
  });

  it('ignores malformed entries but keeps good ones', () => {
    const storage = memoryStorage();
    storage.setItem(
      'atc-game-v3.progress.v1',
      JSON.stringify({
        'good-stage': { bestScore: 50, bestGrade: 'C', completed: false, plays: 1 },
        'bad-stage': { bestScore: 'fifty' },
      }),
    );

    const loaded = loadProgress(storage);
    expect(loaded['good-stage']?.bestScore).toBe(50);
    expect(loaded['bad-stage']).toBeUndefined();
  });

  it('clears progress', () => {
    const storage = memoryStorage();
    recordResult(storage, 'stage-1', 80, 'A', true);
    clearProgress(storage);
    expect(loadProgress(storage)).toEqual({});
  });

  it('the default storage works in this environment', () => {
    const storage = createDefaultProgressStorage();
    storage.setItem('probe', 'value');
    expect(storage.getItem('probe')).toBe('value');
  });
});
