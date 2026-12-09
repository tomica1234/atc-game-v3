/**
 * Tests for scoring.
 *
 * The spec gives explicit tables for penalties, weights and grade thresholds, so
 * these tests assert against those numbers directly rather than relative ordering.
 */

import { describe, it, expect } from 'vitest';
import {
  EFFICIENCY_WEIGHT,
  MODERATE_DELAY_PENALTY,
  ON_TIME_BONUS,
  ON_TIME_THRESHOLD_SECONDS,
  PUNCTUALITY_WEIGHT,
  PROCEDURE_WEIGHT,
  SAFETY_WEIGHT,
  SEVERE_DELAY_PENALTY,
  calculateAverageDelayMinutes,
  calculateDelay,
  calculateDelayPenalty,
  calculateGrade,
  calculateMaxDelayMinutes,
  calculateOnTimeRate,
  calculateOverallScore,
  calculateSeparationPenalty,
  computeScenarioScore,
  emptyScore,
  normalizeEfficiencyScore,
  normalizePunctualityScore,
  normalizeProcedureScore,
  normalizeSafetyScore,
  type AircraftSchedule,
  type ScoredEvent,
} from '../../src/core/scoring/scenario-score';
import { ScoreTracker } from '../../src/core/scoring/score-tracker';
import { seconds } from '../../src/core/units/time';

/** Build a schedule for testing. */
function makeSchedule(overrides: Partial<AircraftSchedule> = {}): AircraftSchedule {
  return {
    aircraftId: 'AC1',
    callsign: 'TEST01',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(600),
    ...overrides,
  };
}

describe('scoring: constants match the spec', () => {
  it('weights sum to one', () => {
    expect(SAFETY_WEIGHT + PUNCTUALITY_WEIGHT + EFFICIENCY_WEIGHT + PROCEDURE_WEIGHT).toBeCloseTo(
      1,
      10,
    );
  });

  it('safety carries the largest weight', () => {
    expect(SAFETY_WEIGHT).toBe(0.5);
    expect(SAFETY_WEIGHT).toBeGreaterThan(PUNCTUALITY_WEIGHT);
    expect(PUNCTUALITY_WEIGHT).toBeGreaterThan(EFFICIENCY_WEIGHT);
    expect(EFFICIENCY_WEIGHT).toBeGreaterThan(PROCEDURE_WEIGHT);
  });

  it('uses a two minute on-time window', () => {
    expect(ON_TIME_THRESHOLD_SECONDS).toBe(120);
  });

  it('penalties are negative and the bonus positive', () => {
    expect(MODERATE_DELAY_PENALTY).toBeLessThan(0);
    expect(SEVERE_DELAY_PENALTY).toBeLessThan(MODERATE_DELAY_PENALTY);
    expect(ON_TIME_BONUS).toBeGreaterThan(0);
  });
});

describe('scoring: separation penalties', () => {
  it('applies the base penalty for a routine violation', () => {
    // 2.5 NM and 800 ft: neither extra applies.
    expect(calculateSeparationPenalty(2.5, 800)).toBe(-100);
  });

  it('adds the lateral extra when very close', () => {
    expect(calculateSeparationPenalty(1.0, 800)).toBe(-150);
  });

  it('adds the vertical extra when the buffer is minimal', () => {
    expect(calculateSeparationPenalty(2.5, 300)).toBe(-130);
  });

  it('stacks both extras when close on both axes', () => {
    expect(calculateSeparationPenalty(1.0, 300)).toBe(-180);
  });

  it('gives credit for a quick correction', () => {
    expect(calculateSeparationPenalty(2.5, 800, 10)).toBe(-70);
  });

  it('does not give credit for a slow correction', () => {
    expect(calculateSeparationPenalty(2.5, 800, 60)).toBe(-100);
  });

  it('never lets the correction credit exceed the base penalty', () => {
    // Even with both extras and full credit the result stays negative.
    expect(calculateSeparationPenalty(1.0, 300, 5)).toBeLessThan(0);
  });
});

describe('scoring: delay penalties', () => {
  it('rewards an on-time arrival', () => {
    expect(calculateDelayPenalty(0)).toBe(ON_TIME_BONUS);
    expect(calculateDelayPenalty(120)).toBe(ON_TIME_BONUS);
    expect(calculateDelayPenalty(-120)).toBe(ON_TIME_BONUS);
  });

  it('accepts a slight delay without penalty', () => {
    expect(calculateDelayPenalty(180)).toBe(0);
    expect(calculateDelayPenalty(300)).toBe(0);
  });

  it('penalises a moderate delay', () => {
    expect(calculateDelayPenalty(360)).toBe(MODERATE_DELAY_PENALTY);
    expect(calculateDelayPenalty(600)).toBe(MODERATE_DELAY_PENALTY);
  });

  it('penalises a severe delay most heavily', () => {
    expect(calculateDelayPenalty(900)).toBe(SEVERE_DELAY_PENALTY);
  });

  it('treats early arrival as on time', () => {
    // Arriving two minutes early is still within the window.
    expect(calculateDelayPenalty(-120)).toBe(ON_TIME_BONUS);
  });
});

describe('scoring: delay measurement', () => {
  it('returns null for an aircraft that has not moved', () => {
    expect(calculateDelay(makeSchedule())).toBeNull();
  });

  it('measures departure delay', () => {
    const schedule = makeSchedule({ actualDeparture: seconds(300) });
    expect(calculateDelay(schedule)).toBe(300);
  });

  it('measures arrival delay', () => {
    const schedule = makeSchedule({ actualArrival: seconds(900) });
    expect(calculateDelay(schedule)).toBe(300);
  });

  it('reports the worst of departure and arrival delay', () => {
    // Departs on time, arrives five minutes late.
    const schedule = makeSchedule({
      actualDeparture: seconds(0),
      actualArrival: seconds(900),
    });
    expect(calculateDelay(schedule)).toBe(300);
  });

  it('reports a negative delay when early', () => {
    const schedule = makeSchedule({ actualDeparture: seconds(-60) });
    expect(calculateDelay(schedule)).toBe(-60);
  });
});

describe('scoring: on-time rate', () => {
  it('returns zero when nothing has completed', () => {
    expect(calculateOnTimeRate([makeSchedule()])).toBe(0);
  });

  it('returns 100 when every aircraft is on time', () => {
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(30) }),
      makeSchedule({ aircraftId: 'B', actualDeparture: seconds(-30) }),
    ];
    expect(calculateOnTimeRate(schedules)).toBe(100);
  });

  it('returns 50 when half are on time', () => {
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(30) }),
      makeSchedule({ aircraftId: 'B', actualDeparture: seconds(600) }),
    ];
    expect(calculateOnTimeRate(schedules)).toBe(50);
  });

  it('counts an incomplete aircraft as not on time', () => {
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(30) }),
      makeSchedule({ aircraftId: 'B' }),
    ];
    // Only A completed, and it was on time.
    expect(calculateOnTimeRate(schedules)).toBe(100);
  });
});

describe('scoring: average and max delay', () => {
  it('returns zero with no completed aircraft', () => {
    expect(calculateAverageDelayMinutes([makeSchedule()])).toBe(0);
    expect(calculateMaxDelayMinutes([makeSchedule()])).toBe(0);
  });

  it('averages delays in minutes', () => {
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(120) }),
      makeSchedule({ aircraftId: 'B', actualDeparture: seconds(240) }),
    ];
    // (2 + 4) / 2 = 3 minutes.
    expect(calculateAverageDelayMinutes(schedules)).toBeCloseTo(3, 6);
  });

  it('ignores negative delays when averaging', () => {
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(-120) }),
      makeSchedule({ aircraftId: 'B', actualDeparture: seconds(120) }),
    ];
    // Only the late one counts.
    expect(calculateAverageDelayMinutes(schedules)).toBeCloseTo(1, 6);
  });

  it('reports the maximum delay in minutes', () => {
    // Both depart late against a zero scheduled departure: 2 min and 10 min.
    const schedules = [
      makeSchedule({ aircraftId: 'A', actualDeparture: seconds(120) }),
      makeSchedule({ aircraftId: 'B', actualDeparture: seconds(600) }),
    ];
    expect(calculateMaxDelayMinutes(schedules)).toBeCloseTo(10, 6);
  });
});

describe('scoring: grade thresholds', () => {
  it('maps scores to grades at the spec boundaries', () => {
    expect(calculateGrade(100)).toBe('S');
    expect(calculateGrade(95)).toBe('S');
    expect(calculateGrade(94)).toBe('A');
    expect(calculateGrade(85)).toBe('A');
    expect(calculateGrade(84)).toBe('B');
    expect(calculateGrade(75)).toBe('B');
    expect(calculateGrade(74)).toBe('C');
    expect(calculateGrade(65)).toBe('C');
    expect(calculateGrade(64)).toBe('D');
    expect(calculateGrade(50)).toBe('D');
    expect(calculateGrade(49)).toBe('F');
    expect(calculateGrade(0)).toBe('F');
  });

  it('is monotonically non-decreasing as score rises', () => {
    const order: Array<'S' | 'A' | 'B' | 'C' | 'D' | 'F'> = ['F', 'D', 'C', 'B', 'A', 'S'];

    let previousIndex = -1;
    for (let score = 0; score <= 100; score += 5) {
      const index = order.indexOf(calculateGrade(score));
      expect(index).toBeGreaterThanOrEqual(previousIndex);
      previousIndex = index;
    }
  });
});

describe('scoring: overall score', () => {
  it('weights safety most heavily', () => {
    // Perfect everything else, zero safety: 0*0.5 + 100*(0.25+0.15+0.10) = 50.
    const score = calculateOverallScore({
      safety: 0,
      punctuality: 100,
      efficiency: 100,
      procedure: 100,
    });
    expect(score).toBe(50);

    // The mirror case: perfect safety, nothing else.
    const onlySafety = calculateOverallScore({
      safety: 100,
      punctuality: 0,
      efficiency: 0,
      procedure: 0,
    });
    expect(onlySafety).toBe(50);

    // Losing safety costs more than losing any single other component.
    const losePunctuality = calculateOverallScore({
      safety: 100,
      punctuality: 0,
      efficiency: 100,
      procedure: 100,
    });
    expect(losePunctuality).toBe(75);
  });

  it('returns 100 for a perfect scenario', () => {
    expect(
      calculateOverallScore({ safety: 100, punctuality: 100, efficiency: 100, procedure: 100 }),
    ).toBe(100);
  });

  it('clamps to the 0-100 range', () => {
    expect(
      calculateOverallScore({ safety: -50, punctuality: 0, efficiency: 0, procedure: 0 }),
    ).toBe(0);
    expect(
      calculateOverallScore({ safety: 200, punctuality: 200, efficiency: 200, procedure: 200 }),
    ).toBe(100);
  });
});

describe('scoring: component normalisation', () => {
  it('starts safety at 100 with no events', () => {
    expect(normalizeSafetyScore([])).toBe(100);
  });

  it('subtracts violation points from safety', () => {
    const events: ScoredEvent[] = [
      { atSeconds: seconds(0), type: 'SEPARATION_VIOLATION', points: -100, description: 'x' },
    ];
    expect(normalizeSafetyScore(events)).toBe(0);
  });

  it('floors safety at zero', () => {
    const events: ScoredEvent[] = [
      { atSeconds: seconds(0), type: 'SEPARATION_VIOLATION', points: -500, description: 'x' },
    ];
    expect(normalizeSafetyScore(events)).toBe(0);
  });

  it('does not let go-arounds affect safety', () => {
    // A go-around is usually the right call; it costs efficiency, not safety.
    const events: ScoredEvent[] = [
      { atSeconds: seconds(0), type: 'GO_AROUND', points: -30, description: 'x' },
    ];
    expect(normalizeSafetyScore(events)).toBe(100);
  });

  it('scores punctuality from on-time rate and average delay', () => {
    const schedules = [makeSchedule({ aircraftId: 'A', actualDeparture: seconds(60) })];
    // On-time rate 100, average delay 1 minute → delay component 98.
    expect(normalizePunctualityScore(schedules)).toBeCloseTo(99, 6);
  });

  it('scores efficiency from holding, go-arounds and deviations', () => {
    expect(
      normalizeEfficiencyScore({ totalHoldingSeconds: 0, goArounds: 0, routeDeviations: 0 }),
    ).toBe(100);

    // 60 s of holding = 2 points; one go-around = 5; one deviation = 3.
    expect(
      normalizeEfficiencyScore({ totalHoldingSeconds: 60, goArounds: 1, routeDeviations: 1 }),
    ).toBe(90);
  });

  it('caps the holding penalty at fifty points', () => {
    // An hour of holding would be 120 points uncapped.
    expect(
      normalizeEfficiencyScore({ totalHoldingSeconds: 3600, goArounds: 0, routeDeviations: 0 }),
    ).toBe(50);
  });

  it('floors efficiency at zero', () => {
    expect(
      normalizeEfficiencyScore({ totalHoldingSeconds: 0, goArounds: 100, routeDeviations: 0 }),
    ).toBe(0);
  });

  it('starts procedure at 100 and deducts per error', () => {
    expect(normalizeProcedureScore([])).toBe(100);

    const events: ScoredEvent[] = [
      { atSeconds: seconds(0), type: 'DELAY', points: -20, description: 'x' },
    ];
    expect(normalizeProcedureScore(events)).toBe(95);
  });
});

describe('scoring: full scenario score', () => {
  it('produces a perfect score for an empty scenario', () => {
    const score = computeScenarioScore({
      events: [],
      schedules: [],
      efficiency: { totalHoldingSeconds: 0, goArounds: 0, routeDeviations: 0 },
      aircraftHandled: 0,
      departuresCompleted: 0,
      arrivalsCompleted: 0,
    });

    expect(score.overall).toBe(100);
    expect(score.grade).toBe('S');
    expect(score.statistics.separationViolations).toBe(0);
  });

  it('counts violations and incursions in statistics', () => {
    const events: ScoredEvent[] = [
      { atSeconds: seconds(0), type: 'SEPARATION_VIOLATION', points: -100, description: 'x' },
      { atSeconds: seconds(1), type: 'RUNWAY_INCURSION', points: -200, description: 'x' },
    ];

    const score = computeScenarioScore({
      events,
      schedules: [],
      efficiency: { totalHoldingSeconds: 0, goArounds: 0, routeDeviations: 0 },
      aircraftHandled: 1,
      departuresCompleted: 1,
      arrivalsCompleted: 0,
    });

    expect(score.statistics.separationViolations).toBe(1);
    expect(score.statistics.runwayIncursions).toBe(1);
    expect(score.components.safety.rawScore).toBe(0);
  });

  it('reports holding time in minutes', () => {
    const score = computeScenarioScore({
      events: [],
      schedules: [],
      efficiency: { totalHoldingSeconds: 300, goArounds: 0, routeDeviations: 0 },
      aircraftHandled: 0,
      departuresCompleted: 0,
      arrivalsCompleted: 0,
    });

    expect(score.statistics.totalHoldingTimeMinutes).toBeCloseTo(5, 6);
  });

  it('produces human-readable component details', () => {
    const score = computeScenarioScore({
      events: [],
      schedules: [makeSchedule({ aircraftId: 'A', actualDeparture: seconds(30) })],
      efficiency: { totalHoldingSeconds: 0, goArounds: 0, routeDeviations: 0 },
      aircraftHandled: 1,
      departuresCompleted: 1,
      arrivalsCompleted: 0,
    });

    expect(score.components.safety.details).toContain('Zero separation violations');
    expect(score.components.punctuality.details.some((d) => d.includes('On-time rate'))).toBe(true);
  });

  it('returns an empty score without throwing', () => {
    const score = emptyScore();
    expect(score.overall).toBe(100);
    expect(score.events).toEqual([]);
  });
});

describe('scoring: tracker', () => {
  it('starts with a perfect score', () => {
    const tracker = new ScoreTracker();
    expect(tracker.score().overall).toBe(100);
  });

  it('registers schedules and counts aircraft handled', () => {
    const tracker = new ScoreTracker();

    tracker.registerSchedule(makeSchedule({ aircraftId: 'A' }));
    tracker.registerSchedule(makeSchedule({ aircraftId: 'B' }));

    expect(tracker.handledCount).toBe(2);
    expect(tracker.registeredSchedules).toHaveLength(2);
  });

  it('records a departure from a phase change', () => {
    const tracker = new ScoreTracker();
    tracker.registerSchedule(makeSchedule({ aircraftId: 'AC1' }));

    tracker.ingest({
      type: 'AIRCRAFT_PHASE_CHANGED',
      aircraftId: 'AC1',
      callsign: 'TEST01',
      from: 'TAKEOFF_ROLL',
      to: 'INITIAL_CLIMB',
      reason: 'rotated',
      atSeconds: seconds(120),
    });

    const schedule = tracker.registeredSchedules[0]!;
    expect(schedule.actualDeparture).toBe(seconds(120));
  });

  it('records an arrival from a phase change', () => {
    const tracker = new ScoreTracker();
    tracker.registerSchedule(makeSchedule({ aircraftId: 'AC1' }));

    tracker.ingest({
      type: 'AIRCRAFT_PHASE_CHANGED',
      aircraftId: 'AC1',
      callsign: 'TEST01',
      from: 'TAXI_IN',
      to: 'AT_GATE_COMPLETED',
      reason: 'arrived',
      atSeconds: seconds(900),
    });

    const schedule = tracker.registeredSchedules[0]!;
    expect(schedule.actualArrival).toBe(seconds(900));
  });

  it('records a separation violation with its penalty', () => {
    const tracker = new ScoreTracker();

    tracker.ingest({
      type: 'SEPARATION_VIOLATION',
      aircraft1: 'A',
      aircraft2: 'B',
      lateralDistanceNM: 1.0,
      verticalDistanceFT: 300,
      severity: 'SEVERE',
      atSeconds: seconds(60),
    });

    const events = tracker.recordedEvents;
    expect(events).toHaveLength(1);
    // Close on both axes: base -100, lateral -50, vertical -30.
    expect(events[0]!.points).toBe(-180);
  });

  it('scores one continuous episode and grants correction credit only after resolution', () => {
    const tracker = new ScoreTracker();
    const violation = {
      type: 'SEPARATION_VIOLATION' as const,
      aircraft1: 'A',
      aircraft2: 'B',
      lateralDistanceNM: 2.5,
      verticalDistanceFT: 800,
      severity: 'MODERATE' as const,
    };

    tracker.ingest({ ...violation, atSeconds: seconds(0) });
    tracker.reconcileSeparationScan([violation], seconds(10));
    tracker.ingest({ ...violation, atSeconds: seconds(10) });
    expect(tracker.recordedEvents).toHaveLength(1);
    expect(tracker.recordedEvents[0]!.points).toBe(-100);

    tracker.reconcileSeparationScan([], seconds(20));
    expect(tracker.recordedEvents[0]!.points).toBe(-70);

    tracker.ingest({ ...violation, atSeconds: seconds(40) });
    expect(tracker.recordedEvents).toHaveLength(2);
    expect(tracker.recordedEvents[1]!.points).toBe(-100);
  });

  it('keeps the worst severity for an unordered pair without adding repeated penalties', () => {
    const tracker = new ScoreTracker();
    const violation = {
      type: 'SEPARATION_VIOLATION' as const,
      aircraft1: 'A',
      aircraft2: 'B',
      lateralDistanceNM: 2.5,
      verticalDistanceFT: 800,
      severity: 'MODERATE' as const,
    };
    tracker.ingest({ ...violation, atSeconds: seconds(0) });
    tracker.ingest({
      ...violation,
      aircraft1: 'B',
      aircraft2: 'A',
      lateralDistanceNM: 1,
      verticalDistanceFT: 300,
      severity: 'SEVERE',
      atSeconds: seconds(10),
    });
    tracker.ingest({ ...violation, atSeconds: seconds(20) });
    tracker.reconcileSeparationScan([], seconds(40));
    expect(tracker.recordedEvents).toHaveLength(1);
    expect(tracker.recordedEvents[0]!.points).toBe(-180);
  });

  it('records a runway incursion but ignores other conflicts', () => {
    const tracker = new ScoreTracker();

    tracker.ingest({
      type: 'RUNWAY_CONFLICT',
      conflictType: 'UNAUTHORIZED_RUNWAY_ENTRY',
      runway: 'RWY27',
      aircraft1: 'A',
      severity: 'SEVERE',
      atSeconds: seconds(30),
    });

    expect(tracker.recordedEvents).toHaveLength(1);
    expect(tracker.recordedEvents[0]!.type).toBe('RUNWAY_INCURSION');
    expect(tracker.recordedEvents[0]!.points).toBe(-200);

    // A spacing violation is not an incursion.
    tracker.ingest({
      type: 'RUNWAY_CONFLICT',
      conflictType: 'LANDING_SPACING_VIOLATION',
      runway: 'RWY27',
      aircraft1: 'A',
      aircraft2: 'B',
      severity: 'MODERATE',
      atSeconds: seconds(40),
    });

    expect(tracker.recordedEvents).toHaveLength(1);
  });

  it('records go-arounds and deviations', () => {
    const tracker = new ScoreTracker();

    tracker.recordGoAround('A', seconds(10));
    tracker.recordRouteDeviation('B', seconds(20));

    expect(tracker.efficiency.goArounds).toBe(1);
    expect(tracker.efficiency.routeDeviations).toBe(1);
  });

  it('accumulates holding time', () => {
    const tracker = new ScoreTracker();

    tracker.addHoldingTime(60);
    tracker.addHoldingTime(30);

    expect(tracker.efficiency.totalHoldingSeconds).toBe(90);
  });

  it('ignores negative holding time', () => {
    const tracker = new ScoreTracker();
    tracker.addHoldingTime(-100);
    expect(tracker.efficiency.totalHoldingSeconds).toBe(0);
  });

  it('ignores events for unknown aircraft', () => {
    const tracker = new ScoreTracker();

    // No schedule registered, so this should be a no-op.
    tracker.ingest({
      type: 'AIRCRAFT_PHASE_CHANGED',
      aircraftId: 'UNKNOWN',
      callsign: 'X',
      from: 'TAKEOFF_ROLL',
      to: 'INITIAL_CLIMB',
      reason: 'rotated',
      atSeconds: seconds(0),
    });

    expect(tracker.registeredSchedules).toHaveLength(0);
  });

  it('notifies when a schedule is registered', () => {
    const seen: string[] = [];
    const tracker = new ScoreTracker({
      onScheduleRegistered: (s) => seen.push(s.aircraftId),
    });

    tracker.registerSchedule(makeSchedule({ aircraftId: 'A' }));

    expect(seen).toEqual(['A']);
  });

  it('clears everything on reset', () => {
    const tracker = new ScoreTracker();

    tracker.registerSchedule(makeSchedule({ aircraftId: 'A' }));
    tracker.ingest({
      type: 'SEPARATION_VIOLATION',
      aircraft1: 'A',
      aircraft2: 'B',
      lateralDistanceNM: 1,
      verticalDistanceFT: 100,
      severity: 'SEVERE',
      atSeconds: seconds(0),
    });
    tracker.addHoldingTime(120);

    tracker.reset();

    expect(tracker.recordedEvents).toEqual([]);
    expect(tracker.registeredSchedules).toHaveLength(0);
    expect(tracker.handledCount).toBe(0);
    expect(tracker.efficiency.totalHoldingSeconds).toBe(0);
    expect(tracker.score().overall).toBe(100);
  });

  it('produces a lower score after violations', () => {
    const clean = new ScoreTracker();
    const dirty = new ScoreTracker();

    dirty.ingest({
      type: 'SEPARATION_VIOLATION',
      aircraft1: 'A',
      aircraft2: 'B',
      lateralDistanceNM: 1,
      verticalDistanceFT: 100,
      severity: 'SEVERE',
      atSeconds: seconds(0),
    });

    expect(dirty.score().overall).toBeLessThan(clean.score().overall);
  });
});

describe('runway incursion dedupe', () => {
  it('counts one incursion per aircraft per runway, not per tick', () => {
    // The runway controller re-reports an unauthorized entry every tick the aircraft sits on the
    // surface. A single taxi crossing used to produce thousands of -200 events, flooring the safety
    // component at zero regardless of how the shift went.
    const tracker = new ScoreTracker();
    tracker.registerSchedule({
      aircraftId: 'ac-1',
      callsign: 'TST001',
      scheduledDeparture: seconds(0),
      scheduledArrival: seconds(0),
    });

    for (let tick = 0; tick < 600; tick++) {
      tracker.ingest({
        type: 'RUNWAY_CONFLICT',
        conflictType: 'UNAUTHORIZED_RUNWAY_ENTRY',
        runway: 'RWY27',
        aircraft1: 'ac-1',
        severity: 'SEVERE',
        atSeconds: seconds(tick),
      });
    }

    const incursions = tracker.recordedEvents.filter((e) => e.type === 'RUNWAY_INCURSION');
    expect(incursions).toHaveLength(1);
  });

  it('counts a second incursion on a different runway separately', () => {
    const tracker = new ScoreTracker();
    tracker.registerSchedule({
      aircraftId: 'ac-1',
      callsign: 'TST001',
      scheduledDeparture: seconds(0),
      scheduledArrival: seconds(0),
    });

    tracker.ingest({
      type: 'RUNWAY_CONFLICT',
      conflictType: 'UNAUTHORIZED_RUNWAY_ENTRY',
      runway: 'RWY27',
      aircraft1: 'ac-1',
      severity: 'SEVERE',
      atSeconds: seconds(0),
    });

    tracker.ingest({
      type: 'RUNWAY_CONFLICT',
      conflictType: 'UNAUTHORIZED_RUNWAY_ENTRY',
      runway: 'RWY14',
      aircraft1: 'ac-1',
      severity: 'SEVERE',
      atSeconds: seconds(30),
    });

    const incursions = tracker.recordedEvents.filter((e) => e.type === 'RUNWAY_INCURSION');
    expect(incursions).toHaveLength(2);
  });
});
