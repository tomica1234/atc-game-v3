/**
 * Autonomous pilot requests.
 *
 * Aircraft generate their own radio traffic from their state: a aircraft at the gate
 * asks for pushback, one lined up on the runway says it is ready, one arriving asks
 * for landing clearance. This is what makes the game a management problem rather than
 * a reflex test — requests arrive whether or not the player is watching, and the
 * player decides which to answer first.
 *
 * Requests are generated from state, not scripted: the same situation always produces
 * the same request, so scenarios stay reproducible.
 */

import type { AircraftId, AircraftState, Clearance } from '../domain/aircraft-types';
import type { RunwayData } from '../airport/airport-data';
import type { Seconds } from '../units/time';
import { isGroundPhase } from '../domain/aircraft-types';
import { knots } from '../units/speed';
import type { RequestPhrases, PositionCallsigns } from './phraseology';
import { buildMessage, type MessageIdGenerator, type RadioMessage } from './radio-message';

/** Which control position a request is addressed to. */
export type RequestTargetPosition = 'DELIVERY' | 'GROUND' | 'TOWER' | 'DEPARTURE' | 'APPROACH';

/** A pilot request awaiting the controller's response. */
export interface PilotRequest {
  readonly id: string;
  readonly aircraftId: AircraftId;
  readonly callsign: string;
  /** What the pilot wants. */
  readonly kind: RequestKind;
  readonly message: RadioMessage;
  /** Simulation time the request was made. */
  readonly atSeconds: Seconds;
  /** Position the request is addressed to. */
  readonly targetPosition: RequestTargetPosition;
}

/** The kinds of request a pilot can make. */
export type RequestKind =
  'PUSHBACK' | 'TAXI' | 'TAKEOFF_READY' | 'LANDING_CLEARANCE' | 'INFORMATION';

/** Generator options. */
export interface RequestGeneratorOptions {
  readonly phrases: RequestPhrases;
  /** Read position callsigns lazily so an airport switch takes effect immediately. */
  readonly positions: () => PositionCallsigns;
  readonly ids: MessageIdGenerator;
}

/** How long a pilot waits before asking again, seconds. */
export const REQUEST_RETRY_SECONDS = 30;

/** Distance from the runway threshold at which an aircraft reports final, metres. */
export const FINAL_REPORT_DISTANCE_M = 9260; // ~5 NM

/**
 * Generates pilot requests from aircraft state.
 *
 * The generator is stateless apart from its id counter: it reads the current world and
 * decides what a pilot in that situation would say. That keeps it testable and means
 * a request can never contradict the aircraft's actual phase.
 */
export class RequestGenerator {
  private readonly phrases: RequestPhrases;
  private readonly getPositions: () => PositionCallsigns;
  private readonly ids: MessageIdGenerator;

  /** Requests already emitted, keyed to avoid duplicates. */
  private readonly emitted = new Map<string, Seconds>();
  /** Fuel emergencies are declared once at initial contact, then handled as normal requests. */
  private readonly declaredEmergencies = new Set<AircraftId>();

  constructor(options: RequestGeneratorOptions) {
    this.phrases = options.phrases;
    this.getPositions = options.positions;
    this.ids = options.ids;
  }

  /** Position callsign for a target position. */
  private positionName(target: RequestTargetPosition): string {
    switch (target) {
      case 'DELIVERY':
        return this.getPositions().delivery;
      case 'GROUND':
        return this.getPositions().ground;
      case 'TOWER':
        return this.getPositions().tower;
      case 'DEPARTURE':
        return this.getPositions().departure;
      case 'APPROACH':
        return this.getPositions().approach;
    }
  }

  /**
   * Decide what requests an aircraft would make right now.
   *
   * Returns at most one request per aircraft: a pilot does not ask for pushback and
   * landing clearance simultaneously, and emitting several would flood the queue.
   */
  considerAircraft(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    const clearance = aircraft.clearance?.type;
    const waitingOnApproach = aircraft.phase === 'FINAL_APPROACH' && clearance === 'APPROACH';
    const waitingAtRunway = aircraft.phase === 'WAITING_BEFORE_RUNWAY' && clearance === 'TAXI';
    if (clearance && !waitingOnApproach && !waitingAtRunway) return null;

    const candidate = this.deriveRequest(aircraft, runway, nowSeconds);
    if (!candidate) return null;

    // Suppress repeats: the same request from the same aircraft is only made once per
    // retry window. Without this a parked aircraft would ask for pushback every tick.
    const key = `${aircraft.id}:${candidate.kind}`;
    const lastEmitted = this.emitted.get(key);

    if (lastEmitted !== undefined && nowSeconds - lastEmitted < REQUEST_RETRY_SECONDS) {
      return null;
    }

    this.emitted.set(key, nowSeconds);
    return candidate;
  }

  /** Derive the single most appropriate request for an aircraft's current state. */
  private deriveRequest(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    // Priority order matters: a departing aircraft at the holding point wants to take
    // off, not to taxi again.
    const derived =
      this.tryEmergencyDeclaration(aircraft, nowSeconds) ??
      this.tryTakeoffReady(aircraft, runway, nowSeconds) ??
      this.tryPushback(aircraft, nowSeconds) ??
      this.tryTaxi(aircraft, runway, nowSeconds) ??
      this.tryLandingClearance(aircraft, runway, nowSeconds);

    return derived;
  }

  /** Declare an inbound fuel emergency on initial contact, before the aircraft reaches final. */
  private tryEmergencyDeclaration(
    aircraft: AircraftState,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    if (aircraft.operation !== 'ARRIVAL' || aircraft.fuelState !== 'EMERGENCY') return null;
    if (this.declaredEmergencies.has(aircraft.id)) return null;
    const inbound =
      aircraft.phase === 'EN_ROUTE_ARRIVAL' ||
      aircraft.phase === 'DESCENT' ||
      aircraft.phase === 'APPROACH';
    if (!inbound) return null;

    this.declaredEmergencies.add(aircraft.id);
    const requestId = this.ids.take();
    const to = this.positionName('APPROACH');

    return {
      id: requestId,
      aircraftId: aircraft.id,
      callsign: aircraft.callsign,
      kind: 'INFORMATION',
      atSeconds: nowSeconds,
      targetPosition: 'APPROACH',
      message: buildMessage(requestId, {
        type: 'PILOT_REQUEST',
        from: aircraft.callsign,
        to,
        section: 'APPROACH',
        text: `MAYDAY, MAYDAY, MAYDAY, FUEL, ${aircraft.callsign}, request immediate landing.`,
        textJa: `メーデー、メーデー、メーデー、フューエル。${aircraft.callsign}、直ちに着陸を要求。`,
        atSeconds: nowSeconds,
        priority: 'EMERGENCY',
        aircraftId: aircraft.id,
      }),
    };
  }

  /** A departing aircraft lined up and stopped asks for takeoff clearance. */
  private tryTakeoffReady(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    if (aircraft.phase !== 'WAITING_BEFORE_RUNWAY') return null;
    if (!runway) return null;

    const text = this.phrases.readyForDeparture(
      aircraft.callsign,
      this.positionName('TOWER'),
      runway,
    );

    // One id for both the request and its message, so a UI can correlate them.
    const requestId = this.ids.take();

    return {
      id: requestId,
      aircraftId: aircraft.id,
      callsign: aircraft.callsign,
      kind: 'TAKEOFF_READY',
      atSeconds: nowSeconds,
      targetPosition: 'TOWER',
      message: buildMessage(requestId, {
        type: 'PILOT_REQUEST',
        from: aircraft.callsign,
        to: this.positionName('TOWER'),
        section: 'TOWER',
        text,
        textJa: `滑走路 ${runway.designation} 手前で待機中。出発準備完了。`,
        atSeconds: nowSeconds,
        priority: 'URGENT',
        aircraftId: aircraft.id,
      }),
    };
  }

  /** An aircraft parked at a gate asks for pushback. */
  private tryPushback(aircraft: AircraftState, nowSeconds: Seconds): PilotRequest | null {
    if (aircraft.phase !== 'AT_GATE') return null;

    const stand = aircraft.assignedGate?.replace(/^GATE_/, '');
    const text = this.phrases.pushbackRequest(
      this.positionName('GROUND'),
      aircraft.callsign,
      stand,
    );

    // One id for both the request and its message, so a UI can correlate them.
    const requestId = this.ids.take();

    return {
      id: requestId,
      aircraftId: aircraft.id,
      callsign: aircraft.callsign,
      kind: 'PUSHBACK',
      atSeconds: nowSeconds,
      targetPosition: 'GROUND',
      message: buildMessage(requestId, {
        type: 'PILOT_REQUEST',
        from: aircraft.callsign,
        to: this.positionName('GROUND'),
        section: 'GROUND',
        text,
        textJa: `${stand ? `スポット ${stand} から` : ''}プッシュバックを要求。`,
        atSeconds: nowSeconds,
        priority: 'NORMAL',
        aircraftId: aircraft.id,
      }),
    };
  }

  /** An aircraft that has pushed back asks for taxi to the runway. */
  private tryTaxi(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    if (aircraft.phase !== 'PUSHBACK' && aircraft.phase !== 'TAXI_OUT') return null;
    if (aircraft.taxiRouteNodeIds?.length) return null;
    if (!runway) return null;

    const text = this.phrases.taxiRequest(
      this.positionName('GROUND'),
      aircraft.callsign,
      '',
      runway,
    );

    // One id for both the request and its message, so a UI can correlate them.
    const requestId = this.ids.take();

    return {
      id: requestId,
      aircraftId: aircraft.id,
      callsign: aircraft.callsign,
      kind: 'TAXI',
      atSeconds: nowSeconds,
      targetPosition: 'GROUND',
      message: buildMessage(requestId, {
        type: 'PILOT_REQUEST',
        from: aircraft.callsign,
        to: this.positionName('GROUND'),
        section: 'GROUND',
        text,
        textJa: `滑走路 ${runway.designation} への地上走行を要求。`,
        atSeconds: nowSeconds,
        priority: 'NORMAL',
        aircraftId: aircraft.id,
      }),
    };
  }

  /** An arriving aircraft on short final asks to land. */
  private tryLandingClearance(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): PilotRequest | null {
    if (aircraft.phase !== 'FINAL_APPROACH') return null;
    if (!runway) return null;

    const emergencyFuel = aircraft.fuelState === 'EMERGENCY';
    const text = emergencyFuel
      ? `${aircraft.callsign}, final runway ${runway.designation}, request immediate landing.`
      : this.phrases.reachingFinal(aircraft.callsign, runway, this.positionName('TOWER'));

    // One id for both the request and its message, so a UI can correlate them.
    const requestId = this.ids.take();

    return {
      id: requestId,
      aircraftId: aircraft.id,
      callsign: aircraft.callsign,
      kind: 'LANDING_CLEARANCE',
      atSeconds: nowSeconds,
      targetPosition: 'TOWER',
      message: buildMessage(requestId, {
        type: 'PILOT_REQUEST',
        from: aircraft.callsign,
        to: this.positionName('TOWER'),
        section: 'TOWER',
        text,
        textJa: emergencyFuel
          ? `最終進入中。滑走路 ${runway.designation} に直ちに着陸を要求。`
          : `滑走路 ${runway.designation} へ最終進入中。`,
        atSeconds: nowSeconds,
        priority: emergencyFuel ? 'EMERGENCY' : 'URGENT',
        aircraftId: aircraft.id,
      }),
    };
  }

  /** Build a report that an aircraft has vacated the runway. */
  buildVacatedReport(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): RadioMessage | null {
    if (!runway) return null;

    return buildMessage(this.ids.take(), {
      type: 'PILOT_REPORT',
      from: aircraft.callsign,
      to: this.getPositions().tower,
      section: 'TOWER',
      text: this.phrases.vacatedRunway(aircraft.callsign, runway),
      textJa: `滑走路 ${runway.designation} から離脱。`,
      atSeconds: nowSeconds,
      priority: 'NORMAL',
      aircraftId: aircraft.id,
    });
  }

  /** Build a report that an aircraft is on short final. */
  buildFinalReport(
    aircraft: AircraftState,
    runway: RunwayData | null,
    nowSeconds: Seconds,
  ): RadioMessage | null {
    if (!runway) return null;

    return buildMessage(this.ids.take(), {
      type: 'PILOT_REPORT',
      from: aircraft.callsign,
      to: this.getPositions().tower,
      text: this.phrases.reachingFinal(aircraft.callsign, runway),
      textJa: `滑走路 ${runway.designation} へ最終進入中。`,
      atSeconds: nowSeconds,
      priority: 'NORMAL',
      aircraftId: aircraft.id,
    });
  }

  deferRetry(request: PilotRequest, now: Seconds): void {
    this.emitted.set(`${request.aircraftId}:${request.kind}`, now);
  }

  /** Forget emission history, for a reset. */
  reset(): void {
    this.emitted.clear();
    this.declaredEmergencies.clear();
    this.ids.reset();
  }
}

/**
 * The clearance that answers a given request, or null when the request needs no
 * clearance.
 *
 * Kept here rather than in the engine so the mapping between request and response is
 * stated once and can be tested directly.
 */
export function clearanceForRequest(
  request: PilotRequest,
  runwayId: string,
  issuedAt: Seconds,
): Clearance | null {
  switch (request.kind) {
    case 'TAKEOFF_READY':
      return { type: 'TAKEOFF', runway: runwayId, issuedAt };
    case 'LANDING_CLEARANCE':
      return { type: 'LANDING', runway: runwayId, issuedAt };
    default:
      // Pushback and taxi requests are answered by the engine's command handlers.
      return null;
  }
}

/** True when an aircraft is slow enough to be considered stopped on the ground. */
export function isGroundStopped(aircraft: AircraftState): boolean {
  return aircraft.speed <= knots(5);
}

/** True when a request concerns ground movement. */
export function isGroundRequest(request: PilotRequest): boolean {
  return request.targetPosition === 'GROUND' || request.targetPosition === 'DELIVERY';
}

/** Re-exported for callers that need to filter by phase without importing both. */
export { isGroundPhase };
