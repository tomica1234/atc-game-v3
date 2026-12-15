import { describe, expect, it } from 'vitest';
import {
  activeAirport,
  airportAsset,
  airportProfile,
  runwayEnd,
  tileToWorld,
  validateAirportProfile,
} from '../../src/content/airports';
import { aircraftDefinitions, modelDimensions } from '../../src/content/aircraft/catalog';

describe('airport content SDK', () => {
  it('keeps existing Itami assets and projection', () => {
    expect(airportProfile('RJOO')).toBe(activeAirport);
    expect(airportAsset(activeAirport, 'airport.json')).toBe('./itm/airport.json');
    expect(tileToWorld(activeAirport, ...activeAirport.referenceTile)).toEqual([0, 0]);
    expect(runwayEnd(activeAirport, '32L').reciprocal).toBe('14R');
    expect(runwayEnd(activeAirport, '32L').parallel).toBe('32R');
    expect(() => airportProfile('XXXX')).toThrow();
  });

  it('allows a single-runway profile without a fictitious parallel runway', () => {
    const profile = {
      ...activeAirport,
      icao: 'TEST',
      runwayEnds: [
        { id: '09', reciprocal: '27', physicalId: '09/27' },
        { id: '27', reciprocal: '09', physicalId: '09/27' },
      ],
    };
    expect(() => validateAirportProfile(profile)).not.toThrow();
    expect(runwayEnd(profile, '09').parallel).toBeUndefined();
    expect(() =>
      validateAirportProfile({ ...profile, runwayEnds: [profile.runwayEnds[0]!] }),
    ).toThrow();
  });

  it('keeps model dimensions in the original renderer frame', () => {
    for (const definition of Object.values(aircraftDefinitions)) {
      const model = modelDimensions(definition);
      expect(model.length * model.unit).toBeCloseTo(38);
      expect(model.span / model.unit).toBeCloseTo(definition.span);
      expect(model.main).toBeGreaterThan(model.nose);
    }
  });
});
