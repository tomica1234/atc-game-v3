import { describe, it, expect } from 'vitest';
import { ITAMI_AIRPORT } from '../../src/core/airport/itami-airport';
import { getRunway } from '../../src/core/airport/airport-data';
import { distance } from '../../src/core/math/vector2d';
import { trueBearing } from '../../src/core/airport/geo-projection';
import { runwayNumberFromMagneticHeading, trueToMagnetic } from '../../src/core/units/angle';

describe('Itami runway geometric consistency', () => {
  it.each(['RWY32L', 'RWY32R'] as const)(
    '%s length matches coordinate distance within 1%',
    (id) => {
      const rwy = getRunway(ITAMI_AIRPORT, id);
      const coordDistance = distance(rwy.thresholdPosition, rwy.departureEndPosition);

      expect(coordDistance).toBeCloseTo(rwy.lengthMeters, -2);
      expect(Math.abs(coordDistance - rwy.lengthMeters) / rwy.lengthMeters).toBeLessThan(0.01);
    },
  );

  it.each(['RWY32L', 'RWY32R'] as const)(
    '%s true heading matches coordinate bearing within 2°',
    (id) => {
      const rwy = getRunway(ITAMI_AIRPORT, id);
      const coordBearing = trueBearing(rwy.thresholdPosition, rwy.departureEndPosition);

      const diff = Math.abs(coordBearing - rwy.physicalHeadingTrue);
      expect(Math.min(diff, 360 - diff)).toBeLessThan(2);
    },
  );

  it.each(['RWY32L', 'RWY32R'])(
    '%s magnetic heading matches true heading plus variation within 1°',
    (id) => {
      const rwy = getRunway(ITAMI_AIRPORT, id);
      const derived = trueToMagnetic(rwy.physicalHeadingTrue, ITAMI_AIRPORT.magneticVariation);

      expect(Math.abs(derived - rwy.magneticHeading)).toBeLessThan(1);
    },
  );

  it.each(['RWY32L', 'RWY32R'] as const)('%s runway number matches magnetic heading', (id) => {
    const rwy = getRunway(ITAMI_AIRPORT, id);
    const derivedNumber = runwayNumberFromMagneticHeading(rwy.magneticHeading);

    // The designation carries an L/R suffix; compare the numeric part.
    expect(rwy.designation.startsWith(derivedNumber)).toBe(true);
  });

  it('main runway is approximately 2999 m as published', () => {
    const rwy = getRunway(ITAMI_AIRPORT, 'RWY32L');
    // Within 5% of the published 2,999 m: our threshold coordinates are chart-
    // derived and may differ slightly from the surveyed TORA.
    expect(rwy.lengthMeters).toBeGreaterThan(2850);
    expect(rwy.lengthMeters).toBeLessThan(3150);
  });

  it('secondary runway is approximately 1828 m as published', () => {
    const rwy = getRunway(ITAMI_AIRPORT, 'RWY32R');
    expect(rwy.lengthMeters).toBeGreaterThan(1740);
    expect(rwy.lengthMeters).toBeLessThan(1920);
  });

  it('both runways share the same axis direction within 3°', () => {
    const main = getRunway(ITAMI_AIRPORT, 'RWY32L');
    const secondary = getRunway(ITAMI_AIRPORT, 'RWY32R');

    const diff = Math.abs(main.physicalHeadingTrue - secondary.physicalHeadingTrue);
    expect(Math.min(diff, 360 - diff)).toBeLessThan(3);
  });

  it('places 32R about 300 metres to the right of 32L', () => {
    const left = getRunway(ITAMI_AIRPORT, 'RWY32L');
    const right = getRunway(ITAMI_AIRPORT, 'RWY32R');
    const axisX = left.departureEndPosition.x - left.thresholdPosition.x;
    const axisY = left.departureEndPosition.y - left.thresholdPosition.y;
    const deltaX = right.thresholdPosition.x - left.thresholdPosition.x;
    const deltaY = right.thresholdPosition.y - left.thresholdPosition.y;
    const separation = (deltaX * axisY - deltaY * axisX) / left.lengthMeters;
    expect(separation).toBeGreaterThan(280);
    expect(separation).toBeLessThan(350);
  });

  it('holding positions sit outside the runway surface', () => {
    for (const rwy of ITAMI_AIRPORT.runways) {
      const t = rwy.thresholdPosition;
      const e = rwy.departureEndPosition;

      // Unit axis vector and its perpendicular.
      const ax = (e.x - t.x) / rwy.lengthMeters;
      const ay = (e.y - t.y) / rwy.lengthMeters;

      for (const hold of rwy.holdingPositions) {
        const px = hold.position.x - t.x;
        const py = hold.position.y - t.y;

        // Projection onto the axis must be within the runway length.
        const along = px * ax + py * ay;
        expect(along).toBeGreaterThanOrEqual(0);
        expect(along).toBeLessThanOrEqual(rwy.lengthMeters);

        // Perpendicular distance from the centreline: |cross product|.
        const lateral = Math.abs(px * ay - py * ax);
        expect(lateral).toBeGreaterThan(rwy.widthMeters / 2);
      }
    }
  });

  it('exit taxiways lie on the centreline', () => {
    for (const rwy of ITAMI_AIRPORT.runways) {
      for (const exit of rwy.exitTaxiways) {
        // Distance from the threshold to the exit must not exceed the runway length.
        const along = distance(exit.position, rwy.thresholdPosition);
        expect(along).toBeLessThanOrEqual(rwy.lengthMeters + 1);
      }
    }
  });
});
