/**
 * Airport registry.
 *
 * Resolves a scenario's `airportId` to an AirportData definition. Scenarios and the
 * engine reference airports by id only; nothing imports a specific airport constant
 * to decide which field it is running at. Adding Haneda or Narita later means adding
 * one entry here — no engine or renderer changes.
 */

import type { AirportData } from './airport-data';
import { SAKURA_AIRPORT } from './airport-data';
import { ITAMI_AIRPORT } from './itami-airport';

/** All airports known to the game, keyed by ICAO code. */
const REGISTRY: ReadonlyMap<string, AirportData> = new Map([
  [SAKURA_AIRPORT.icaoCode, SAKURA_AIRPORT],
  [ITAMI_AIRPORT.icaoCode, ITAMI_AIRPORT],
]);

/** Fallback when a scenario names an unknown airport id. */
export const DEFAULT_AIRPORT_ID = SAKURA_AIRPORT.icaoCode;

/**
 * Look up an airport by ICAO code.
 *
 * Unknown ids fall back to the default airport rather than throwing: a scenario with
 * a typo still runs, and the mismatch is visible in the top bar instead of crashing
 * the game before the player can read it.
 */
export function getAirport(icaoCode: string): AirportData {
  return REGISTRY.get(icaoCode) ?? SAKURA_AIRPORT;
}

/** True when the id names a registered airport. */
export function hasAirport(icaoCode: string): boolean {
  return REGISTRY.has(icaoCode);
}

/** Every registered airport, for stage-selection UIs and tests. */
export function listAirports(): readonly AirportData[] {
  return [...REGISTRY.values()];
}
