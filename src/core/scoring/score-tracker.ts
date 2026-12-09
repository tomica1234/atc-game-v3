/**
 * Score tracker: turns the engine's event stream into a running score.
 *
 * The tracker subscribes to simulation events and records what matters for scoring,
 * then produces a ScenarioScore on demand. Keeping this separate from the engine
 * means the engine stays a pure simulator and scoring can change without touching it.
 */

import type { AircraftId } from '../domain/aircraft-types';
import type { Seconds } from '../units/time';
import type { SimulationEvent } from '../engine/simulation-engine';
import {
  calculateSeparationPenalty,
  QUICK_CORRECTION_CREDIT,
  computeScenarioScore,
  type EfficiencyMetrics,
  type ScoredEvent,
  type ScenarioScore,
  type AircraftSchedule,
} from './scenario-score';

/** What the tracker has recorded so far. */
export interface TrackedState {
  readonly events: readonly ScoredEvent[];
  readonly schedules: Map<AircraftId, AircraftSchedule>;
  readonly efficiency: EfficiencyMetrics;
  readonly aircraftHandled: number;
  readonly departuresCompleted: number;
  readonly arrivalsCompleted: number;
}

/** Tracker options. */
export interface ScoreTrackerOptions {
  /** Called whenever a schedule is registered for an aircraft. */
  readonly onScheduleRegistered?: (schedule: AircraftSchedule) => void;
}

/**
 * Accumulates scoring state from simulation events.
 *
 * The tracker is deliberately passive: it observes and records, never mutates the
 * simulation. That keeps scoring auditable — every point traces back to an event.
 */
export class ScoreTracker {
  private readonly events: ScoredEvent[] = [];
  private readonly schedules = new Map<AircraftId, AircraftSchedule>();

  private aircraftHandled = 0;
  private departuresCompleted = 0;
  private arrivalsCompleted = 0;

  private totalHoldingSeconds = 0;
  private goArounds = 0;
  private routeDeviations = 0;

  /** One scored event per active loss-of-separation episode. */
  private readonly activeSeparation = new Map<string, number>();

  /** Incursions retain the existing per-aircraft/runway deduplication policy. */
  private readonly violationFirstSeen = new Map<string, Seconds>();

  private readonly onScheduleRegistered: ((schedule: AircraftSchedule) => void) | undefined;

  constructor(options: ScoreTrackerOptions = {}) {
    this.onScheduleRegistered = options.onScheduleRegistered;
  }

  /** Events recorded so far. */
  get recordedEvents(): readonly ScoredEvent[] {
    return [...this.events];
  }

  /** Schedules registered so far. */
  get registeredSchedules(): readonly AircraftSchedule[] {
    return [...this.schedules.values()];
  }

  /** Current efficiency metrics. */
  get efficiency(): EfficiencyMetrics {
    return {
      totalHoldingSeconds: this.totalHoldingSeconds,
      goArounds: this.goArounds,
      routeDeviations: this.routeDeviations,
    };
  }

  /** Number of aircraft handled so far. */
  get handledCount(): number {
    return this.aircraftHandled;
  }

  /** Register an aircraft's schedule so punctuality can be measured. */
  registerSchedule(schedule: AircraftSchedule): void {
    this.schedules.set(schedule.aircraftId, schedule);
    this.aircraftHandled++;
    this.onScheduleRegistered?.(schedule);
  }

  /** Update a schedule with an actual departure time. */
  recordDeparture(aircraftId: AircraftId, atSeconds: Seconds): void {
    const existing = this.schedules.get(aircraftId);
    if (!existing) return;

    this.schedules.set(aircraftId, { ...existing, actualDeparture: atSeconds });
    this.departuresCompleted++;
  }

  /** Update a schedule with an actual arrival time. */
  recordArrival(aircraftId: AircraftId, atSeconds: Seconds): void {
    const existing = this.schedules.get(aircraftId);
    if (!existing) return;

    this.schedules.set(aircraftId, { ...existing, actualArrival: atSeconds });
    this.arrivalsCompleted++;
  }

  /** Add holding time for an aircraft. */
  addHoldingTime(seconds: number): void {
    this.totalHoldingSeconds += Math.max(0, seconds);
  }

  /** Record a go-around. */
  recordGoAround(aircraftId: AircraftId, atSeconds: Seconds): void {
    this.goArounds++;
    this.events.push({
      atSeconds,
      type: 'GO_AROUND',
      aircraftId,
      points: 0,
      description: 'Go-around issued',
    });
  }

  /** Record a route deviation. */
  recordRouteDeviation(aircraftId: AircraftId, atSeconds: Seconds): void {
    this.routeDeviations++;
    this.events.push({
      atSeconds,
      type: 'EFFICIENCY_BONUS',
      aircraftId,
      points: 0,
      description: 'Route deviation',
    });
  }

  /**
   * Feed one simulation event into the tracker.
   *
   * Returns true when the event affected the score, so callers can tell whether a
   * tick changed anything.
   */
  ingest(event: SimulationEvent): boolean {
    switch (event.type) {
      case 'SEPARATION_VIOLATION': {
        const key = pairKey(event.aircraft1, event.aircraft2);
        const points = calculateSeparationPenalty(
          event.lateralDistanceNM,
          event.verticalDistanceFT,
        );
        const existingIndex = this.activeSeparation.get(key);
        const description = `Separation violation (${event.lateralDistanceNM.toFixed(1)} NM, ${Math.round(event.verticalDistanceFT)} ft)`;

        if (existingIndex !== undefined) {
          const existing = this.events[existingIndex]!;
          // Keep the worst observed penalty during the same episode.
          if (points < existing.points) {
            this.events[existingIndex] = { ...existing, points, description };
            return true;
          }
          return false;
        }

        this.activeSeparation.set(key, this.events.length);
        this.events.push({
          atSeconds: event.atSeconds,
          type: 'SEPARATION_VIOLATION',
          aircraftId: event.aircraft1,
          points,
          description,
        });
        return true;
      }

      case 'RUNWAY_CONFLICT': {
        if (event.conflictType !== 'UNAUTHORIZED_RUNWAY_ENTRY') return false;

        // The runway controller re-reports an incursion every tick the aircraft sits on the
        // surface, so this needs the same pair-key dedupe as separation violations. Without it a
        // single taxi crossing produced thousands of -200 events and the safety component floored
        // at zero no matter how well the shift went. One event per aircraft per runway; a new
        // incursion by the same aircraft on a different runway counts separately.
        const key = `${event.aircraft1}:${event.runway}`;

        if (this.violationFirstSeen.has(key)) return true;
        this.violationFirstSeen.set(key, event.atSeconds);

        this.events.push({
          atSeconds: event.atSeconds,
          type: 'RUNWAY_INCURSION',
          aircraftId: event.aircraft1,
          points: -200,
          description: `Runway incursion on ${event.runway}`,
        });
        return true;
      }

      case 'AIRCRAFT_PHASE_CHANGED': {
        // Departure and arrival completion are what punctuality measures.
        if (event.to === 'INITIAL_CLIMB') {
          this.recordDeparture(event.aircraftId, event.atSeconds);
        } else if (event.to === 'AT_GATE_COMPLETED') {
          this.recordArrival(event.aircraftId, event.atSeconds);
        }
        return false;
      }

      default:
        return false;
    }
  }

  /**
   * Close episodes missing from a completed separation scan. Skipped scans must
   * never call this method: an empty skipped scan does not prove separation.
   */
  reconcileSeparationScan(
    violations: readonly { aircraft1: AircraftId; aircraft2: AircraftId }[],
    now: Seconds,
  ): void {
    const present = new Set(violations.map((v) => pairKey(v.aircraft1, v.aircraft2)));
    for (const [key, index] of this.activeSeparation) {
      if (present.has(key)) continue;
      const event = this.events[index]!;
      if (now - event.atSeconds < 30) {
        this.events[index] = { ...event, points: event.points + QUICK_CORRECTION_CREDIT };
      }
      this.activeSeparation.delete(key);
    }
  }

  /** Produce the current score. */
  score(): ScenarioScore {
    return computeScenarioScore({
      events: this.events,
      schedules: [...this.schedules.values()],
      efficiency: this.efficiency,
      aircraftHandled: this.aircraftHandled,
      departuresCompleted: this.departuresCompleted,
      arrivalsCompleted: this.arrivalsCompleted,
    });
  }

  /** Clear all recorded state. */
  reset(): void {
    this.events.length = 0;
    this.schedules.clear();
    this.violationFirstSeen.clear();
    this.activeSeparation.clear();

    this.aircraftHandled = 0;
    this.departuresCompleted = 0;
    this.arrivalsCompleted = 0;

    this.totalHoldingSeconds = 0;
    this.goArounds = 0;
    this.routeDeviations = 0;
  }
}

/** An order-independent key for an aircraft pair. */
function pairKey(a: AircraftId, b: AircraftId): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}
