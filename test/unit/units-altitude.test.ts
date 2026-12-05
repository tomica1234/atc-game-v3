import { describe, it, expect } from 'vitest';
import type { AltitudeFeetMSL } from '../../src/core/units/altitude';
import {
  altitudeMSL,
  altitudeAGL,
  airportElevationFT,
  mslToAgl,
  aglToMsl,
  altitudeDifference,
  absoluteVerticalSeparation,
  formatAltitude,
  TRANSITION_ALTITUDE_FT,
} from '../../src/core/units/altitude';

describe('altitude units', () => {
  // Sakura International's elevation, per docs/AIRPORT_DATA_SPEC.md.
  const SAKURA_ELEVATION = airportElevationFT(100);

  it('converts MSL to AGL using the field elevation', () => {
    expect(mslToAgl(altitudeMSL(1100), SAKURA_ELEVATION)).toBe(1000);
    // On the runway surface, MSL equals elevation and AGL is zero.
    expect(mslToAgl(altitudeMSL(100), SAKURA_ELEVATION)).toBe(0);
  });

  it('converts AGL to MSL using the field elevation', () => {
    expect(aglToMsl(altitudeAGL(500), SAKURA_ELEVATION)).toBe(600);
  });

  it('round-trips MSL → AGL → MSL', () => {
    const original = altitudeMSL(4321);
    expect(aglToMsl(mslToAgl(original, SAKURA_ELEVATION), SAKURA_ELEVATION)).toBeCloseTo(
      original,
      9,
    );
  });

  it('computes signed and absolute vertical differences', () => {
    expect(altitudeDifference(altitudeMSL(3000), altitudeMSL(5000))).toBe(2000);
    expect(altitudeDifference(altitudeMSL(5000), altitudeMSL(3000))).toBe(-2000);
    // Separation checks care about magnitude only.
    expect(absoluteVerticalSeparation(altitudeMSL(5000), altitudeMSL(3000))).toBe(2000);
    expect(absoluteVerticalSeparation(altitudeMSL(3000), altitudeMSL(5000))).toBe(2000);
  });

  it('detects the 1000 ft vertical separation minimum', () => {
    const lower = altitudeMSL(3000);
    const exactlyApart = altitudeMSL(4000);
    const tooClose = altitudeMSL(3800);

    expect(absoluteVerticalSeparation(lower, exactlyApart)).toBeGreaterThanOrEqual(1000);
    expect(absoluteVerticalSeparation(lower, tooClose)).toBeLessThan(1000);
  });

  it('formats altitudes the way a controller reads them', () => {
    expect(formatAltitude(altitudeMSL(5000))).toBe('5000');
    expect(formatAltitude(altitudeMSL(35000))).toBe('FL350');
    // Flight levels are three digits of hundreds: 18,000 ft is FL180.
    expect(formatAltitude(TRANSITION_ALTITUDE_FT)).toBe('FL180');
    expect(formatAltitude(altitudeMSL(17900))).toBe('17900');
    // Below transition, altitudes are spoken as bare numbers.
    expect(formatAltitude(altitudeMSL(2500))).toBe('2500');
  });

  it('exposes the standard transition altitude', () => {
    expect(TRANSITION_ALTITUDE_FT).toBe(18000);
  });

  it('keeps MSL and AGL distinct at the type level', () => {
    // @ts-expect-error AGL is not MSL
    const wrong: AltitudeFeetMSL = altitudeAGL(500);
    expect(wrong).toBe(500);
  });
});
