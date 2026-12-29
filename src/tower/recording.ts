import type { Day } from '../content/airports/rjoo';
import { read, save } from './interface';
import { days, orders, Tower, type Order, type Plane } from './operations';

/** Record decisions, never camera frames or mutable aircraft state. */
export interface Cue {
  at: number;
  flight: string;
  order: Order;
}
export interface Recording {
  version: 1;
  stage: number;
  until: number;
  finished: boolean;
  selected?: string;
  cues: Cue[];
}
export interface RadioTrack {
  order: (plane: Plane, order: Order) => void;
  update: () => void;
}

function recordingKey(stage: number, customDay?: Day): string {
  if (customDay?.customKey) return 'shift.custom.' + customDay.customKey;
  const seed = (customDay ?? days[stage])?.randomSeed;
  return 'shift.' + stage + (seed === undefined ? '' : '.' + seed);
}

export function replayTo(
  game: Tower,
  cues: readonly Cue[],
  cursor: number,
  target: number,
  radio?: RadioTrack,
): number {
  // Absolute timestamps avoid nudging a command across a phase boundary
  // when resuming a shift originally played with a different frame rate.
  function move(until: number): void {
    while (game.time < until && !game.finished) {
      game.advanceTo(radio ? Math.min(until, game.nextEvent()) : until);
      radio?.update();
    }
  }
  while (cursor < cues.length && cues[cursor]!.at <= target) {
    const cue = cues[cursor]!;
    move(cue.at);
    const p = game.planes.find((f) => f.id === cue.flight);
    if (!p || !game.command(p, cue.order)) throw new Error('Invalid recorded instruction');
    radio?.order(p, cue.order);
    radio?.update();
    cursor++;
  }
  move(target);
  return cursor;
}

export function loadRecording(stage: number, customDay?: Day): Recording | undefined {
  const raw = read(recordingKey(stage, customDay)) as Recording | null;
  const day = customDay ?? days[stage];
  if (
    !day ||
    !raw ||
    raw.version !== 1 ||
    raw.stage !== stage ||
    !Array.isArray(raw.cues) ||
    raw.cues.length > 256 ||
    !Number.isFinite(raw.until) ||
    raw.until < 0 ||
    raw.until > day.limit
  )
    return;
  const game = new Tower(day);
  let prev = 0;
  for (const c of raw.cues) {
    if (
      !c ||
      !Number.isFinite(c.at) ||
      c.at < prev ||
      c.at > raw.until ||
      typeof c.flight !== 'string' ||
      typeof c.order !== 'string' ||
      !Object.hasOwn(orders, c.order)
    )
      return;
    prev = c.at;
  }
  try {
    replayTo(game, raw.cues, 0, raw.until);
  } catch {
    // An older schedule can make an otherwise intact instruction obsolete.
    return;
  }
  if (game.time !== raw.until || game.finished !== raw.finished) return;
  return raw;
}

export function persist(recording: Recording, customDay?: Day): void {
  save(recordingKey(recording.stage, customDay), recording);
}

/** Start where a decision can still change the outcome. If the flight was
 * on time, show a short final or the end of the takeoff roll instead. */
export function reviewPoint(p: Plane, until: number): { at: number; label: string } {
  const mark = (at: number, label: string): { at: number; label: string } => ({
    at: Math.min(until, Math.max(p.release, at)),
    label,
  });
  if (p.missed >= 0) return mark(p.missed - 45, '復行前');
  if (!p.arriving && p.delay) return mark(p.eta - 90, '遅延前');
  if (p.arriving && p.eta <= until) return mark(p.eta - 23, '着陸');
  if (!p.arriving && p.phase === 'done') return mark(p.start - 32, '離陸');
  return mark(until - 90, '終了前');
}
