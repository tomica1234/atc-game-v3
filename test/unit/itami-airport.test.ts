import { describe, it, expect } from 'vitest';
import { ITAMI_AIRPORT } from '../../src/core/airport/itami-airport';
import { validateAirport, getRunway, getActiveRunway } from '../../src/core/airport/airport-data';

describe('Itami airport (RJOO)', () => {
  it('passes airport validation', () => {
    const problems = validateAirport(ITAMI_AIRPORT);
    expect(problems).toEqual([]);
  });

  it('has two parallel runways with the researched dimensions', () => {
    expect(ITAMI_AIRPORT.runways).toHaveLength(2);

    const rwy32L = getRunway(ITAMI_AIRPORT, 'RWY32L');
    expect(rwy32L.designation).toBe('32L');
    expect(rwy32L.lengthMeters).toBe(2999);
    expect(rwy32L.widthMeters).toBe(61);

    const rwy32R = getRunway(ITAMI_AIRPORT, 'RWY32R');
    expect(rwy32R.designation).toBe('32R');
    expect(rwy32R.lengthMeters).toBe(1828);
    expect(rwy32R.widthMeters).toBe(46);
  });

  it('runways share the same magnetic axis', () => {
    const rwy32L = getRunway(ITAMI_AIRPORT, 'RWY32L');
    const rwy32R = getRunway(ITAMI_AIRPORT, 'RWY32R');
    expect(rwy32L.magneticHeading).toBe(rwy32R.magneticHeading);
  });

  it('has gates on both terminals', () => {
    const northGates = ITAMI_AIRPORT.gates.filter((g) => g.terminal === 'TNorth');
    const southGates = ITAMI_AIRPORT.gates.filter((g) => g.terminal === 'TSouth');
    expect(northGates.length).toBeGreaterThan(0);
    expect(southGates.length).toBeGreaterThan(0);
  });

  it('active runway is the main strip', () => {
    const active = getActiveRunway(ITAMI_AIRPORT);
    expect(active.id).toBe('RWY32L');
  });

  it('has ground and tower frequencies', () => {
    expect(ITAMI_AIRPORT.frequencies.ground.frequency).toBeGreaterThan(0);
    expect(ITAMI_AIRPORT.frequencies.tower.frequency).toBeGreaterThan(0);
  });
});
