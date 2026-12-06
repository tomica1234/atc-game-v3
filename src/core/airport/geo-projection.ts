/**
 * Geographic-to-world projection.
 *
 * Converts WGS 84 latitude/longitude into the game's local East-North-Up (ENU)
 * metre coordinates, so real airport data can be authored from published
 * threshold coordinates instead of hand-typed x/y that drift out of agreement
 * with length and heading.
 *
 * The projection is a local tangent-plane approximation: at the scale of an
 * airport (a few kilometres) the difference between this and a full transverse
 * Mercator is well under a metre per kilometre, far below anything the game
 * models. Errors are recorded in docs/RESEARCH.md alongside data sources.
 */

import type { WorldPosition } from '../math/vector2d';
import type { HeadingDegrees } from '../units/angle';
import { normalizeHeading } from '../units/angle';

/** Mean Earth radius in metres (WGS 84 authalic-ish mean). */
const EARTH_RADIUS_M = 6_371_008.8;

/** Degrees to radians. */
function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Radians to degrees. */
function toDegrees(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Project a lat/lon point into local ENU metres relative to an origin.
 *
 * x grows east, y grows north — the same convention as WorldPosition. The
 * equirectangular approximation scales longitude by cos(latitude), which is
 * exact for small extents around the origin latitude.
 */
export function projectLatLon(
  lat: number,
  lon: number,
  originLat: number,
  originLon: number,
): WorldPosition {
  const dLat = toRadians(lat - originLat);
  const dLon = toRadians(lon - originLon);

  const x = dLon * EARTH_RADIUS_M * Math.cos(toRadians(originLat));
  const y = dLat * EARTH_RADIUS_M;

  return { x, y };
}

/** Inverse of projectLatLon: world metres back to lat/lon. */
export function unprojectLatLon(
  position: WorldPosition,
  originLat: number,
  originLon: number,
): { lat: number; lon: number } {
  const lat = originLat + toDegrees(position.y / EARTH_RADIUS_M);
  const lon = originLon + toDegrees(position.x / (EARTH_RADIUS_M * Math.cos(toRadians(originLat))));

  return { lat, lon };
}

/**
 * True bearing from point a to point b in world metres.
 *
 * Compass convention: 0° north, increasing clockwise. Uses the ENU axes where
 * x is east and y is north, so bearing = atan2(east, north).
 */
export function trueBearing(from: WorldPosition, to: WorldPosition): HeadingDegrees {
  const dx = to.x - from.x;
  const dy = to.y - from.y;

  return normalizeHeading(toDegrees(Math.atan2(dx, dy)));
}

/** Great-circle-ish distance between two lat/lon points, metres. */
export function haversineDistanceM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLon / 2) ** 2;

  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}
