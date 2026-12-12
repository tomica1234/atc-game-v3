/**
 * Airport data model.
 *
 * Airports are plain data, validated on load rather than trusted. The MVP ships
 * one fictional airport (docs/AIRPORT_DATA_SPEC.md §2) so that no scenario depends
 * on real-world chart data being correct.
 *
 * Coordinates are world metres with the airport reference point at the origin:
 * X is east, Y is north. Headings stored here are **true**; magnetic conversion
 * happens only at display time.
 */

import type { WorldPosition } from '../math/vector2d';
import type { HeadingDegrees } from '../units/angle';
import type { AirportElevationFT } from '../units/altitude';
import type { RunwayId } from '../domain/aircraft-types';

/** A taxiway exit off the runway. */
export interface ExitTaxiway {
  readonly position: WorldPosition;
  /** Angle off the runway centreline, degrees. */
  readonly angle: number;
  readonly name: string;
}

/** A holding point where an aircraft waits for clearance. */
export interface HoldingPosition {
  readonly position: WorldPosition;
  readonly runwayId: RunwayId;
  readonly side: 'LEFT' | 'RIGHT';
  readonly name: string;
}

/** A runway, including both ends and the facilities serving it. */
export interface RunwayData {
  readonly id: RunwayId;
  /** Runway number as flown, e.g. "34". Zero-padded to two digits. */
  readonly designation: string;

  /** True heading of the direction of travel. */
  readonly physicalHeadingTrue: HeadingDegrees;
  /** Magnetic heading, for display and runway numbering only. */
  readonly magneticHeading: HeadingDegrees;

  readonly lengthMeters: number;
  readonly widthMeters: number;

  /** Where aircraft touch down when landing in this direction. */
  readonly thresholdPosition: WorldPosition;
  /** Where aircraft lift off when departing in this direction. */
  readonly departureEndPosition: WorldPosition;

  /** Polyline defining the centreline, for rendering and geometry checks. */
  readonly centerlinePath: readonly WorldPosition[];

  readonly exitTaxiways: readonly ExitTaxiway[];
  readonly holdingPositions: readonly HoldingPosition[];

  /** ILS frequency in MHz, when equipped. */
  readonly ilsFrequency?: number;
  /** Glide path angle in degrees, typically 3°. */
  readonly glidePathAngle: number;
}

/** A taxiway segment connecting two points on the apron. */
export interface TaxiwayData {
  readonly id: string;
  readonly name: string;
  /** Polyline the aircraft follows. */
  readonly path: readonly WorldPosition[];
  readonly widthMeters: number;
  readonly bidirectional: boolean;
  /** Ids of taxiways or runways this one connects to. */
  readonly connectsTo: readonly string[];
}

/** A gate or parking stand. */
export interface GateData {
  readonly id: string;
  readonly number: string;
  readonly position: WorldPosition;
  /** Nose-in heading at the stand, true degrees. */
  readonly heading: HeadingDegrees;
  readonly terminal: string;
  /** Taxiway the aircraft joins after pushback. */
  readonly connectingTaxiway: string;
  readonly pushbackDirection: 'LEFT' | 'RIGHT';
}

/** A radio frequency and its display name. */
export interface FrequencyData {
  readonly name: string;
  readonly frequency: number;
}

/** Kinds of static furniture the renderer knows how to draw. */
export type StaticFurnitureKind = 'APRON' | 'TERMINAL' | 'HANGAR' | 'TOWER';

/** A rectangle of static furniture in world coordinates. */
export interface StaticFurniture {
  readonly kind: StaticFurnitureKind;
  /** Centre of the rectangle. */
  readonly position: WorldPosition;
  /** Extent along x and y, metres. */
  readonly widthMeters: number;
  readonly heightMeters: number;
  /** Optional label drawn inside when large enough, e.g. a terminal name. */
  readonly label?: string;
}

/** The complete airport definition. */
export interface AirportData {
  readonly icaoCode: string;
  readonly iataCode: string;
  readonly name: string;
  readonly nameJa: string;

  readonly latitude: number;
  readonly longitude: number;
  /** Field elevation, feet MSL. */
  readonly elevationFT: AirportElevationFT;

  /** Geometric centre of the airport layout; the world origin. */
  readonly referencePoint: WorldPosition;

  /** Magnetic variation in degrees. Negative means west. */
  readonly magneticVariation: number;

  readonly runways: readonly RunwayData[];
  readonly taxiways: readonly TaxiwayData[];
  readonly gates: readonly GateData[];

  /**
   * Static furniture drawn under the aircraft: apron pavement, terminal buildings, hangars and the
   * control tower. Optional so an airport definition may omit them; the renderer then draws only
   * what exists. Coordinates are world metres relative to the reference point.
   */
  readonly staticFurniture?: readonly StaticFurniture[];

  readonly frequencies: {
    readonly ground: FrequencyData;
    readonly tower: FrequencyData;
    readonly approach?: FrequencyData;
    readonly departure?: FrequencyData;
    readonly delivery?: FrequencyData;
  };
}

/**
 * Sakura International Airport — the MVP's fictional home base.
 *
 * Single runway 34/16, 3000 m, six gates, taxiways A–D, elevation 100 ft,
 * magnetic variation −5.2°. Chosen so that runway numbering works out: a true
 * heading of 345° with −5.2° variation gives a magnetic heading of 339.8°, which
 * rounds to runway 34.
 */
export const SAKURA_AIRPORT: AirportData = {
  icaoCode: 'FAKE',
  iataCode: 'SKR',
  name: 'Sakura International Airport',
  nameJa: 'さくら国際空港',

  latitude: 35.0,
  longitude: 135.0,
  elevationFT: 100 as AirportElevationFT,

  referencePoint: { x: 0, y: 0 },

  magneticVariation: -5.2,

  runways: [
    {
      id: 'RWY27',
      designation: '27',
      // The paved surface runs from the threshold at x=-1500 to the departure end at x=+1500,
      // which is due east: bearing 090. Landing means flying toward the threshold, so arrivals use
      // the reciprocal, 270.
      //
      // These values used to say 34 / 345 while the coordinates ran east-west. That contradiction
      // meant an aircraft cleared to land turned onto a heading pointing away from the field and
      // flew off into the distance. The data now agrees with the geometry it describes.
      physicalHeadingTrue: 270 as HeadingDegrees,
      // Magnetic heading is the true heading adjusted for variation. West variation is subtracted
      // in the northern hemisphere convention used here, and the result has to round to the runway
      // number: 265.2 rounds to 27, which matches the designation below.
      magneticHeading: 265.2 as HeadingDegrees,

      lengthMeters: 3000,
      widthMeters: 45,

      // The threshold is the end an arriving aircraft reaches first. Runway 27 is landed facing
      // west, so arrivals come from the east and the threshold belongs at the EAST end (x=+1500).
      // The departure end is then the west end, where a takeoff rolls to and lifts off.
      //
      // These were reversed relative to the heading, which meant an aircraft on final flew over
      // the paved surface without ever being "over the runway" in the landing direction.
      thresholdPosition: { x: 1500, y: 0 },
      departureEndPosition: { x: -1500, y: 0 },

      centerlinePath: [
        { x: 1500, y: 0 },
        { x: -1500, y: 0 },
      ],

      exitTaxiways: [
        { position: { x: -800, y: 0 }, angle: 90, name: 'A' },
        { position: { x: 0, y: 0 }, angle: 90, name: 'B' },
        { position: { x: 800, y: 0 }, angle: 90, name: 'C' },
      ],

      // A holding point sits short of the runway entry, on the side the aircraft approaches from.
      // Runway 27 is used from the east, so departures line up at the east end rather than the west.
      holdingPositions: [
        { position: { x: 1400, y: 30 }, runwayId: 'RWY27', side: 'RIGHT', name: 'A1' },
        { position: { x: 1400, y: -30 }, runwayId: 'RWY27', side: 'LEFT', name: 'A2' },
      ],

      ilsFrequency: 109.1,
      glidePathAngle: 3.0,
    },
  ],

  taxiways: [
    {
      id: 'TWY_A',
      name: 'A',
      // Parallel to the runway, north of it, serving the gates.
      path: [
        { x: -1200, y: 200 },
        { x: 1200, y: 200 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_B', 'TWY_C', 'TWY_D'],
    },
    {
      id: 'TWY_B',
      name: 'B',
      path: [
        { x: -800, y: 200 },
        { x: -800, y: 0 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_A', 'RWY27'],
    },
    {
      id: 'TWY_C',
      name: 'C',
      path: [
        { x: 0, y: 200 },
        { x: 0, y: 0 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_A', 'RWY27'],
    },
    {
      id: 'TWY_D',
      name: 'D',
      path: [
        { x: 800, y: 200 },
        { x: 800, y: 0 },
      ],
      widthMeters: 23,
      bidirectional: true,
      connectsTo: ['TWY_A', 'RWY27'],
    },
  ],

  gates: [
    {
      id: 'GATE_1',
      number: '1',
      position: { x: -1000, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_2',
      number: '2',
      position: { x: -800, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_3',
      number: '3',
      position: { x: -400, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_4',
      number: '4',
      position: { x: 0, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T1',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'RIGHT',
    },
    {
      id: 'GATE_5',
      number: '5',
      position: { x: 400, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T2',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'LEFT',
    },
    {
      id: 'GATE_6',
      number: '6',
      position: { x: 800, y: 400 },
      heading: 90 as HeadingDegrees,
      terminal: 'T2',
      connectingTaxiway: 'TWY_A',
      pushbackDirection: 'LEFT',
    },
  ],

  // Static furniture: apron between the terminal and taxiway A, two terminals north of the gates,
  // a hangar west of the field, and the control tower beside the terminal. Coordinates are metres
  // from the reference point; y positive is north, matching the rest of the layout.
  staticFurniture: [
    {
      kind: 'APRON',
      position: { x: -100, y: 300 },
      widthMeters: 2400,
      heightMeters: 160,
    },
    {
      kind: 'TERMINAL',
      position: { x: -700, y: 520 },
      widthMeters: 700,
      heightMeters: 140,
      label: 'T1',
    },
    {
      kind: 'TERMINAL',
      position: { x: 600, y: 520 },
      widthMeters: 600,
      heightMeters: 140,
      label: 'T2',
    },
    {
      kind: 'HANGAR',
      position: { x: -1150, y: 330 },
      widthMeters: 200,
      heightMeters: 110,
      label: 'HG',
    },
    {
      kind: 'TOWER',
      position: { x: -100, y: 620 },
      widthMeters: 70,
      heightMeters: 70,
      label: 'TWR',
    },
  ],

  frequencies: {
    ground: { name: 'Sakura Ground', frequency: 121.7 },
    tower: { name: 'Sakura Tower', frequency: 118.3 },
  },
};

/** Look up a runway by id. Throws when absent, since a wrong id is a bug. */
export function getRunway(airport: AirportData, runwayId: RunwayId): RunwayData {
  const runway = airport.runways.find((r) => r.id === runwayId);
  if (!runway) {
    throw new Error(
      `Unknown runway "${runwayId}" at ${airport.icaoCode}. Known: ${airport.runways
        .map((r) => r.id)
        .join(', ')}`,
    );
  }
  return runway;
}

/** Look up a gate by id. */
export function getGate(airport: AirportData, gateId: string): GateData {
  const gate = airport.gates.find((g) => g.id === gateId);
  if (!gate) {
    throw new Error(`Unknown gate "${gateId}" at ${airport.icaoCode}`);
  }
  return gate;
}

/** Look up a taxiway by id. */
export function getTaxiway(airport: AirportData, taxiwayId: string): TaxiwayData {
  const taxiway = airport.taxiways.find((t) => t.id === taxiwayId);
  if (!taxiway) {
    throw new Error(`Unknown taxiway "${taxiwayId}" at ${airport.icaoCode}`);
  }
  return taxiway;
}

/** The runway currently in use for departures and arrivals. */
export function getActiveRunway(airport: AirportData): RunwayData {
  // MVP: single runway, so the first is the active one. Multi-runway configurations
  // arrive with wind and runway direction changes.
  const active = airport.runways[0];
  if (!active) {
    throw new Error(`Airport ${airport.icaoCode} has no runways`);
  }
  return active;
}

/** Validate an airport definition, returning a list of problems found. */
export function validateAirport(airport: AirportData): readonly string[] {
  const problems: string[] = [];

  if (airport.runways.length === 0) problems.push('airport has no runways');
  if (airport.gates.length === 0) problems.push('airport has no gates');
  if (airport.taxiways.length === 0) problems.push('airport has no taxiways');

  for (const runway of airport.runways) {
    if (runway.lengthMeters <= 0) problems.push(`${runway.id} has non-positive length`);
    if (runway.widthMeters <= 0) problems.push(`${runway.id} has non-positive width`);
    if (runway.centerlinePath.length < 2) {
      problems.push(`${runway.id} centerline needs at least two points`);
    }
    // Runway designations are two digits, optionally followed by L/C/R for parallel runways.
    if (!/^\d{2}[LRC]?$/.test(runway.designation)) {
      problems.push(
        `${runway.id} designation "${runway.designation}" is not a valid runway number`,
      );
    }
  }

  for (const taxiway of airport.taxiways) {
    if (taxiway.path.length < 2) problems.push(`${taxiway.id} path needs at least two points`);
  }

  // Every gate must connect to a taxiway that exists.
  const taxiwayIds = new Set(airport.taxiways.map((t) => t.id));
  for (const gate of airport.gates) {
    if (!taxiwayIds.has(gate.connectingTaxiway)) {
      problems.push(`${gate.id} connects to unknown taxiway ${gate.connectingTaxiway}`);
    }
  }

  return problems;
}
