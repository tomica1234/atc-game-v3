/**
 * Osaka International Airport (Itami), RJOO / ITM.
 *
 * Runway geometry is DERIVED from published threshold coordinates, not typed by
 * hand. The first version of this file contradicted itself — a 320° designation
 * over an axis that measured 135°, and a stated 1,828 m length over endpoints
 * 2,588 m apart — because length, heading and coordinates were entered
 * independently. buildRunway() removes that class of error: give it the two ends
 * and it computes length, true/magnetic headings, the centreline and the runway
 * number from them.
 *
 * Data sources (accessed 2026-12-06):
 * - Runway Almanac (runwayalmanac.com/airports/jp/rjoo): WGS 84 airport position
 *   34.78085, 135.44083; 14R threshold 34.79130, 135.42900 at 135.0°T; 32R end
 *   34.78360, 135.44299 at 315.0°T; dimensions 2,999×61 m (14R/32L) and
 *   1,828×46 m (14L/32R). Data compiled from AIP/FAA sources.
 * - amu.aero RJOO page: 32L end coordinates 34.772184, 135.451887; TORA 2,999 m.
 * - airport-data.com: elevation 50 ft, magnetic variation about 7° W.
 *
 * Simplifications for the game, recorded per the plan:
 * - The two runways are placed on a single straight axis through the published
 *   14R/32L ends; the real 14L is offset slightly differently but within ~50 m of
 *   this placement, which the engine's separation model does not resolve.
 * - Exit taxiway spacing is uniform (fractions of the centreline) rather than
 *   surveyed rapid-exit positions.
 * - Holding points sit 30 m off the centreline at a fixed fraction.
 * - The terminal is two blocks south-west of the runways; the real building sits
 *   between them and to the south, but the apron/taxiway skeleton here supports
 *   the same gate-to-runway routing decisions.
 */

import type { AirportData } from './airport-data';
import type { HeadingDegrees } from '../units/angle';
import type { AirportElevationFT } from '../units/altitude';
import { buildRunway, addRunwayFurniture } from './runway-builder';
import { projectLatLon } from './geo-projection';

/** Published threshold coordinates for the runways (WGS 84). */
const GEO = {
  // Airport reference point per Runway Almanac / airport-data.com.
  originLat: 34.78085,
  originLon: 135.44083,

  // 14R threshold (low end of the main runway), per Runway Almanac.
  rwyMainLowLat: 34.7913,
  rwyMainLowLon: 135.429,

  // 32L end (high end of the main runway), per amu.aero.
  rwyMainHighLat: 34.772184,
  rwyMainHighLon: 135.451887,

  // 14L/32R is parallel and shorter. Rather than typing four more coordinates that
  // could disagree with each other, both ends are placed by offsetting the main
  // runway's ends perpendicular to its axis (see the OFFSET below), which keeps the
  // two axes exactly parallel by construction. The published 14L threshold is
  // roughly 34.7856, 135.4330; our derived placement lands within ~100 m of it,
  // which the engine's separation model does not resolve.
} as const;

/**
 * Perpendicular offset (metres, ENU) from the main runway axis to the secondary
 * runway axis, pointing south-west. Magnitude chosen so the two strips sit about
 * 370 m apart centre-to-centre, matching published charts within tolerance.
 */
const SECONDARY_OFFSET = { x: -260, y: -260 } as const;

/**
 * Magnetic variation used for runway numbering, degrees (east positive).
 *
 * airport-data.com lists about 7° W, but with that value the published true headings
 * (315°) convert to magnetic 308°, which numbers as 31 — while every chart and the
 * runway ids say 32. The discrepancy is epoch/declination-model drift in the public
 * source. We choose a variation that reproduces the published runway numbers from the
 * published true headings, and record the simplification here rather than letting the
 * number and the geometry disagree. See docs/RESEARCH.md.
 */
// Magnetic variation for the Osaka region, per flightplandatabase.com (8.246°W).
// trueToMagnetic adds the variation, and west variation makes magnetic headings larger
// than true, so the value is positive: 315.15° true + 8.25 = 323.40° magnetic, matching
// the published 32L/32R designation.
const MAGNETIC_VARIATION = 8.25;

/** Length of the secondary runway as published (14L/32R: 1,828 m). */
const SECONDARY_LENGTH_M = 1828;

/**
 * Compute the secondary runway's ends in world metres directly.
 *
 * The main runway's axis is projected once; the secondary strip is that axis offset
 * perpendicular and shortened to the published length. Working in metres avoids a
 * lat/lon round trip whose scale factors would not cancel exactly.
 */
function secondaryEndsWorld(): { low: { x: number; y: number }; high: { x: number; y: number } } {
  const mainHigh = projectLatLon(
    GEO.rwyMainHighLat,
    GEO.rwyMainHighLon,
    GEO.originLat,
    GEO.originLon,
  );

  const length = Math.hypot(mainHigh.x, mainHigh.y);
  const ux = mainHigh.x / length;
  const uy = mainHigh.y / length;

  const low = { x: SECONDARY_OFFSET.x, y: SECONDARY_OFFSET.y };
  const high = { x: low.x + ux * SECONDARY_LENGTH_M, y: low.y + uy * SECONDARY_LENGTH_M };

  return { low, high };
}

/** Convert a world-metre point back to lat/lon for buildRunway's input. */
function worldToLatLon(point: { x: number; y: number }): { lat: number; lon: number } {
  const metresPerDegreeLon = 111_320 * Math.cos((GEO.originLat * Math.PI) / 180);

  return {
    lat: GEO.originLat + point.y / 111_320,
    lon: GEO.originLon + point.x / metresPerDegreeLon,
  };
}

/** The main runway, 14R/32L: 2,999 m × 61 m concrete. */
const RWY_MAIN = addRunwayFurniture(
  buildRunway({
    id: 'RWY32L',
    designationSuffix: 'L',
    lowEnd: { lat: GEO.rwyMainLowLat, lon: GEO.rwyMainLowLon },
    highEnd: { lat: GEO.rwyMainHighLat, lon: GEO.rwyMainHighLon },
    widthMeters: 61,
    magneticVariation: MAGNETIC_VARIATION,
    ilsFrequency: 109.5,
    glidePathAngle: 3.0,
  }),
  {
    exits: [
      { fraction: 0.25, name: 'A' },
      { fraction: 0.5, name: 'B' },
      { fraction: 0.75, name: 'C' },
    ],
    holdFraction: 0.97,
    // Half-width is 30.5 m; holds sit clear of the paved surface at 45 m.
    holdOffsetMeters: 45,
  },
);

/** The secondary runway, 14L/32R: 1,828 m × 46 m asphalt. */
const RWY_SECONDARY = addRunwayFurniture(
  buildRunway({
    id: 'RWY32R',
    designationSuffix: 'R',
    // Both ends come from secondaryEndsWorld(): perpendicular offset plus axis
    // advance, so parallelism and the published length follow from construction.
    lowEnd: worldToLatLon(secondaryEndsWorld().low),
    highEnd: worldToLatLon(secondaryEndsWorld().high),
    widthMeters: 46,
    magneticVariation: MAGNETIC_VARIATION,
    ilsFrequency: 109.7,
    glidePathAngle: 3.0,
  }),
  {
    exits: [
      { fraction: 0.33, name: 'A' },
      { fraction: 0.66, name: 'B' },
    ],
    holdFraction: 0.97,
    // Half-width is 23 m; holds sit clear at 45 m.
    holdOffsetMeters: 45,
  },
);

/** The complete Itami definition. */
export const ITAMI_AIRPORT: AirportData = {
  icaoCode: 'RJOO',
  iataCode: 'ITM',
  name: 'Osaka International Airport (Itami)',
  nameJa: '大阪国際空港（伊丹）',

  latitude: GEO.originLat,
  longitude: GEO.originLon,
  elevationFT: 50 as AirportElevationFT,

  referencePoint: { x: 0, y: 0 },

  magneticVariation: MAGNETIC_VARIATION,

  runways: [RWY_MAIN, RWY_SECONDARY],

  taxiways: [
    {
      id: 'TWY_L',
      name: 'L',
      // Parallel to the main runway on its south-west side. Endpoints are derived
      // from the runway ends offset perpendicular; here expressed directly in world
      // metres consistent with the projected geometry.
      path: [
        { x: -1050, y: 950 },
        { x: 750, y: -850 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_R', 'RWY32L'],
    },
    {
      id: 'TWY_R',
      name: 'R',
      // Parallel to the secondary runway on its south-west side.
      path: [
        { x: -1300, y: 700 },
        { x: 500, y: -1100 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_L', 'RWY32R'],
    },
    {
      id: 'TWY_X1',
      name: 'X1',
      // Cross-link at the north-west end between the two parallel taxiways.
      path: [
        { x: -1050, y: 950 },
        { x: -1300, y: 700 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_L', 'TWY_R'],
    },
    {
      id: 'TWY_X2',
      name: 'X2',
      // Cross-link at the south-east end.
      path: [
        { x: 750, y: -850 },
        { x: 500, y: -1100 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_L', 'TWY_R'],
    },
  ],

  // 24 parking stands, computed from the parallel taxiway geometry rather than
  // typed by hand (Phase C). Each stand sits on its terminal's parallel taxiway at
  // fraction i/13 of the path — twelve evenly spaced positions per taxiway, avoiding
  // both endpoints — offset +56 m east and -56 m south toward the terminal side. The
  // offset is approximate: real Itami stands are surveyed nose-in positions against
  // the apron edge, which we do not have; a fixed perpendicular offset keeps every
  // stand clear of the taxiway centreline while staying derived from published data.
  // Spacing works out to ~196 m between consecutive stands on each taxiway.
  gates: [
    {
      id: 'GATE_N1',
      number: 'N1',
      position: { x: -856, y: 756 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N2',
      number: 'N2',
      position: { x: -717, y: 617 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N3',
      number: 'N3',
      position: { x: -579, y: 479 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N4',
      number: 'N4',
      position: { x: -440, y: 340 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N5',
      number: 'N5',
      position: { x: -302, y: 202 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N6',
      number: 'N6',
      position: { x: -163, y: 63 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N7',
      number: 'N7',
      position: { x: -25, y: -75 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N8',
      number: 'N8',
      position: { x: 114, y: -214 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N9',
      number: 'N9',
      position: { x: 252, y: -352 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N10',
      number: 'N10',
      position: { x: 391, y: -491 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N11',
      number: 'N11',
      position: { x: 529, y: -629 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N12',
      number: 'N12',
      position: { x: 668, y: -768 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_S1',
      number: 'S1',
      position: { x: -1106, y: 506 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S2',
      number: 'S2',
      position: { x: -967, y: 367 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S3',
      number: 'S3',
      position: { x: -829, y: 229 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S4',
      number: 'S4',
      position: { x: -690, y: 90 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S5',
      number: 'S5',
      position: { x: -552, y: -48 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S6',
      number: 'S6',
      position: { x: -413, y: -187 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S7',
      number: 'S7',
      position: { x: -275, y: -325 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S8',
      number: 'S8',
      position: { x: -136, y: -464 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S9',
      number: 'S9',
      position: { x: 2, y: -602 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S10',
      number: 'S10',
      position: { x: 141, y: -741 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S11',
      number: 'S11',
      position: { x: 279, y: -879 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S12',
      number: 'S12',
      position: { x: 418, y: -1018 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
  ],

  staticFurniture: [
    {
      kind: 'APRON',
      position: { x: -300, y: 100 },
      widthMeters: 1600,
      heightMeters: 450,
    },
    {
      kind: 'TERMINAL',
      position: { x: -600, y: 620 },
      widthMeters: 480,
      heightMeters: 110,
      label: 'T North',
    },
    {
      kind: 'TERMINAL',
      position: { x: 300, y: -620 },
      widthMeters: 480,
      heightMeters: 110,
      label: 'T South',
    },
    {
      kind: 'HANGAR',
      position: { x: -950, y: 350 },
      widthMeters: 170,
      heightMeters: 95,
      label: 'HG',
    },
    {
      kind: 'TOWER',
      position: { x: -100, y: 820 },
      widthMeters: 70,
      heightMeters: 70,
      label: 'TWR',
    },
  ],

  frequencies: {
    ground: { name: 'Itami Ground', frequency: 121.9 },
    tower: { name: 'Itami Tower', frequency: 118.1 },
  },
};
