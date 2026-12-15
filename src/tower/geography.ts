import { activeAirport, airportAsset } from '../content/airports';
import type { XY } from './itami';

export interface Streets {
  road: [number, number, XY[]][];
  river: XY[];
  park: XY[];
}

// Both renderers share geographic data, even on devices that never load Three.js.
let network: Promise<Streets> | undefined;
export function surroundings(): Promise<Streets> {
  return (network ??= fetch(airportAsset(activeAirport, 'streets.json')).then(async (response) => {
    if (!response.ok) throw new Error('Missing Senri river and road geometry');
    return (await response.json()) as Streets;
  }));
}
