export type XY = [number, number];

/** Explicit topology: single and intersecting runways do not need fake parallel ends. */
export interface RunwayEnd {
  id: string;
  reciprocal: string;
  physicalId: string;
  parallel?: string;
}

type Coefficients = [number, number, number, number, number];

/** Scene metadata shared by importers, renderers and airport content. */
export interface AirportProfile {
  icao: string;
  iata: string;
  name: string;
  nameJa: string;
  assetDirectory: string;
  referenceTile: XY;
  tileProjection: { x: Coefficients; z: Coefficients };
  tower: XY;
  runwayEnds: readonly RunwayEnd[];
  standIds: readonly number[];
}

export function validateAirportProfile(profile: AirportProfile): void {
  if (!/^[A-Z]{4}$/.test(profile.icao)) throw new Error('Invalid airport ICAO code');
  if (!/^[a-z0-9-]+$/.test(profile.assetDirectory)) throw new Error('Invalid asset directory');
  const ends = new Map(profile.runwayEnds.map((end) => [end.id, end]));
  if (!ends.size || ends.size !== profile.runwayEnds.length) {
    throw new Error('Duplicate runway end');
  }
  for (const end of ends.values()) {
    const reciprocal = ends.get(end.reciprocal);
    if (
      !reciprocal ||
      reciprocal.id === end.id ||
      reciprocal.reciprocal !== end.id ||
      reciprocal.physicalId !== end.physicalId
    ) {
      throw new Error('Invalid reciprocal for ' + end.id);
    }
    if (end.parallel) {
      const parallel = ends.get(end.parallel);
      if (!parallel || parallel.physicalId === end.physicalId || parallel.parallel !== end.id) {
        throw new Error('Invalid parallel for ' + end.id);
      }
    }
  }
  if (new Set(profile.standIds).size !== profile.standIds.length) {
    throw new Error('Duplicate stand');
  }
  const coordinates = [
    ...profile.referenceTile,
    ...profile.tileProjection.x,
    ...profile.tileProjection.z,
    ...profile.tower,
  ];
  if (!coordinates.every(Number.isFinite)) throw new Error('Invalid airport coordinates');
}

export function runwayEnd(profile: AirportProfile, id: string): RunwayEnd {
  const end = profile.runwayEnds.find((candidate) => candidate.id === id);
  if (!end) throw new Error('Unknown runway ' + id + ' at ' + profile.icao);
  return end;
}

export function airportAsset(profile: AirportProfile, file: string): string {
  return './' + profile.assetDirectory + '/' + file;
}

export function tileToWorld(profile: AirportProfile, u: number, v: number): XY {
  const a = u - profile.referenceTile[0];
  const b = v - profile.referenceTile[1];
  function evaluate([x, y, xx, yy, xy]: Coefficients): number {
    return x * a + y * b + xx * a * a + yy * b * b + xy * a * b;
  }
  return [evaluate(profile.tileProjection.x), evaluate(profile.tileProjection.z)];
}
