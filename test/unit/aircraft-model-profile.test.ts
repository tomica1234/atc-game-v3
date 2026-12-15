import { describe, expect, it } from 'vitest';
import { aircraftDefinitions } from '../../src/content/aircraft/catalog';
import { modelIds, modelProfile } from '../../src/content/aircraft/model-registry';
import { fuselageGeometry } from '../../src/content/aircraft/fuselage';
import { airfoil } from '../../src/content/aircraft/wing';

describe('shared aircraft model profiles', () => {
  for (const id of modelIds()) {
    it('builds valid geometry for ' + id, () => {
      const data = modelProfile(id);
      const body = fuselageGeometry(data.stations, data.crossSectionExponent);
      const w = data.wing;
      const wing = airfoil(w.half, w.sections, w.start, w.winglets, false, false, () => 0);
      expect([...body.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      expect([...wing.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      expect(wing.morphAttributes.position).toHaveLength(3);
      expect(data.gears.every((gear) => gear.pivotY > gear.radius - data.ground)).toBe(true);
      body.dispose();
      wing.dispose();
    });
  }

  it('preserves the four existing fleet dimensions', () => {
    for (const id of ['B738', 'B788', 'E170', 'DH8D'] as const) {
      expect(modelProfile(id).length).toBe(aircraftDefinitions[id].length);
      expect(modelProfile(id).span).toBe(aircraftDefinitions[id].span);
    }
  });

  it('defines the A380 by its own four engines, 22 wheels and two passenger decks', () => {
    const data = modelProfile('A388');
    expect(data.engines).toHaveLength(4);
    expect(data.gears).toHaveLength(5);
    expect(data.gears.reduce((n, gear) => n + gear.axles.length * 2, 0)).toBe(22);
    expect(data.windowRows).toHaveLength(2);
    expect((data.wing.half * 2 * data.length) / 38).toBeCloseTo(79.75);
  });
});
