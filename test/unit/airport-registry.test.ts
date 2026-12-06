import { describe, it, expect } from 'vitest';
import {
  getAirport,
  hasAirport,
  listAirports,
  DEFAULT_AIRPORT_ID,
} from '../../src/core/airport/airport-registry';
import { SAKURA_AIRPORT, validateAirport } from '../../src/core/airport/airport-data';
import { ITAMI_AIRPORT } from '../../src/core/airport/itami-airport';

describe('airport registry', () => {
  it('resolves both registered airports by ICAO code', () => {
    expect(getAirport('FAKE')).toBe(SAKURA_AIRPORT);
    expect(getAirport('RJOO')).toBe(ITAMI_AIRPORT);
  });

  it('falls back to the default airport for unknown ids', () => {
    expect(getAirport('RJTT')).toBe(SAKURA_AIRPORT);
    expect(hasAirport('RJTT')).toBe(false);
    expect(hasAirport('RJOO')).toBe(true);
  });

  it('lists every registered airport and they all validate', () => {
    const airports = listAirports();
    expect(airports.length).toBeGreaterThanOrEqual(2);

    for (const airport of airports) {
      expect(validateAirport(airport)).toEqual([]);
    }
  });

  it('default id is the fictional airport', () => {
    expect(DEFAULT_AIRPORT_ID).toBe('FAKE');
  });
});
