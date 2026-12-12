/**
 * Runway construction from geographic endpoints.
 *
 * Instead of hand-typing threshold/departure-end coordinates, length and heading
 * separately — which is how the first Itami definition ended up with a 320°
 * designation over a 135° axis — a runway is described by its two published
 * threshold lat/lon points plus width, and everything else (length, true and
 * magnetic headings, centreline, runway number) is derived from those coordinates.
 *
 * Sources for the input data are recorded in docs/RESEARCH.md with acquisition
 * dates; this module only does geometry.
 */

import type { WorldPosition } from '../math/vector2d';
import { degrees, runwayNumberFromMagneticHeading, trueToMagnetic } from '../units/angle';
import type { RunwayData, ExitTaxiway, HoldingPosition } from './airport-data';
import type { RunwayId } from '../domain/aircraft-types';
import { projectLatLon, trueBearing } from './geo-projection';

/** Geographic description of one runway end. */
export interface RunwayEndGeo {
  readonly lat: number;
  readonly lon: number;
}

/** Input for buildRunway: everything published about a runway strip. */
export interface RunwayBuildInput {
  readonly id: RunwayId;
  /** Designation suffix for parallel runways, e.g. "L" or "R". Empty for single. */
  readonly designationSuffix?: '' | 'L' | 'C' | 'R';

  /** The low-numbered end (e.g. 14) and the high-numbered end (e.g. 32). */
  readonly lowEnd: RunwayEndGeo;
  readonly highEnd: RunwayEndGeo;

  readonly widthMeters: number;
  /** Shared world-coordinate origin when several runways use the same layout. */
  readonly origin?: RunwayEndGeo;

  /** Magnetic variation at the airport, degrees (west negative). */
  readonly magneticVariation: number;

  /** ILS frequency and glide path angle when equipped. */
  readonly ilsFrequency?: number;
  readonly glidePathAngle?: number;
}

/**
 * Build a RunwayData from two geographic ends.
 *
 * The axis runs from the low end to the high end. The "threshold" in this engine's
 * convention is where arrivals touch down, which for the 32 direction is the HIGH
 * end (aircraft land flying toward lower numbers... no — they land in the 32
 * direction, touching down at the low-numbered end of that direction of travel).
 * Concretely: an aircraft landing on runway 32 flies from the low end toward the
 * high end and touches down near the LOW end's approach; the threshold for the 32
 * direction is therefore at the low end, and the departure end (where a 32 takeoff
 * lifts off) is at the high end. The reciprocal 14 direction reverses both.
 *
 * Length, headings and the centreline are computed from the two points; the runway
 * number is derived from the magnetic heading so designation and geometry cannot
 * disagree.
 */
export function buildRunway(input: RunwayBuildInput): RunwayData {
  const origin = input.origin ?? input.lowEnd;

  // Project both ends into the airport's shared ENU coordinates.
  const lowLocal = projectLatLon(input.lowEnd.lat, input.lowEnd.lon, origin.lat, origin.lon);
  const highLocal = projectLatLon(input.highEnd.lat, input.highEnd.lon, origin.lat, origin.lon);

  const lengthMeters = Math.hypot(highLocal.x - lowLocal.x, highLocal.y - lowLocal.y);

  // The runway number describes the direction of travel on LANDING. The engine's
  // threshold is where arrivals touch down, so for a runway whose low geographic end
  // is the 14 end (bearing ~135° true from it toward the high end), landing in the 32
  // direction starts at the HIGH end and rolls toward the LOW end: threshold = high
  // end, departure end = low end, and the heading/number follow that direction.
  const landingDirectionTrue = trueBearing(highLocal, lowLocal);
  const landingDirectionMagnetic = trueToMagnetic(landingDirectionTrue, input.magneticVariation);

  // The runway number must match the derived magnetic heading of the landing
  // direction; if published data disagrees we keep the geometry and let the number
  // follow it. This is the whole point of deriving instead of typing.
  const landingDesignation = runwayNumberFromMagneticHeading(landingDirectionMagnetic);
  const designation = `${landingDesignation}${input.designationSuffix ?? ''}`;

  const thresholdPosition: WorldPosition = { ...highLocal };
  const departureEndPosition: WorldPosition = { ...lowLocal };

  return {
    id: input.id,
    designation,
    physicalHeadingTrue: degrees((Number(landingDirectionTrue) + 360) % 360),
    magneticHeading: landingDirectionMagnetic,
    lengthMeters,
    widthMeters: input.widthMeters,
    thresholdPosition,
    departureEndPosition,
    centerlinePath: [thresholdPosition, departureEndPosition],
    exitTaxiways: [],
    holdingPositions: [],
    ...(input.ilsFrequency !== undefined ? { ilsFrequency: input.ilsFrequency } : {}),
    glidePathAngle: input.glidePathAngle ?? 3.0,
  };
}

/**
 * Place exit taxiways and holding positions along a built runway.
 *
 * Positions are fractions of the centreline (0 at threshold, 1 at departure end)
 * offset perpendicular to the axis, so they follow whatever geometry the endpoints
 * produce rather than being typed in world coordinates.
 */
export function addRunwayFurniture(
  runway: RunwayData,
  options: {
    readonly exits: readonly { fraction: number; name: string }[];
    /** Fraction along the centreline where holding points sit (approach side). */
    readonly holdFraction: number;
    readonly holdOffsetMeters: number;
  },
): RunwayData {
  const threshold = runway.thresholdPosition;
  const farEnd = runway.departureEndPosition;

  const axisX = farEnd.x - threshold.x;
  const axisY = farEnd.y - threshold.y;
  const length = Math.hypot(axisX, axisY);

  // Unit vectors along and perpendicular (to the right of travel) to the axis.
  const ux = axisX / length;
  const uy = axisY / length;
  const px = -uy;
  const py = ux;

  const exitTaxiways: ExitTaxiway[] = options.exits.map((exit) => ({
    position: {
      x: threshold.x + ux * length * exit.fraction,
      y: threshold.y + uy * length * exit.fraction,
    },
    // Angle off the centreline is 90° for a standard rapid-exit style link.
    angle: 90,
    name: exit.name,
  }));

  const holdingPositions: HoldingPosition[] = [
    {
      position: {
        x: threshold.x + ux * length * options.holdFraction + px * options.holdOffsetMeters,
        y: threshold.y + uy * length * options.holdFraction + py * options.holdOffsetMeters,
      },
      runwayId: runway.id,
      side: 'RIGHT',
      name: 'A1',
    },
    {
      position: {
        x: threshold.x + ux * length * options.holdFraction - px * options.holdOffsetMeters,
        y: threshold.y + uy * length * options.holdFraction - py * options.holdOffsetMeters,
      },
      runwayId: runway.id,
      side: 'LEFT',
      name: 'A2',
    },
  ];

  return { ...runway, exitTaxiways, holdingPositions };
}
