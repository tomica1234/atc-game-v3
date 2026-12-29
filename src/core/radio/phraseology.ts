/**
 * ICAO phraseology templates.
 *
 * Every spoken or displayed message is built here, from data rather than string
 * concatenation scattered through the codebase. That keeps phraseology consistent
 * and makes it testable: a wrong clearance wording is a real bug in a game about
 * reading clearances correctly.
 *
 * Note on numbers: aviation says digits individually ("runway three four right",
 * "five thousand feet"), and headings are read as three digits ("heading two seven
 * zero"). The helpers below do that, because writing "34" where a pilot would say
 * "three four" is exactly the kind of detail this game lives on.
 */

import type { Clearance } from '../domain/aircraft-types';
import type { RunwayData } from '../airport/airport-data';

/** How a number is read aloud in phraseology. */
export type NumberStyle = 'digits' | 'standard' | 'feet' | 'heading' | 'knots';

/** Read a runway designation the way a controller says it: "34" → "three four". */
export function speakRunwayDesignation(designation: string): string {
  const words: Record<string, string> = {
    '0': 'zero',
    '1': 'one',
    '2': 'two',
    '3': 'three',
    '4': 'four',
    '5': 'five',
    '6': 'six',
    '7': 'seven',
    '8': 'eight',
    // ICAO reads 9 as "niner", not "nine": the two are easily confused over radio,
    // and "niner" is unambiguous against the German "nein".
    '9': 'niner',
  };

  return designation
    .split('')
    .map((digit) => words[digit] ?? digit)
    .join(' ');
}

/** Read a runway id as its spoken form, including L/R/C suffixes. */
export function speakRunway(runway: RunwayData): string {
  // The designation is the single source of truth for both the number and the L/R/C
  // suffix. Reading the base from `designation` but the suffix from `id` would let a
  // runway whose id and designation disagree speak a hybrid like "three four left".
  const digits = runway.designation.replace(/[^0-9]/g, '');
  const suffixLetter = runway.designation.replace(/[0-9]/g, '').toUpperCase();

  const base = speakRunwayDesignation(digits);

  if (suffixLetter === 'L') return `${base} left`;
  if (suffixLetter === 'R') return `${base} right`;
  if (suffixLetter === 'C') return `${base} center`;

  return base;
}

/** Read a heading as three digits: 90 → "zero niner zero". */
export function speakHeading(heading: number): string {
  const rounded = Math.round(heading) % 360;
  const padded = String(rounded).padStart(3, '0');
  return speakRunwayDesignation(padded);
}

/** Read an altitude in feet: 5000 → "five thousand feet". */
export function speakAltitude(altitudeFeet: number): string {
  const rounded = Math.round(altitudeFeet);

  if (rounded >= 18000) {
    // Flight levels are read as "flight level one eight zero".
    const level = Math.floor(rounded / 100);
    return `flight level ${speakRunwayDesignation(String(level))}`;
  }

  if (rounded >= 1000) {
    const thousands = Math.floor(rounded / 1000);
    const hundreds = Math.round((rounded % 1000) / 100);

    if (hundreds === 0) return `${speakRunwayDesignation(String(thousands))} thousand feet`;
    return `${speakRunwayDesignation(String(thousands))} thousand ${speakRunwayDesignation(
      String(hundreds),
    )} hundred feet`;
  }

  return `${rounded} feet`;
}

/** Read a speed in knots: 250 → "two five zero knots". */
export function speakSpeed(knotsValue: number): string {
  const rounded = Math.round(knotsValue);
  return `${speakRunwayDesignation(String(rounded))} knots`;
}

/** Read a wind direction and speed together. */
export function speakWind(headingDegrees: number, speedKnots: number): string {
  if (Math.round(speedKnots) === 0) return 'wind calm';
  return `wind ${speakHeading(headingDegrees)} at ${speakSpeed(speedKnots)}`;
}

/** A taxiway letter spoken as a word: 'A' → "Alpha". */
const TAXIWAY_WORDS: Record<string, string> = {
  A: 'Alpha',
  B: 'Bravo',
  C: 'Charlie',
  D: 'Delta',
  E: 'Echo',
  F: 'Foxtrot',
  G: 'Golf',
  H: 'Hotel',
  I: 'India',
  J: 'Juliet',
  K: 'Kilo',
  L: 'Lima',
  M: 'Mike',
  N: 'November',
  O: 'Oscar',
  P: 'Papa',
  Q: 'Quebec',
  R: 'Romeo',
  S: 'Sierra',
  T: 'Tango',
  U: 'Uniform',
  V: 'Victor',
  W: 'Whiskey',
  X: 'Xray',
  Y: 'Yankee',
  Z: 'Zulu',
};

/** Speak a taxiway name, expanding letters to the NATO alphabet. */
export function speakTaxiway(name: string): string {
  // Numeric taxiways like "B1" keep the letter spoken and the digit read alone.
  const match = /^([A-Z])(\d+)$/.exec(name);
  if (match) {
    const letter = TAXIWAY_WORDS[match[1]!] ?? match[1]!;
    return `${letter} ${speakRunwayDesignation(match[2]!)}`;
  }

  if (/^[A-Z0-9-]+$/.test(name)) {
    return [...name]
      .filter((character) => character !== '-')
      .map((character) => TAXIWAY_WORDS[character] ?? speakRunwayDesignation(character))
      .join(' ');
  }
  return name;
}

const AIRLINE_TELEPHONY: Record<string, string> = {
  JAL: 'Japan Air',
  JL: 'Japan Air',
  JAIR: 'J Air',
  JTA: 'Jai Ocean',
  NU: 'Jai Ocean',
  ANA: 'All Nippon',
  NH: 'All Nippon',
  AKX: 'Alfa Wing',
  ADO: 'Air Do',
  AIRDO: 'Air Do',
  SKY: 'Skymark',
  BC: 'Skymark',
  '7G': 'Starflyer',
  SFJ: 'Starflyer',
  FDA: 'Fuji Dream',
  '6J': 'Newsky',
  SNJ: 'Newsky',
  APJ: 'Air Peach',
  MM: 'Air Peach',
  JJP: 'Orange Liner',
  GK: 'Orange Liner',
  JST: 'Jetstar',
  JQ: 'Jetstar',
  '5J': 'Cebu Air',
  CEB: 'Cebu Air',
  '7C': 'Jeju Air',
  JJA: 'Jeju Air',
  TWB: 'Tee Way',
  TW: 'Tee Way',
  CPA: 'Cathay',
  KAL: 'Korean Air',
  EVA: 'Eva',
  SIA: 'Singapore',
  THA: 'Thai',
  QTR: 'Qatari',
  UAE: 'Emirates',
  BAW: 'Speedbird',
  AFR: 'Airfrans',
  SWR: 'Swiss',
  THY: 'Turkish',
  VJC: 'Vietjet',
  VJ: 'Vietjet',
  AAR: 'Asiana',
  CAL: 'Dynasty',
  UAL: 'United',
  DAL: 'Delta',
  AAL: 'American',
};

export function speakCallsign(callsign: string): string {
  const match = /^([0-9][A-Z]|[A-Z]+)(\d+)([A-Z]?)$/.exec(callsign);
  if (!match) return callsign;
  const [, airline = '', digits = '', suffix = ''] = match;
  return [
    AIRLINE_TELEPHONY[airline] ?? speakTaxiway(airline),
    speakRunwayDesignation(digits),
    suffix && speakTaxiway(suffix),
  ]
    .filter(Boolean)
    .join(' ');
}

/** Speak a sequence of taxiways: ['A','B'] → "Alpha, Bravo". */
export function speakTaxiwayRoute(names: readonly string[]): string {
  return names.map(speakTaxiway).join(', ');
}

/** Controller instruction phraseology. */
export interface InstructionPhrases {
  pushback(callsign: string): string;
  taxi(callsign: string, destination: string, runway: RunwayData, via: readonly string[]): string;
  holdShort(callsign: string, runway: RunwayData): string;
  takeoff(callsign: string, runway: RunwayData, windHeading: number, windSpeed: number): string;
  landing(callsign: string, runway: RunwayData, windHeading: number, windSpeed: number): string;
  goAround(callsign: string): string;
  continueApproach(callsign: string): string;
  standBy(callsign: string): string;
  heading(callsign: string, heading: number): string;
  altitude(callsign: string, altitudeFeet: number, direction: 'climb' | 'descend'): string;
  speed(callsign: string, knotsValue: number, direction: 'reduce' | 'increase'): string;
  sayAgain(callsign: string): string;
  roger(callsign: string): string;
  wilco(callsign: string): string;
}

/**
 * Build the standard controller phrases.
 *
 * Returned as an object rather than free functions so callers can inject a
 * different phraseology (for example a simplified training mode) without touching
 * call sites.
 */
export function createInstructionPhrases(): InstructionPhrases {
  return {
    pushback(callsign) {
      return `${callsign}, pushback approved`;
    },

    taxi(callsign, destination, runway, via) {
      const route = via.length > 0 ? ` via ${speakTaxiwayRoute(via)}` : '';
      // The destination label is what the pilot asked for ("holding point", "gate");
      // it reads before the runway so the sentence matches real phraseology.
      return `${callsign}, taxi to ${destination} Runway ${speakRunway(runway)}${route}`;
    },

    holdShort(callsign, runway) {
      return `${callsign}, hold short of Runway ${speakRunway(runway)}`;
    },

    takeoff(callsign, runway, windHeading, windSpeed) {
      return `${callsign}, ${speakWind(windHeading, windSpeed)}, Runway ${speakRunway(
        runway,
      )}, cleared for takeoff`;
    },

    landing(callsign, runway, windHeading, windSpeed) {
      return `${callsign}, ${speakWind(windHeading, windSpeed)}, Runway ${speakRunway(
        runway,
      )}, cleared to land`;
    },

    continueApproach(callsign) {
      return `${callsign}, continue approach`;
    },

    standBy(callsign) {
      return `${callsign}, stand by`;
    },

    goAround(callsign) {
      return `${callsign}, go around`;
    },

    heading(callsign, headingDegrees) {
      return `${callsign}, fly heading ${speakHeading(headingDegrees)} degrees`;
    },

    altitude(callsign, altitudeFeet, direction) {
      return `${callsign}, ${direction} and maintain ${speakAltitude(altitudeFeet)}`;
    },

    speed(callsign, knotsValue, direction) {
      return `${callsign}, ${direction} speed to ${speakSpeed(knotsValue)}`;
    },

    sayAgain(callsign) {
      return `${callsign}, say again`;
    },

    roger(callsign) {
      return `${callsign}, roger`;
    },

    wilco(callsign) {
      return `${callsign}, wilco`;
    },
  };
}

/** Pilot request phraseology. */
export interface RequestPhrases {
  pushbackRequest(position: string, callsign: string, stand?: string): string;
  taxiRequest(position: string, callsign: string, destination: string, runway: RunwayData): string;
  readyForDeparture(callsign: string, position?: string, runway?: RunwayData): string;
  informationRequest(position: string, callsign: string, information: string): string;
  vacatedRunway(callsign: string, runway: RunwayData): string;
  reachingFinal(callsign: string, runway: RunwayData, position?: string): string;
}

/** Build the standard pilot request phrases. */
export function createRequestPhrases(): RequestPhrases {
  return {
    pushbackRequest(position, callsign, stand) {
      return `${position}, ${callsign}${stand ? `, stand ${speakTaxiway(stand)}` : ''}, request pushback`;
    },

    taxiRequest(position, callsign, destination, runway) {
      // The pilot names what they want: a runway for departure, or a gate for arrival.
      const target =
        destination.length > 0
          ? `stand ${speakTaxiway(destination)}`
          : `Runway ${speakRunway(runway)}`;
      return `${position}, ${callsign}, request taxi to ${target}`;
    },

    readyForDeparture(callsign, position, runway) {
      const prefix = position ? `${position}, ` : '';
      const location = runway ? `, holding short of runway ${speakRunway(runway)}` : '';
      return `${prefix}${callsign}${location}, ready for departure`;
    },

    informationRequest(position, callsign, information) {
      return `${position}, ${callsign} request ${information}`;
    },

    vacatedRunway(callsign, runway) {
      return `${callsign}, runway ${speakRunway(runway)} vacated`;
    },

    reachingFinal(callsign, runway, position) {
      const prefix = position ? `${position}, ` : '';
      return `${prefix}${callsign}, final runway ${speakRunway(runway)}`;
    },
  };
}

/** Readback phraseology: the pilot repeating a clearance. */
export interface ReadbackPhrases {
  takeoffClearance(callsign: string, runway: RunwayData): string;
  landingClearance(callsign: string, runway: RunwayData): string;
}

/** Build readback phrases. A readback repeats the essential parts of a clearance. */
export function createReadbackPhrases(): ReadbackPhrases {
  return {
    takeoffClearance(callsign, runway) {
      return `Runway ${speakRunway(runway)}, cleared for takeoff, ${callsign}`;
    },

    landingClearance(callsign, runway) {
      return `Runway ${speakRunway(runway)}, cleared to land, ${callsign}`;
    },
  };
}

/**
 * Derive the phraseology implied by a clearance, for readback comparison.
 *
 * The callsign is passed separately because Clearance records what was authorised,
 * not who it was authorised for — the aircraft holds its own identity.
 *
 * Returns null when the clearance does not require a readback in the MVP: only
 * takeoff and landing clearances do (docs/RADIO_SPEC.md §4.1).
 */
export function expectedReadbackFor(
  clearance: Clearance,
  callsign: string,
  runway: RunwayData | null,
  phrases: ReadbackPhrases,
): string | null {
  if (!runway) return null;

  switch (clearance.type) {
    case 'TAKEOFF':
      return phrases.takeoffClearance(callsign, runway);
    case 'LANDING':
      return phrases.landingClearance(callsign, runway);
    default:
      // Taxi, pushback and the rest execute without readback in the MVP.
      return null;
  }
}

/** Position callsigns for an airport. */
export interface PositionCallsigns {
  readonly delivery: string;
  readonly ground: string;
  readonly tower: string;
  readonly departure: string;
  readonly approach: string;
}

/** Build position callsigns from an airport name. */
export function createPositionCallsigns(airportName: string): PositionCallsigns {
  return {
    delivery: `${airportName} Delivery`,
    ground: `${airportName} Ground`,
    tower: `${airportName} Tower`,
    departure: `${airportName} Departure`,
    approach: `${airportName} Approach`,
  };
}
