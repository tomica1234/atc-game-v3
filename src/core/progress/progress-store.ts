/**
 * Stage progression persistence.
 *
 * Stores the best score and completion state per stage in localStorage so a player
 * can see their progress across sessions. Everything is wrapped in try/catch: a
 * private-browsing window or a full quota simply means no persistence, never a crash.
 */

const STORAGE_KEY = 'atc-game-v3.progress.v1';

/** What we remember about one stage. */
export interface StageProgress {
  /** Best overall score (0-100+) achieved on this stage. */
  readonly bestScore: number;
  /** Best grade letter, e.g. "S", "A". */
  readonly bestGrade: string;
  /** True once the stage has been completed successfully at least once. */
  readonly completed: boolean;
  /** How many times the stage has been played. */
  readonly plays: number;
}

/** The whole saved state: stage id -> progress. */
export type ProgressMap = Readonly<Record<string, StageProgress>>;

/** Minimal storage interface so tests can inject a fake. */
export interface ProgressStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Wrap the real localStorage, degrading to an in-memory map when unavailable. */
export function createDefaultProgressStorage(): ProgressStorage {
  try {
    const ls = globalThis.localStorage;
    if (ls !== null && typeof ls.getItem === 'function') {
      return {
        getItem: (key) => ls.getItem(key),
        setItem: (key, value) => ls.setItem(key, value),
      };
    }
  } catch {
    // Safari private mode and some embeds throw on access; fall through.
  }

  const memory = new Map<string, string>();
  return {
    getItem: (key) => memory.get(key) ?? null,
    setItem: (key, value) => {
      memory.set(key, value);
    },
  };
}

/** Read the saved progress map, or an empty one when nothing is stored yet. */
export function loadProgress(storage: ProgressStorage): ProgressMap {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return {};
  }

  if (raw === null) return {};

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};

    const result: Record<string, StageProgress> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue;
      const entry = value as Record<string, unknown>;
      if (
        typeof entry.bestScore !== 'number' ||
        typeof entry.bestGrade !== 'string' ||
        typeof entry.completed !== 'boolean' ||
        typeof entry.plays !== 'number'
      ) {
        continue;
      }
      result[key] = {
        bestScore: entry.bestScore,
        bestGrade: entry.bestGrade,
        completed: entry.completed,
        plays: entry.plays,
      };
    }
    return result;
  } catch {
    return {};
  }
}

/** Merge a new result into the saved progress and persist it. */
export function recordResult(
  storage: ProgressStorage,
  stageId: string,
  score: number,
  grade: string,
  succeeded: boolean,
): ProgressMap {
  const current = loadProgress(storage);
  const existing = current[stageId];

  const next: StageProgress = {
    bestScore: existing !== undefined ? Math.max(existing.bestScore, score) : score,
    bestGrade:
      existing !== undefined && gradeRank(existing.bestGrade) >= gradeRank(grade)
        ? existing.bestGrade
        : grade,
    completed: existing !== undefined ? existing.completed || succeeded : succeeded,
    plays: (existing?.plays ?? 0) + 1,
  };

  const updated: Record<string, StageProgress> = { ...current, [stageId]: next };

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Quota exceeded or storage gone: keep the in-memory result for this session.
  }

  return updated;
}

/** Clear everything (used by tests and a future "reset progress" option). */
export function clearProgress(storage: ProgressStorage): void {
  try {
    storage.setItem(STORAGE_KEY, '{}');
  } catch {
    // Nothing to do.
  }
}

/** Rank grades so "better than" comparisons work: S > A > B > C > D > F. */
function gradeRank(grade: string): number {
  const order = ['F', 'D', 'C', 'B', 'A', 'S'];
  const index = order.indexOf(grade.toUpperCase());
  return index === -1 ? 0 : index;
}
