/**
 * Radio messages and their delivery queue.
 *
 * A message is a value object: immutable, tagged with simulation time, and carrying
 * everything a UI needs to render it without consulting the engine again.
 *
 * The queue orders by priority but preserves FIFO within a priority band, so an
 * emergency jumps ahead while two normal requests stay in the order they arrived.
 */

import type { AircraftId, ControlSection } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';

/** What kind of radio traffic this is. */
export type RadioMessageType =
  | 'CONTROLLER_INSTRUCTION'
  | 'PILOT_REQUEST'
  | 'PILOT_READBACK'
  | 'PILOT_REPORT'
  | 'INTERNAL_COORDINATION'
  | 'AUTOMATED_ANNOUNCEMENT';

/** How urgently a message needs attention. */
export type RadioPriority = 'NORMAL' | 'URGENT' | 'EMERGENCY';

/** One radio transmission. */
export interface RadioMessage {
  readonly id: string;
  /** Simulation time the message was created. */
  readonly atSeconds: Seconds;

  readonly type: RadioMessageType;

  /** Callsign or position name of the sender. */
  readonly from: string;
  /** Callsign or position name of the intended recipient. */
  readonly to: string;

  /**
   * The control section this message belongs to, for per-section radio filtering.
   * Derived from the recipient's position name when the message is built; absent
   * for messages that do not belong to a single sector (system broadcasts).
   */
  readonly section?: ControlSection;

  /** Message content in English phraseology. */
  readonly text: string;
  /** Japanese translation, for UI help. */
  readonly textJa?: string;

  readonly priority: RadioPriority;

  /** Related aircraft, when the message concerns one. */
  readonly aircraftId?: AircraftId;

  /** Has the player acknowledged this message? */
  readonly acknowledged: boolean;
}

export function isPilotTransmission(message: RadioMessage): boolean {
  return (
    message.type === 'PILOT_REQUEST' ||
    message.type === 'PILOT_READBACK' ||
    message.type === 'PILOT_REPORT'
  );
}

/** A message with mutable acknowledgement state, held in the log. */
export interface LoggedMessage {
  readonly message: RadioMessage;
  acknowledged: boolean;
}

/** Numeric rank used for ordering. Higher means more urgent. */
const PRIORITY_RANK: Record<RadioPriority, number> = {
  NORMAL: 0,
  URGENT: 1,
  EMERGENCY: 2,
};

/**
 * Priority-ordered queue of outgoing messages.
 *
 * Ordering rule: emergency first, then urgent, then normal — and within a band, the
 * earliest-arrived message goes first. The spec's sketch inserted urgent messages
 * before the first normal one, which breaks when several urgents are queued: each
 * would land ahead of the previous. Sorting by (priority desc, time asc) instead
 * gives stable, predictable ordering at any queue depth.
 */
export class RadioMessageQueue {
  private readonly pending: RadioMessage[] = [];

  /** Number of messages awaiting delivery. */
  get pendingCount(): number {
    return this.pending.length;
  }

  /** True when nothing is waiting. */
  get isEmpty(): boolean {
    return this.pending.length === 0;
  }

  /** Add a message, placing it according to priority. */
  enqueue(message: RadioMessage): void {
    this.pending.push(message);
    // Keep the array ordered so dequeue is a simple shift. Insertion sort on a
    // queue that rarely exceeds a handful of items is cheaper than a heap here.
    this.sortByPriority();
  }

  /** Remove and return the highest-priority message, or null when empty. */
  dequeue(): RadioMessage | null {
    return this.pending.shift() ?? null;
  }

  /** Peek without removing. */
  peek(): RadioMessage | null {
    return this.pending[0] ?? null;
  }

  /** All pending messages in delivery order, without removing them. */
  getPending(): readonly RadioMessage[] {
    return [...this.pending];
  }

  /** Remove every pending message. */
  clear(): void {
    this.pending.length = 0;
  }

  /** Order by priority descending, then arrival time ascending. */
  private sortByPriority(): void {
    this.pending.sort((a, b) => {
      const rankDiff = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
      if (rankDiff !== 0) return rankDiff;

      // Stable sort preserves transmission order for events in the same tick.
      return a.atSeconds - b.atSeconds;
    });
  }
}

/** Counter for generating deterministic message ids. */
export class MessageIdGenerator {
  private next = 1;

  /** Produce the next id. Deterministic, so replays match. */
  take(): string {
    const id = `MSG_${this.next}`;
    this.next++;
    return id;
  }

  /** Reset the counter, for a fresh scenario. */
  reset(): void {
    this.next = 1;
  }
}

/** Options for building a message. */
export interface MessageDraft {
  readonly type: RadioMessageType;
  readonly from: string;
  readonly to: string;
  readonly text: string;
  readonly atSeconds: Seconds;
  readonly priority?: RadioPriority;
  readonly textJa?: string;
  readonly aircraftId?: AircraftId;
  /** Control section this message belongs to, for per-sector filtering. */
  readonly section?: ControlSection;
}

/**
 * Build a RadioMessage from a draft.
 *
 * Centralised so that optional fields are omitted rather than set to undefined,
 * which matters under exactOptionalPropertyTypes and keeps snapshots clean.
 */
export function buildMessage(id: string, draft: MessageDraft): RadioMessage {
  const message: RadioMessage = {
    id,
    atSeconds: draft.atSeconds,
    type: draft.type,
    from: draft.from,
    to: draft.to,
    text: draft.text,
    priority: draft.priority ?? 'NORMAL',
    acknowledged: false,
  };

  // Attach optionals only when present.
  if (draft.section !== undefined) {
    (message as { section?: ControlSection }).section = draft.section;
  }
  if (draft.textJa !== undefined) {
    (message as { textJa?: string }).textJa = draft.textJa;
  }
  if (draft.aircraftId !== undefined) {
    (message as { aircraftId?: AircraftId }).aircraftId = draft.aircraftId;
  }

  return message;
}
