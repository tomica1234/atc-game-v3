/**
 * Tests for the safety checker.
 *
 * Separation is the rule the whole game enforces, so the arithmetic here is worth
 * testing against explicit numbers rather than relative comparisons.
 */

import { describe, it, expect } from 'vitest';
import {
  MIN_LATERAL_SEPARATION_METERS,
  MIN_LATERAL_SEPARATION_NM,
  MIN_VERTICAL_SEPARATION_FT,
  SEPARATION_LATERAL_3NM,
  SafetyChecker,
  classifySeverity,
  isPositivelySeparated,
  isRelevantForSeparation,
  lateralSeparationNM,
  verticalSeparationFT,
} from '../../src/core/safety/safety-checker';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build a minimal airborne aircraft at a given place and height. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'TEST01',
    type: 'A320',
    position: position(0, 0),
    altitude: altitudeMSL(5000),
    speed: knots(250),
    heading: normalizeHeading(90),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'EN_ROUTE_DEPARTURE',
    controlSection: 'DEPARTURE',
    clearance: null,
    assignedRunway: null,
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    operation: 'DEPARTURE',
    approachCleared: false,
    stabilisedOnFinal: false,
    assignedGate: null,
    departureAirport: 'FAKE',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

describe('safety: separation constants', () => {
  it('matches the units layer so the two cannot drift', () => {
    expect(MIN_LATERAL_SEPARATION_NM).toBe(SEPARATION_LATERAL_3NM);
  });

  it('expresses 3 NM in metres consistently', () => {
    expect(MIN_LATERAL_SEPARATION_METERS).toBeCloseTo(3 * 1852, 6);
  });

  it('uses a 1000 ft vertical minimum', () => {
    expect(MIN_VERTICAL_SEPARATION_FT).toBe(1000);
  });
});

describe('safety: separation measurement', () => {
  it('measures lateral separation in nautical miles', () => {
    const a = makeAircraft({ position: position(0, 0) });
    const b = makeAircraft({ id: 'AC2', position: position(1852, 0) });

    // Exactly one nautical mile apart.
    expect(lateralSeparationNM(a, b)).toBeCloseTo(1, 6);
  });

  it('measures vertical separation in feet', () => {
    const a = makeAircraft({ altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', altitude: altitudeMSL(7000) });

    expect(verticalSeparationFT(a, b)).toBe(2000);
  });

  it('treats vertical separation as an absolute difference', () => {
    const a = makeAircraft({ altitude: altitudeMSL(7000) });
    const b = makeAircraft({ id: 'AC2', altitude: altitudeMSL(5000) });

    expect(verticalSeparationFT(a, b)).toBe(2000);
  });
});

describe('safety: positive separation', () => {
  it('accepts sufficient lateral separation alone', () => {
    // 4 NM apart, same altitude: separated laterally.
    const a = makeAircraft({ position: position(0, 0) });
    const b = makeAircraft({ id: 'AC2', position: position(4 * 1852, 0) });

    expect(isPositivelySeparated(a, b)).toBe(true);
  });

  it('accepts sufficient vertical separation alone', () => {
    // Same place, 2000 ft apart: separated vertically.
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(0, 0), altitude: altitudeMSL(7000) });

    expect(isPositivelySeparated(a, b)).toBe(true);
  });

  it('rejects aircraft close in both dimensions', () => {
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(1000, 0), altitude: altitudeMSL(5500) });

    expect(isPositivelySeparated(a, b)).toBe(false);
  });

  it('rejects aircraft at exactly the boundary minus one foot', () => {
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(0, 0), altitude: altitudeMSL(5999) });

    expect(isPositivelySeparated(a, b)).toBe(false);
  });

  it('accepts aircraft at exactly the vertical boundary', () => {
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(0, 0), altitude: altitudeMSL(6000) });

    expect(isPositivelySeparated(a, b)).toBe(true);
  });
});

describe('safety: relevance filtering', () => {
  it('includes airborne aircraft', () => {
    expect(isRelevantForSeparation(makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' }))).toBe(true);
    expect(isRelevantForSeparation(makeAircraft({ phase: 'DESCENT' }))).toBe(true);
    expect(isRelevantForSeparation(makeAircraft({ phase: 'FINAL_APPROACH' }))).toBe(true);
  });

  it('excludes ground aircraft', () => {
    // Ground traffic follows taxiway rules, not airborne separation minima.
    expect(isRelevantForSeparation(makeAircraft({ phase: 'AT_GATE' }))).toBe(false);
    expect(isRelevantForSeparation(makeAircraft({ phase: 'TAKEOFF_ROLL' }))).toBe(false);
    expect(isRelevantForSeparation(makeAircraft({ phase: 'LANDING_ROLL' }))).toBe(false);
  });

  it('excludes terminal aircraft', () => {
    expect(isRelevantForSeparation(makeAircraft({ phase: 'EXITED_AIRSPACE' }))).toBe(false);
    expect(isRelevantForSeparation(makeAircraft({ phase: 'CRASHED' }))).toBe(false);
  });
});

describe('safety: severity classification', () => {
  it('classifies a close pair as severe', () => {
    expect(classifySeverity(1.0, 300)).toBe('SEVERE');
  });

  it('classifies a mid-range pair as moderate', () => {
    expect(classifySeverity(2.0, 600)).toBe('MODERATE');
  });

  it('classifies a marginal pair as minor', () => {
    expect(classifySeverity(2.8, 900)).toBe('MINOR');
  });
});

describe('safety: checker cadence', () => {
  it('skips non-check ticks and reports that it did not run', () => {
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 0) });
    const b = makeAircraft({ id: 'AC2', position: position(100, 0) });

    // The first tick is not a multiple of the check interval.
    expect(checker.checkAll([a, b], seconds(0))).toBe(false);
  });

  it('runs on the sixth tick', () => {
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 0) });
    const b = makeAircraft({ id: 'AC2', position: position(100, 0) });

    let ran = false;
    for (let i = 0; i < 6; i++) {
      if (checker.checkAll([a, b], seconds(i / 60))) ran = true;
    }

    expect(ran).toBe(true);
  });

  it('reports no findings when aircraft are well separated', () => {
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({
      id: 'AC2',
      position: position(10000, 0),
      altitude: altitudeMSL(9000),
    });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    expect(checker.findings).toEqual([]);
    expect(checker.hasViolation).toBe(false);
  });

  it('ignores ground aircraft for airborne separation', () => {
    const checker = new SafetyChecker();
    // Two aircraft close together but both parked on different stands, far enough apart that no
    // ground conflict arises (ground conflicts use a 150 m threshold).
    const a = makeAircraft({ phase: 'AT_GATE', position: position(0, 0) });
    const b = makeAircraft({ id: 'AC2', phase: 'AT_GATE', position: position(300, 0) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    // No airborne separation violation between two ground aircraft.
    const violations = checker.findings.filter((f) => f.type === 'SEPARATION_VIOLATION');
    expect(violations).toHaveLength(0);
  });
});

describe('safety: violation detection', () => {
  it('detects a loss of separation when both criteria fail', () => {
    const checker = new SafetyChecker();
    // 1 NM apart and 500 ft apart: neither criterion met.
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(1852, 0), altitude: altitudeMSL(5500) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    const violations = checker.findings.filter((f) => f.type === 'SEPARATION_VIOLATION');
    expect(violations).toHaveLength(1);

    const violation = violations[0]!;
    expect(violation.lateralDistanceNM).toBeCloseTo(1, 3);
    expect(violation.verticalDistanceFT).toBe(500);
    expect(checker.hasViolation).toBe(true);
  });

  it('does not report a violation when vertical separation alone saves the pair', () => {
    const checker = new SafetyChecker();
    // Close laterally but 2000 ft apart.
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(100, 0), altitude: altitudeMSL(7000) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    expect(checker.findings.filter((f) => f.type === 'SEPARATION_VIOLATION')).toHaveLength(0);
  });

  it('emits a warning when separation is met but narrow on both axes', () => {
    const checker = new SafetyChecker();
    // 3.5 NM apart (clears the lateral minimum) and 1200 ft vertically (clears the
    // vertical minimum). Positively separated, but both gaps are close enough that a
    // controller would want to know.
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({
      id: 'AC2',
      position: position(3.5 * 1852, 0),
      altitude: altitudeMSL(6200),
    });

    expect(isPositivelySeparated(a, b)).toBe(true);

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    const warnings = checker.findings.filter((f) => f.type === 'SEPARATION_WARNING');
    expect(warnings).toHaveLength(1);
    // A warning is not a violation: the pair is still separated.
    expect(checker.hasViolation).toBe(false);
  });

  it('reports a violation rather than a warning when both criteria fail', () => {
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(1852, 0), altitude: altitudeMSL(5500) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    expect(checker.findings.some((f) => f.type === 'SEPARATION_VIOLATION')).toBe(true);
    // A violated pair must not also be reported as merely a warning.
    expect(checker.findings.some((f) => f.type === 'SEPARATION_WARNING')).toBe(false);
  });

  it('suppresses warnings when configured not to', () => {
    const checker = new SafetyChecker({ emitWarnings: false });
    // Close in both but above both minima: would warn with warnings on.
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(3000, 0), altitude: altitudeMSL(6400) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    expect(checker.findings).toEqual([]);
  });

  it('checks every pair, not just adjacent ones', () => {
    const checker = new SafetyChecker();
    // Three aircraft all clustered together.
    const a = makeAircraft({ id: 'A', position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'B', position: position(100, 0), altitude: altitudeMSL(5100) });
    const c = makeAircraft({ id: 'C', position: position(200, 0), altitude: altitudeMSL(5200) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b, c], seconds(i / 60));

    // Every unordered pair should be reported.
    const violations = checker.findings.filter((f) => f.type === 'SEPARATION_VIOLATION');
    expect(violations.length).toBeGreaterThanOrEqual(3);
  });

  it('clears findings on reset', () => {
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 0), altitude: altitudeMSL(5000) });
    const b = makeAircraft({ id: 'AC2', position: position(100, 0), altitude: altitudeMSL(5100) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));
    expect(checker.findings.length).toBeGreaterThan(0);

    checker.reset();
    expect(checker.findings).toEqual([]);
    expect(checker.hasViolation).toBe(false);
  });
});

describe('safety: airport integration', () => {
  it('works against the shipped airport without special-casing', () => {
    // The checker must not depend on any particular airport layout.
    const checker = new SafetyChecker();
    const a = makeAircraft({ position: position(0, 400) });
    const b = makeAircraft({ id: 'AC2', position: position(50, 400) });

    for (let i = 0; i < 6; i++) checker.checkAll([a, b], seconds(i / 60));

    expect(SAKURA_AIRPORT.icaoCode).toBe('FAKE');
    expect(checker.findings.length).toBeGreaterThan(0);
  });
});
