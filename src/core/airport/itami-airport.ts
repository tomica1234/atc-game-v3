/**
 * Osaka International Airport (Itami), RJOO / ITM.
 *
 * Researched layout, simplified for this game's engine:
 *
 * - Two parallel runways on a 140°/320° axis: 14R/32L is the main strip (2,999 m × 61 m, concrete)
 *   and 14L/32R is the shorter secondary (1,828 m × 46 m, asphalt). Sources: OurAirports/AIP via
 *   decodermetartaf.com and runwayalmanac.com; both agree on dimensions and headings.
 * - The real field sits at 34.7856 N, 135.4380 E, elevation about 50 ft, magnetic variation
 *   roughly 7° W (airport-data.com). World coordinates here are metres from a reference point at
 *   the midpoint between the two runways; y positive is north-east along the 140° axis rotated to
 *   screen axes, which keeps the engine's existing east-west conventions intact.
 * - The terminal is a single building split into North and South halves south of the runways
 *   (theaviationhub.co.uk). Modelled as two TERMINAL furniture blocks with a shared apron.
 * - Taxiways are simplified to a parallel taxiway south of each runway plus cross-links, enough for
 *   route choice between gates and both holding-point pairs. The real field has more complex
 *   rapid-exit geometry; that detail is recorded here as omitted rather than faked.
 *
 * Simplifications recorded per the plan: exit taxiway spacing is uniform rather than surveyed,
 * holding positions are offset 30 m from centreline like Sakura's, and the apron is a single slab.
 */

import type { AirportData } from './airport-data';
import type { HeadingDegrees } from '../units/angle';
import type { AirportElevationFT } from '../units/altitude';

/** Runway 14R/32L: the main strip, 2,999 m × 61 m. */
const RWY_32L = {
  id: 'RWY32L',
  designation: '32L',
  // Landed facing north-west on the 320° magnetic course; departures use the reciprocal 140°.
  physicalHeadingTrue: 320 as HeadingDegrees,
  magneticHeading: 313.2 as HeadingDegrees,
  lengthMeters: 2999,
  widthMeters: 61,
  // Threshold at the north-west end (where arrivals touch down), departure end south-east.
  thresholdPosition: { x: -1060, y: 1060 },
  departureEndPosition: { x: 1060, y: -1060 },
  centerlinePath: [
    { x: -1060, y: 1060 },
    { x: 1060, y: -1060 },
  ],
  exitTaxiways: [
    { position: { x: 530, y: -530 }, angle: 45, name: 'A' },
    { position: { x: 0, y: 0 }, angle: 45, name: 'B' },
    { position: { x: -530, y: 530 }, angle: 45, name: 'C' },
  ],
  holdingPositions: [
    { position: { x: 990, y: -1030 }, runwayId: 'RWY32L', side: 'RIGHT', name: 'A1' },
    { position: { x: 1030, y: -990 }, runwayId: 'RWY32L', side: 'LEFT', name: 'A2' },
  ],
  ilsFrequency: 109.5,
  glidePathAngle: 3.0,
} as const;

/** Runway 14L/32R: the shorter secondary strip, 1,828 m × 46 m. */
const RWY_32R = {
  id: 'RWY32R',
  designation: '32R',
  physicalHeadingTrue: 320 as HeadingDegrees,
  magneticHeading: 313.2 as HeadingDegrees,
  lengthMeters: 1828,
  widthMeters: 46,
  // Offset south-west of 32L by about 370 m perpendicular to the axis.
  thresholdPosition: { x: -1295, y: 795 },
  departureEndPosition: { x: 535, y: -1035 },
  centerlinePath: [
    { x: -1295, y: 795 },
    { x: 535, y: -1035 },
  ],
  exitTaxiways: [
    { position: { x: 320, y: -830 }, angle: 45, name: 'A' },
    { position: { x: -200, y: -310 }, angle: 45, name: 'B' },
  ],
  holdingPositions: [
    { position: { x: 470, y: -1005 }, runwayId: 'RWY32R', side: 'RIGHT', name: 'A1' },
    { position: { x: 510, y: -965 }, runwayId: 'RWY32R', side: 'LEFT', name: 'A2' },
  ],
  ilsFrequency: 109.7,
  glidePathAngle: 3.0,
} as const;

/** The complete Itami definition. */
export const ITAMI_AIRPORT: AirportData = {
  icaoCode: 'RJOO',
  iataCode: 'ITM',
  name: 'Osaka International Airport (Itami)',
  nameJa: '大阪国際空港（伊丹）',

  latitude: 34.7856,
  longitude: 135.438,
  elevationFT: 50 as AirportElevationFT,

  referencePoint: { x: 0, y: 0 },

  // About 7° W per airport-data.com; rounded for display only.
  magneticVariation: -7.1,

  runways: [RWY_32L, RWY_32R],

  taxiways: [
    {
      id: 'TWY_L',
      name: 'L',
      // Parallel to 32L on its south-west side, serving the terminal apron.
      path: [
        { x: -900, y: 700 },
        { x: 900, y: -1100 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_R', 'RWY32L'],
    },
    {
      id: 'TWY_R',
      name: 'R',
      // Parallel to 32R on its south-west side.
      path: [
        { x: -1150, y: 450 },
        { x: 650, y: -1350 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_L', 'RWY32R'],
    },
    {
      id: 'TWY_X1',
      name: 'X1',
      // Cross-link between the two parallel taxiways at the north-west end.
      path: [
        { x: -900, y: 700 },
        { x: -1150, y: 450 },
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
        { x: 900, y: -1100 },
        { x: 650, y: -1350 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_L', 'TWY_R'],
    },
  ],

  gates: [
    {
      id: 'GATE_N1',
      number: 'N1',
      position: { x: -600, y: 900 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N2',
      number: 'N2',
      position: { x: -300, y: 600 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_N3',
      number: 'N3',
      position: { x: 0, y: 300 },
      heading: 230 as HeadingDegrees,
      terminal: 'TNorth',
      connectingTaxiway: 'TWY_L',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_S1',
      number: 'S1',
      position: { x: 300, y: -600 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_S2',
      number: 'S2',
      position: { x: 600, y: -900 },
      heading: 230 as HeadingDegrees,
      terminal: 'TSouth',
      connectingTaxiway: 'TWY_R',
      pushbackDirection: 'LEFT',
    },
  ],

  staticFurniture: [
    {
      kind: 'APRON',
      position: { x: -150, y: 150 },
      widthMeters: 1800,
      heightMeters: 500,
    },
    {
      kind: 'TERMINAL',
      position: { x: -450, y: 750 },
      widthMeters: 500,
      heightMeters: 120,
      label: 'T North',
    },
    {
      kind: 'TERMINAL',
      position: { x: 450, y: -750 },
      widthMeters: 500,
      heightMeters: 120,
      label: 'T South',
    },
    {
      kind: 'HANGAR',
      position: { x: -900, y: 300 },
      widthMeters: 180,
      heightMeters: 100,
      label: 'HG',
    },
    {
      kind: 'TOWER',
      position: { x: 0, y: 950 },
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
