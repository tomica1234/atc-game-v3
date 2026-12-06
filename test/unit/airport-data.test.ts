/**
 * Tests for airport data and runway geometry.
 *
 * The geometry helpers decide whether an aircraft is on a runway, which feeds
 * directly into conflict detection, so these are worth pinning down precisely
 * rather than trusting.
 */

import { describe, it, expect } from 'vitest';
import {
  SAKURA_AIRPORT,
  getActiveRunway,
  getGate,
  getRunway,
  getTaxiway,
  validateAirport,
} from '../../src/core/airport/airport-data';
import {
  distanceToRunwayCenterline,
  distanceToThreshold,
  getHoldingPosition,
  isNearExitTaxiway,
  isNearHoldingPosition,
  isOnFinalApproach,
  isPositionOverRunway,
  nearestExitTaxiway,
  nearestPointOnCenterline,
  reciprocalRunwayDirection,
  runwayCenterlineBearing,
  toRunwayCoordinates,
} from '../../src/core/airport/runway-geometry';

describe('airport: Sakura International', () => {
  it('is the fictional MVP airport with a single runway', () => {
    expect(SAKURA_AIRPORT.icaoCode).toBe('FAKE');
    expect(SAKURA_AIRPORT.runways).toHaveLength(1);
    expect(SAKURA_AIRPORT.gates).toHaveLength(6);
  });

  it('has a runway whose designation matches its magnetic heading', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);

    // Runway numbers are the magnetic heading rounded to the nearest ten degrees.
    const expectedNumber = Math.round(runway.magneticHeading / 10) % 36;
    expect(Number(runway.designation)).toBe(expectedNumber === 0 ? 36 : expectedNumber);
  });

  it('passes validation with no problems', () => {
    expect(validateAirport(SAKURA_AIRPORT)).toEqual([]);
  });

  it('reports a runway with a malformed designation', () => {
    const broken = {
      ...SAKURA_AIRPORT,
      runways: [{ ...getActiveRunway(SAKURA_AIRPORT), designation: '4' }],
    };

    const problems = validateAirport(broken);
    expect(problems.some((p) => p.includes('not a valid runway number'))).toBe(true);
  });

  it('reports a gate connected to a taxiway that does not exist', () => {
    const broken = {
      ...SAKURA_AIRPORT,
      gates: [{ ...getGate(SAKURA_AIRPORT, 'GATE_1'), connectingTaxiway: 'TWY_Z' }],
    };

    const problems = validateAirport(broken);
    expect(problems.some((p) => p.includes('unknown taxiway'))).toBe(true);
  });

  it('reports an airport with no gates', () => {
    expect(validateAirport({ ...SAKURA_AIRPORT, gates: [] })).toContain('airport has no gates');
  });

  it('throws when looking up a runway that does not exist', () => {
    expect(() => getRunway(SAKURA_AIRPORT, 'RWY99')).toThrow(/Unknown runway/);
  });

  it('finds every gate and taxiway by id', () => {
    for (const gate of SAKURA_AIRPORT.gates) {
      expect(getGate(SAKURA_AIRPORT, gate.id).number).toBe(gate.number);
    }
    for (const taxiway of SAKURA_AIRPORT.taxiways) {
      expect(getTaxiway(SAKURA_AIRPORT, taxiway.id).name).toBe(taxiway.name);
    }
  });

  it('throws for an unknown gate or taxiway', () => {
    expect(() => getGate(SAKURA_AIRPORT, 'NOPE')).toThrow(/Unknown gate/);
    expect(() => getTaxiway(SAKURA_AIRPORT, 'NOPE')).toThrow(/Unknown taxiway/);
  });
});

describe('airport: runway geometry', () => {
  const runway = getActiveRunway(SAKURA_AIRPORT);

  it('places the threshold and departure end at opposite ends', () => {
    // Runway 27 is landed facing west, so arrivals reach the threshold at the east end first.
    expect(runway.thresholdPosition).toEqual({ x: 1500, y: 0 });
    expect(runway.departureEndPosition).toEqual({ x: -1500, y: 0 });
    expect(runway.lengthMeters).toBe(3000);
  });

  it('reports the origin as being on the runway', () => {
    // The reference point sits mid-runway, so a fixture placed at (0,0) is over it.
    expect(isPositionOverRunway({ x: 0, y: 0 }, runway)).toBe(true);
  });

  it('reports points beyond the ends as off the runway', () => {
    expect(isPositionOverRunway({ x: -2000, y: 0 }, runway)).toBe(false);
    expect(isPositionOverRunway({ x: 2000, y: 0 }, runway)).toBe(false);
  });

  it('reports points laterally off the paved surface as off the runway', () => {
    // Half-width is 22.5 m; just outside that is not on the pavement.
    expect(isPositionOverRunway({ x: 0, y: 22 }, runway)).toBe(true);
    expect(isPositionOverRunway({ x: 0, y: 30 }, runway)).toBe(false);
  });

  it('measures along-runway distance from the threshold', () => {
    const coords = toRunwayCoordinates({ x: 0, y: 0 }, runway);
    expect(coords.alongRunway).toBeCloseTo(1500, 6);
    expect(coords.crossTrack).toBeCloseTo(0, 6);
  });

  it('measures cross-track offset with a consistent sign', () => {
    const east = toRunwayCoordinates({ x: 0, y: 100 }, runway);
    const west = toRunwayCoordinates({ x: 0, y: -100 }, runway);

    expect(Math.abs(east.crossTrack)).toBeCloseTo(100, 6);
    // Opposite sides must have opposite signs.
    expect(east.crossTrack * west.crossTrack).toBeLessThan(0);
  });

  it('measures distance to the centreline', () => {
    expect(distanceToRunwayCenterline({ x: 0, y: 50 }, runway)).toBeCloseTo(50, 6);
    expect(distanceToRunwayCenterline({ x: 0, y: 0 }, runway)).toBeCloseTo(0, 6);
  });

  it('measures to the nearest endpoint when past the ends', () => {
    // Past the departure end the nearest point is that end, not the centreline.
    const d = distanceToRunwayCenterline({ x: 1800, y: 30 }, runway);
    expect(d).toBeCloseTo(Math.hypot(300, 30), 6);
  });

  it('measures distance to the threshold', () => {
    expect(distanceToThreshold({ x: 1500, y: 0 }, runway)).toBeCloseTo(0, 6);
    expect(distanceToThreshold({ x: 0, y: 0 }, runway)).toBeCloseTo(1500, 6);
  });

  it('projects onto the nearest centreline point', () => {
    const projected = nearestPointOnCenterline({ x: 500, y: 200 }, runway);
    expect(projected.x).toBeCloseTo(500, 6);
    expect(projected.y).toBeCloseTo(0, 6);
  });

  it('clamps the projection to the runway ends', () => {
    // West of the field is beyond the departure end; east of it is beyond the threshold.
    const before = nearestPointOnCenterline({ x: -3000, y: 0 }, runway);
    expect(before).toEqual(runway.departureEndPosition);

    const after = nearestPointOnCenterline({ x: 3000, y: 0 }, runway);
    expect(after).toEqual(runway.thresholdPosition);
  });

  it('finds nearby exit taxiways', () => {
    // Exit A is at x=-800, B at x=0, C at x=800.
    expect(isNearExitTaxiway({ x: -800, y: 10 }, runway, 50)).toBe(true);
    expect(nearestExitTaxiway({ x: -790, y: 0 }, runway, 50)).toBe('A');

    // Midway between two exits is outside a 50 m radius of either.
    expect(isNearExitTaxiway({ x: -400, y: 0 }, runway, 50)).toBe(false);
    expect(nearestExitTaxiway({ x: -400, y: 0 }, runway, 50)).toBeNull();

    // Far outside the airport entirely.
    expect(isNearExitTaxiway({ x: 4000, y: 0 }, runway, 50)).toBe(false);
    expect(nearestExitTaxiway({ x: 4000, y: 0 }, runway, 50)).toBeNull();
  });

  it('picks the closest exit when several are in range', () => {
    // Equidistant-ish point nearer to B than to A or C.
    expect(nearestExitTaxiway({ x: -50, y: 0 }, runway, 200)).toBe('B');
  });

  it('recognises an aircraft on final approach', () => {
    // Upstream of the threshold and aligned: for runway 27 that is east of the field.
    expect(isOnFinalApproach({ x: 3000, y: 0 }, runway)).toBe(true);

    // Past the threshold is no longer "on final".
    expect(isOnFinalApproach({ x: 0, y: 0 }, runway)).toBe(false);

    // Far off to the side is not aligned.
    expect(isOnFinalApproach({ x: 3000, y: 2000 }, runway)).toBe(false);
  });

  it('handles a degenerate runway without dividing by zero', () => {
    const degenerate = { ...runway, departureEndPosition: runway.thresholdPosition };

    const coords = toRunwayCoordinates({ x: 10, y: 0 }, degenerate);
    expect(coords.alongRunway).toBe(0);
    expect(Number.isFinite(coords.crossTrack)).toBe(true);
  });
});

describe('airport: additional geometry and validation', () => {
  const runway = getActiveRunway(SAKURA_AIRPORT);

  it('computes the centreline bearing as a compass heading', () => {
    // The centreline runs threshold to departure end, which for runway 27 is east to west:
    // bearing 270°.
    const bearing = runwayCenterlineBearing(runway);
    expect((bearing * 180) / Math.PI).toBeCloseTo(270, 6);
  });

  it('reports a holding position by side', () => {
    // Runway 27 is used from the east, so the holding points sit at the east end.
    expect(getHoldingPosition(runway, 'RIGHT')).toEqual({ x: 1400, y: 30 });
    expect(getHoldingPosition(runway, 'LEFT')).toEqual({ x: 1400, y: -30 });
  });

  it('returns null for a side with no holding position', () => {
    const noHoldings = { ...runway, holdingPositions: [] };
    expect(getHoldingPosition(noHoldings, 'LEFT')).toBeNull();
  });

  it('detects proximity to a holding position', () => {
    expect(isNearHoldingPosition({ x: 1400, y: 32 }, runway, 10)).toBe(true);
    expect(isNearHoldingPosition({ x: 0, y: 0 }, runway, 10)).toBe(false);
  });

  it('reports the runway direction as forward for a single runway', () => {
    expect(reciprocalRunwayDirection()).toBe('FORWARD');
  });

  it('throws when an airport has no runways', () => {
    expect(() => getActiveRunway({ ...SAKURA_AIRPORT, runways: [] })).toThrow(/no runways/);
  });

  it('reports an airport with no runways or taxiways', () => {
    const problems = validateAirport({ ...SAKURA_AIRPORT, runways: [], taxiways: [] });
    expect(problems).toContain('airport has no runways');
    expect(problems).toContain('airport has no taxiways');
  });

  it('reports a runway with non-positive dimensions', () => {
    const broken = {
      ...SAKURA_AIRPORT,
      runways: [{ ...runway, lengthMeters: 0, widthMeters: -1 }],
    };

    const problems = validateAirport(broken);
    expect(problems.some((p) => p.includes('non-positive length'))).toBe(true);
    expect(problems.some((p) => p.includes('non-positive width'))).toBe(true);
  });

  it('reports a runway with too few centreline points', () => {
    const broken = { ...SAKURA_AIRPORT, runways: [{ ...runway, centerlinePath: [] }] };
    expect(validateAirport(broken).some((p) => p.includes('centerline'))).toBe(true);
  });

  it('reports a taxiway with too few path points', () => {
    const broken = { ...SAKURA_AIRPORT, taxiways: [{ ...SAKURA_AIRPORT.taxiways[0]!, path: [] }] };
    expect(validateAirport(broken).some((p) => p.includes('path'))).toBe(true);
  });
});
