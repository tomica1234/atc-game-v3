/**
 * Turning a scenario schedule entry into a live AircraftState.
 *
 * Kept out of the engine so the mapping from "what the scenario says" to "what the
 * simulation holds" is stated in one place and can be tested directly.
 */

import type { AircraftState, ControlSection, FuelState } from '../domain/aircraft-types';
import type { AirportData } from '../airport/airport-data';
import type { Seconds } from '../units/time';
import { seconds } from '../units/time';
import { altitudeMSL } from '../units/altitude';
import { verticalSpeedFPM } from '../units/speed';
import type { SpawnPlacement } from './scenario-manager';
import type { AircraftScheduleEntry } from './scenario-schema';

/** Map a scenario fuel state to the simulation's enum. */
function toFuelState(state: AircraftScheduleEntry['fuelState']): FuelState {
  // The scenario vocabulary and the simulation's agree, so this is a direct mapping;
  // the function exists so a future divergence is a one-line change.
  switch (state) {
    case 'FULL':
      return 'FULL';
    case 'LOW':
      return 'LOW';
    case 'EMERGENCY':
      return 'EMERGENCY';
    case 'NORMAL':
    default:
      return 'NORMAL';
  }
}

/** Which control section an aircraft belongs to when it appears. */
function initialControlSection(operation: AircraftScheduleEntry['operation']): ControlSection {
  // A departure starts on the ground under Ground; an arrival enters airborne and is
  // handed to Approach once it is close enough to be sequenced.
  return operation === 'DEPARTURE' ? 'GROUND' : 'APPROACH';
}

/**
 * Build the initial AircraftState for a scheduled entry.
 *
 * The placement carries position, altitude, speed and heading; everything else is
 * derived from the airport and the entry's own schedule times.
 */
export function makeScenarioAircraft(
  entry: AircraftScheduleEntry,
  placement: SpawnPlacement,
  airport: AirportData,
): AircraftState {
  const scheduledDeparture = seconds(entry.scheduledDeparture ?? 0);
  const scheduledArrival = seconds(entry.scheduledArrival ?? 0);

  return {
    id: entry.aircraftId,
    callsign: entry.callsign,
    type: entry.type,

    position: placement.position,
    altitude: placement.altitude,
    speed: placement.speed,
    heading: placement.heading,
    verticalSpeed: verticalSpeedFPM(0),

    targetSpeed: null,
    targetHeading: null,

    // Departures start parked; arrivals start inbound. The operation is carried through to the state
    // so objectives and scoring can tell the two apart without consulting the schedule again.
    phase: entry.operation === 'DEPARTURE' ? 'AT_GATE' : 'EN_ROUTE_ARRIVAL',
    operation: entry.operation,

    controlSection: initialControlSection(entry.operation),

    clearance: null,
    // Assign a runway appropriate for this aircraft's operation. Departures get the first
    // active runway; arrivals get the last active runway (or first if only one). This gives
    // parallel operations a sensible default without hardcoding specific runway ids.
    assignedRunway: resolveInitialRunway(airport, entry.operation),
    taxiRouteNodeIds: null,

    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    approachCleared: false,
    stabilisedOnFinal: false,

    // Arrivals carry the stand they are bound for so the landing coordinator can route them from
    // the runway after touchdown. Departures start at their own gate instead.
    assignedGate:
      entry.operation === 'ARRIVAL' ? (entry.arrivalGate ?? null) : (entry.initialGate ?? null),

    departureAirport: airport.icaoCode,
    destinationAirport: entry.operation === 'DEPARTURE' ? 'RJTT' : airport.icaoCode,

    scheduledDeparture,
    scheduledArrival,

    isSelected: false,
    hasPendingRequest: false,

    fuelState: toFuelState(entry.fuelState),

    // Arrivals are given a target altitude so they begin descending on their own once the scenario
    // starts them. Departures start parked and must not be given one — an aircraft with a climb
    // target while still at the gate would start climbing in place. The takeoff clearance sets the
    // climb target when the aircraft is actually rolling.
    targetAltitude: entry.operation === 'ARRIVAL' ? altitudeMSL(airport.elevationFT) : null,
  };
}

/** True when an entry describes a departing aircraft. */
/**
 * Resolve the initial runway assignment for a newly spawned aircraft.
 *
 * Departures use the first active runway; arrivals use the last active runway so that
 * parallel operations have naturally separated strips. Falls back to the airport's first
 * runway when no active runways are configured.
 */
function resolveInitialRunway(
  airport: { readonly runways: readonly { readonly id: string }[] },
  operation: 'DEPARTURE' | 'ARRIVAL',
): string | null {
  if (airport.runways.length === 0) return null;
  if (airport.runways.length === 1) return airport.runways[0]!.id;

  // Multiple runways: departures use the first, arrivals use the last.
  return operation === 'DEPARTURE'
    ? airport.runways[0]!.id
    : airport.runways[airport.runways.length - 1]!.id;
}

export function isDepartureEntry(entry: AircraftScheduleEntry): boolean {
  return entry.operation === 'DEPARTURE';
}

/** The scheduled time that matters for an entry, in seconds. */
export function scheduledTimeFor(entry: AircraftScheduleEntry): Seconds {
  return entry.operation === 'DEPARTURE'
    ? seconds(entry.scheduledDeparture ?? 0)
    : seconds(entry.scheduledArrival ?? 0);
}
