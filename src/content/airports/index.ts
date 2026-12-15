import { RJOO_PROFILE } from './rjoo';
import { validateAirportProfile, type AirportProfile } from './types';

const profiles: ReadonlyMap<string, AirportProfile> = new Map([[RJOO_PROFILE.icao, RJOO_PROFILE]]);
for (const profile of profiles.values()) validateAirportProfile(profile);

export function airportProfile(icao: string): AirportProfile {
  const profile = profiles.get(icao);
  if (!profile) throw new Error('Unknown 3D airport: ' + icao);
  return profile;
}

export function listAirportProfiles(): readonly AirportProfile[] {
  return [...profiles.values()];
}

/** Compatibility adapter until the tower UI and simulator accept an airport session. */
export const activeAirport = RJOO_PROFILE;
export { airportAsset, runwayEnd, tileToWorld, validateAirportProfile, worldToTile } from './types';
