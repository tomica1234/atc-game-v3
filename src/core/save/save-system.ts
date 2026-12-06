/* eslint-disable no-restricted-globals */
/**
 * Save/load/replay system for mid-stage persistence.
 *
 * Captures the full simulation state (RNG, aircraft, clock, pending changes) into a
 * serializable format, and can restore it to resume play or replay from any point.
 *
 * Design constraints:
 * - Deterministic: restoring a save + issuing the same commands produces identical results.
 * - Version-tagged: future schema changes include a migration path.
 * - Command history: every issued command is recorded with its tick timestamp so a replay
 *   can re-issue them in order.
 */

import type { SimulationSnapshot } from '../engine/simulation-engine';
import type { AircraftState } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';
import type { TimeScale } from '../clock/constants';

/** Current save file format version. Bump on breaking changes. */
export const SAVE_VERSION = 1;

/** A single recorded command with its tick timestamp. */
export interface RecordedCommand {
  readonly tick: number;
  readonly atSeconds: Seconds;
  readonly command: Record<string, unknown>;
}

/** The complete serializable game state for one save slot. */
export interface SaveData {
  readonly version: typeof SAVE_VERSION;
  readonly stageId: string;
  readonly seed: number;
  readonly tick: number;
  readonly atSeconds: Seconds;
  readonly timeScale: TimeScale;
  readonly aircraft: readonly AircraftState[];
  readonly commandHistory: readonly RecordedCommand[];
  readonly savedAtEpochMs: number;
}

/**
 * Build a SaveData snapshot from the current engine state.
 *
 * The caller supplies the command history accumulated during this session; the engine
 * does not track it internally to keep the core free of save concerns.
 */
export function buildSaveData(
  stageId: string,
  seed: number,
  snapshot: SimulationSnapshot,
  commandHistory: readonly RecordedCommand[],
): SaveData {
  return {
    version: SAVE_VERSION,
    stageId,
    seed,
    tick: snapshot.tick,
    atSeconds: snapshot.atSeconds,
    timeScale: snapshot.timeScale,
    aircraft: snapshot.aircraft,
    commandHistory,
    savedAtEpochMs: Date.now(),
  };
}

/**
 * Validate and parse a raw JSON string into SaveData.
 *
 * Returns null if the data is malformed or the version is unsupported.
 */
export function parseSaveData(raw: string): SaveData | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;

    const obj = parsed as Record<string, unknown>;
    if (obj.version !== SAVE_VERSION) return null;
    if (typeof obj.stageId !== 'string') return null;
    if (typeof obj.seed !== 'number') return null;
    if (typeof obj.tick !== 'number') return null;

    // Basic shape validation for arrays
    if (!Array.isArray(obj.aircraft)) return null;
    if (!Array.isArray(obj.commandHistory)) return null;

    return parsed as SaveData;
  } catch {
    return null;
  }
}

/**
 * Serialize SaveData to a JSON string for storage.
 */
export function serializeSaveData(data: SaveData): string {
  return JSON.stringify(data);
}

/**
 * Replay helper: given a save's command history and target tick, return the commands
 * that should be re-issued up to (and including) that tick.
 *
 * Used by the replay viewer to fast-forward through recorded sessions.
 */
export function getCommandsUpToTick(
  history: readonly RecordedCommand[],
  targetTick: number,
): readonly RecordedCommand[] {
  return history.filter((entry) => entry.tick <= targetTick);
}
