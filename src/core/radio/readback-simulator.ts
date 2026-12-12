/**
 * Pilot readback simulation.
 *
 * When the controller issues a takeoff or landing clearance, the pilot repeats it
 * back. A wrong or missing readback is a real failure mode in aviation, so the game
 * models it: an incorrect readback makes the controller say "say again" and the
 * clearance does not take effect until it is repeated correctly.
 *
 * Two deliberate departures from docs/RADIO_SPEC.md §4.2-§4.3:
 *
 * 1. No setTimeout. The spec schedules timeouts with wall-clock timers, which would
 *    make readbacks fire outside the simulation step and break determinism — a
 *    replay at 5x speed would produce different readback timings than at 1x. Timeouts
 *    are instead evaluated against simulation time on each tick.
 *
 * 2. No Math.random for the response delay. The spec uses it; here the delay comes
 *    from the seeded RNG so the same seed always produces the same radio traffic.
 */

import type { AircraftId } from '../domain/aircraft-types';
import type { Clearance } from '../domain/aircraft-types';
import type { RunwayData } from '../airport/airport-data';
import { seconds, type Seconds } from '../units/time';
import type { SeededRandom } from '../rng/seeded-random';
import { expectedReadbackFor, type ReadbackPhrases } from './phraseology';

/** How long a pilot takes to read back, in seconds. */
export const READBACK_DELAY_MIN_SECONDS = 1;
export const READBACK_DELAY_MAX_SECONDS = 3;

/** After this long without a readback the controller repeats itself. */
export const READBACK_TIMEOUT_SECONDS = 5;

/** Fraction of expected keywords that must appear for a match. */
export const READBACK_MATCH_THRESHOLD = 0.7;

/** A clearance awaiting its readback. */
export interface PendingReadback {
  readonly aircraftId: AircraftId;
  readonly callsign: string;
  readonly expectedText: string;
  readonly issuedAtSeconds: Seconds;
  /** When the pilot is expected to respond, in simulation seconds. */
  readonly responseDueAtSeconds: Seconds;
  /** Clearance type, for the "confirm cleared for X" prompt. */
  readonly clearanceType: Clearance['type'];
}

/** Outcome of processing a pilot response. */
export interface ReadbackResult {
  readonly correct: boolean;
  readonly note?: string;
}

/** What happened to a readback, for event emission. */
export type ReadbackOutcome =
  | { kind: 'CORRECT'; aircraftId: AircraftId; text: string }
  | { kind: 'INCORRECT'; aircraftId: AircraftId; received: string; expected: string }
  | {
      kind: 'TIMED_OUT';
      aircraftId: AircraftId;
      callsign: string;
      clearanceType: Clearance['type'];
    };

/** Readback simulator options. */
export interface ReadbackSimulatorOptions {
  readonly phrases: ReadbackPhrases;
  readonly random: SeededRandom;
}

/**
 * Tracks clearances awaiting readback and validates the pilot's response.
 *
 * The simulator is driven by simulation time, never wall-clock time, so behaviour is
 * identical regardless of frame rate or timescale.
 */
export class ReadbackSimulator {
  private readonly pending = new Map<AircraftId, PendingReadback>();

  private readonly phrases: ReadbackPhrases;
  private readonly random: SeededRandom;

  constructor(options: ReadbackSimulatorOptions) {
    this.phrases = options.phrases;
    this.random = options.random;
  }

  /** Number of clearances awaiting readback. */
  get pendingCount(): number {
    return this.pending.size;
  }

  /** The pending readback for an aircraft, if any. */
  getPending(aircraftId: AircraftId): PendingReadback | null {
    return this.pending.get(aircraftId) ?? null;
  }

  /** All pending readbacks. */
  getAllPending(): readonly PendingReadback[] {
    return [...this.pending.values()];
  }

  /** True when this aircraft has a clearance awaiting readback. */
  isAwaitingReadback(aircraftId: AircraftId): boolean {
    return this.pending.has(aircraftId);
  }

  /**
   * Register an expectation that the pilot will read back this clearance.
   *
   * Returns null when the clearance needs no readback in the MVP — only takeoff and
   * landing clearances do.
   */
  expectReadback(
    aircraftId: AircraftId,
    callsign: string,
    clearance: Clearance,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PendingReadback | null {
    const expectedText = expectedReadbackFor(clearance, callsign, runway, this.phrases);

    if (expectedText === null) return null;

    // Only one readback can be outstanding per aircraft. A second clearance issued
    // before the first is read back replaces it: the newer instruction is what the
    // pilot must confirm.
    const pending: PendingReadback = {
      aircraftId,
      callsign,
      expectedText,
      issuedAtSeconds: nowSeconds,
      responseDueAtSeconds: seconds(nowSeconds + this.randomResponseDelay()),
      clearanceType: clearance.type,
    };

    this.pending.set(aircraftId, pending);
    return pending;
  }

  /**
   * Process a pilot's readback.
   *
   * Returns an outcome describing what happened, so the caller can emit the right
   * event. An incorrect readback leaves the expectation in place: the pilot must get
   * it right eventually.
   */
  processResponse(
    aircraftId: AircraftId,
    receivedText: string,
    nowSeconds: Seconds,
  ): ReadbackResult {
    const pending = this.pending.get(aircraftId);

    // Nothing was expected, so any response is acceptable. This is not an error:
    // most instructions do not require a readback.
    if (!pending) {
      return { correct: true, note: 'No readback expected' };
    }

    if (fuzzyMatch(receivedText, pending.expectedText)) {
      this.pending.delete(aircraftId);
      void nowSeconds;
      return { correct: true };
    }

    // Incorrect: keep the expectation so the pilot can try again.
    return {
      correct: false,
      note: 'Readback incorrect or incomplete',
    };
  }

  /**
   * Evaluate timeouts against simulation time.
   *
   * Returns outcomes for every readback that has expired, and clears them. Called
   * once per tick by the engine rather than scheduled with timers.
   */
  checkTimeouts(nowSeconds: Seconds): readonly ReadbackOutcome[] {
    const expired: ReadbackOutcome[] = [];

    for (const [aircraftId, pending] of this.pending) {
      const elapsed = nowSeconds - pending.issuedAtSeconds;

      if (elapsed > READBACK_TIMEOUT_SECONDS) {
        expired.push({
          kind: 'TIMED_OUT',
          aircraftId,
          callsign: pending.callsign,
          clearanceType: pending.clearanceType,
        });
        this.pending.delete(aircraftId);
      }
    }

    return expired;
  }

  /** Whether a pilot response is due at this time. */
  isResponseDue(aircraftId: AircraftId, nowSeconds: Seconds): boolean {
    const pending = this.pending.get(aircraftId);
    if (!pending) return false;

    return nowSeconds >= pending.responseDueAtSeconds;
  }

  cancel(aircraftId: AircraftId): void {
    this.pending.delete(aircraftId);
  }

  /** Generate the readback text a correct pilot would say. */
  generateCorrectReadback(aircraftId: AircraftId): string | null {
    return this.pending.get(aircraftId)?.expectedText ?? null;
  }

  /** Clear all expectations, for a reset. */
  reset(): void {
    this.pending.clear();
  }

  /**
   * A realistic pilot response delay drawn from the seeded RNG.
   *
   * Using the simulation's RNG rather than Math.random keeps replays identical.
   */
  private randomResponseDelay(): number {
    return this.random.nextFloat(READBACK_DELAY_MIN_SECONDS, READBACK_DELAY_MAX_SECONDS);
  }
}

/**
 * Compare a received readback against the expected text.
 *
 * Matching is by keyword presence rather than exact equality: pilots paraphrase, and
 * rejecting "cleared for takeoff three four right" because it omitted the wind would
 * punish correct behaviour. The threshold requires most meaningful words to appear.
 */
export function fuzzyMatch(actual: string, expected: string): boolean {
  const normalize = (s: string): string => s.toLowerCase().replace(/[^\w\s]/g, '');

  const actualNorm = normalize(actual);
  const expectedNorm = normalize(expected);

  // Words of four characters or more carry meaning; short words like "to" and "for"
  // vary too much between speakers to be worth requiring.
  const keywords = expectedNorm.split(/\s+/).filter((w) => w.length > 3);

  if (keywords.length === 0) {
    // Nothing meaningful to compare; accept any non-empty response.
    return actualNorm.trim().length > 0;
  }

  const matchCount = keywords.filter((kw) => actualNorm.includes(kw)).length;

  return matchCount / keywords.length >= READBACK_MATCH_THRESHOLD;
}
