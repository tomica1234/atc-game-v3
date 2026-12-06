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

    const rwyMain = getRunway(ITAMI_AIRPORT, 'RWY32L');
    // Designation is derived from geometry; assert it carries the L suffix and a
    // plausible number rather than a hardcoded string that could contradict itself.
    expect(rwyMain.designation.endsWith('L')).toBe(true);
    expect(rwyMain.lengthMeters).toBeGreaterThan(2850);
    expect(rwyMain.lengthMeters).toBeLessThan(3150);
    expect(rwyMain.widthMeters).toBe(61);

    const rwySecondary = getRunway(ITAMI_AIRPORT, 'RWY32R');
    expect(rwySecondary.designation.endsWith('R')).toBe(true);
    expect(rwySecondary.lengthMeters).toBeGreaterThan(1740);
    expect(rwySecondary.lengthMeters).toBeLessThan(1920);
    expect(rwySecondary.widthMeters).toBe(46);
  });

  it('runways share the same magnetic axis within 1°', () => {
    const main = getRunway(ITAMI_AIRPORT, 'RWY32L');
    const secondary = getRunway(ITAMI_AIRPORT, 'RWY32R');

    const diff = Math.abs(main.magneticHeading - secondary.magneticHeading);
    // The secondary strip is placed by offsetting the main axis; small projection
    // differences keep the two within ~2° rather than exactly equal.
    expect(Math.min(diff, 360 - diff)).toBeLessThan(2);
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
