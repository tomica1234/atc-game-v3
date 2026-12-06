/**
 * The command bus: validates instructions, then applies them to aircraft state.
 *
 * Two phases, deliberately. Validation is synchronous so the UI gets an answer immediately
 * and a rejected instruction changes nothing. Execution happens on the next tick, so every
 * state change lands at a tick boundary rather than mid-physics — which is what keeps a
 * replay reproducible.
 *
 * The bus owns translation between the game's vocabulary (`ATCCommand`) and the engine's
 * (`Command`). Keeping that boundary explicit means physics never has to know what a
 * "clearance" is.
 */

import type { AircraftId, Clearance, FlightPhase, RunwayId } from '../domain/aircraft-types';
import type { AircraftManager } from '../domain/aircraft-manager';
import type { AirportData } from '../airport/airport-data';
import type { RunwayController } from '../airport/runway-controller';
import type { TaxiwayGraph } from '../airport/taxiway-graph';
import { holdingPointNodeId } from '../airport/taxiway-graph';
import type { Seconds } from '../units/time';
import { altitudeMSL } from '../units/altitude';
import type { RadioSystem } from '../radio/radio-system';
import {
  speakRunway,
  speakHeading,
  speakAltitude,
  speakSpeed,
  speakWind,
  speakTaxiway,
} from '../radio/phraseology';
import {
  validateCommand,
  type ValidationContext,
  type ValidationResult,
} from './command-validator';
import type { ATCCommand, CommandExecutionRecord, RejectionMessage } from './atc-command';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** What the bus needs to do its job. Injected so it can be tested without an engine. */
export interface CommandBusOptions {
  readonly manager: AircraftManager;
  readonly airport: AirportData;
  readonly taxiwayGraph: TaxiwayGraph;
  readonly runwayController: RunwayController;
  /** Current simulation time, read at command-issue time. */
  readonly nowSeconds: () => Seconds;
  /** Radio system for transmitting the controller's phraseology. */
  readonly radio?: RadioSystem;
}

/** A state change the bus wants applied on the next tick. */
export interface PendingChange {
  readonly aircraftId: AircraftId;
  /** Clearance to install, or null to remove the existing one. */
  readonly clearance: Clearance | null;
  /** Phase to move to, when the instruction implies one. */
  readonly phase?: FlightPhase;
  /** Marks the aircraft as cleared for its approach. */
  readonly approachCleared?: boolean;
  /** Taxi route node ids, for a taxi clearance. */
  readonly routeNodeIds?: readonly string[];
  /** Radio text to transmit once the change lands. */
  readonly phraseology?: string;
  /** Target speed in knots, when the instruction assigns one. */
  readonly targetSpeedKnots?: number;
  /** Target altitude in feet MSL, when the instruction assigns one. */
  readonly targetAltitudeFT?: number;
  /** Target heading in degrees true, when the instruction assigns one. */
  readonly targetHeadingDegrees?: number;
  /** Repositioned world position, when the instruction moves the aircraft. */
  readonly position?: { readonly x: number; readonly y: number };
  /** Freeze or release taxi movement, for stop/resume instructions. */
  readonly taxiStopped?: boolean;
  /**
   * The runway this instruction assigns to the aircraft.
   *
   * A takeoff or landing clearance names a runway; without writing it back to the aircraft the
   * phase transitions and approach guidance keep using whatever runway was assigned at spawn,
   * which on a multi-runway airport is wrong for every operation that does not use the first one.
   */
  readonly assignedRunway?: RunwayId;
}

/** The result of issuing a command, including what will happen next tick. */
export interface IssuedCommand {
  readonly accepted: boolean;
  readonly rejection?: RejectionMessage;
  /** The change to apply on the next tick, when accepted. */
  readonly change?: PendingChange;
}

// ---------------------------------------------------------------------------
// The bus
// ---------------------------------------------------------------------------

/**
 * Validates and translates ATC commands.
 *
 * The bus never mutates aircraft state itself. It produces `PendingChange` records that
 * the engine applies at a tick boundary, which keeps validation and execution cleanly
 * separated and makes the whole layer testable without running physics.
 */
export class CommandBus {
  private readonly manager: AircraftManager;
  private airport: AirportData;
  private taxiwayGraph: TaxiwayGraph;
  private readonly runwayController: RunwayController;
  private readonly nowSeconds: () => Seconds;
  private readonly radio: RadioSystem | null;

  /** Audit trail, in issue order. */
  private readonly history: CommandExecutionRecord[] = [];

  /** Swap airport and graph when the engine switches airports. */
  reconfigure(options: { airport: AirportData; taxiwayGraph: TaxiwayGraph }): void {
    this.airport = options.airport;
    this.taxiwayGraph = options.taxiwayGraph;
  }

  constructor(options: CommandBusOptions) {
    this.manager = options.manager;
    this.airport = options.airport;
    this.taxiwayGraph = options.taxiwayGraph;
    this.runwayController = options.runwayController;
    this.nowSeconds = options.nowSeconds;
    this.radio = options.radio ?? null;
  }

  /** Commands issued so far, oldest first. */
  get historyRecords(): readonly CommandExecutionRecord[] {
    return this.history;
  }

  /** How many commands were accepted. */
  get acceptedCount(): number {
    return this.history.filter((record) => record.result.accepted !== false).length;
  }

  /** How many commands were rejected. */
  get rejectedCount(): number {
    return this.history.length - this.acceptedCount;
  }

  /** Build the validation context from current state. */
  private context(): ValidationContext {
    return {
      manager: this.manager,
      airport: this.airport,
      taxiwayGraph: this.taxiwayGraph,
      runwayController: this.runwayController,
      nowSeconds: this.nowSeconds(),
    };
  }

  /** Validate a command without issuing it. */
  check(command: ATCCommand): ValidationResult {
    return validateCommand(command, this.context());
  }

  /**
   * Issue a command.
   *
   * Returns immediately. On acceptance the caller receives the change to apply next tick;
   * on rejection nothing is queued and the reason explains what to do instead.
   */
  issue(command: ATCCommand): IssuedCommand {
    const atSeconds = this.nowSeconds();

    const validation = validateCommand(command, this.context());

    if (!validation.valid) {
      const record: CommandExecutionRecord = {
        command,
        result: { accepted: false, rejection: validation.rejection },
        atSeconds: atSeconds,
      };

      this.history.push(record);

      return { accepted: false, rejection: validation.rejection };
    }

    const change = this.translate(command, atSeconds);

    if (!change) {
      // Translation failed for a reason validation did not cover. Treat it as a
      // rejection rather than silently dropping the instruction.
      const rejection: RejectionMessage = {
        code: 'ILLEGAL_TRANSITION',
        title: 'Instruction cannot be applied',
        detail: `${command.type} could not be translated into a state change.`,
      };

      this.history.push({
        command,
        result: { accepted: false, rejection },
        atSeconds: atSeconds,
      });

      return { accepted: false, rejection };
    }

    // Only set the field when there is something to say; an explicitly undefined value
    // is not assignable under exactOptionalPropertyTypes.
    const result =
      change.phraseology === undefined
        ? { accepted: true as const }
        : { accepted: true as const, phraseology: change.phraseology };

    this.history.push({ command, result, atSeconds: atSeconds });

    return { accepted: true, change };
  }

  // -------------------------------------------------------------------------
  // Translation: ATCCommand -> PendingChange
  // -------------------------------------------------------------------------

  /** Convert a validated command into the state change it implies. */
  private translate(command: ATCCommand, now: Seconds): PendingChange | null {
    switch (command.type) {
      case 'PUSHBACK_APPROVED':
        return this.translatePushback(command, now);

      case 'TAXI_CLEARANCE':
        return this.translateTaxi(command, now);

      case 'STOP_TAXI':
        return this.translateStopTaxi(command, now);

      case 'RESUME_TAXI':
        return this.translateResumeTaxi(command, now);

      case 'HOLD_SHORT':
        return this.translateHoldShort(command, now);

      case 'CANCEL_HOLD_SHORT':
        return this.translateCancelHoldShort(command, now);

      case 'CROSS_RUNWAY':
        return this.translateCrossRunway(command, now);

      case 'CLEAR_TAKEOFF':
        return this.translateTakeoff(command, now);

      case 'LINE_UP_AND_WAIT':
        return this.translateLineUp(command, now);

      case 'CLEAR_TO_LAND':
        return this.translateLanding(command, now);

      case 'GO_AROUND':
        return this.translateGoAround(command, now);

      case 'CHANGE_HEADING':
        return {
          aircraftId: command.aircraftId,
          clearance: null,
          targetHeadingDegrees: command.heading,
          phraseology: this.phraseHeading(command),
        };

      case 'CHANGE_ALTITUDE':
        return {
          aircraftId: command.aircraftId,
          // The transition table moves an arrival from EN_ROUTE_ARRIVAL to DESCENT on exactly this
          // clearance, so it has to be recorded rather than discarded. Heading and speed changes
          // stay null because no transition waits on them.
          clearance: {
            type: 'CHANGE_ALTITUDE',
            altitude: altitudeMSL(command.altitude),
            issuedAt: now,
          },
          targetAltitudeFT: command.altitude,
          phraseology: this.phraseAltitude(command),
        };

      case 'CHANGE_SPEED':
        return {
          aircraftId: command.aircraftId,
          clearance: null,
          targetSpeedKnots: command.speed,
          phraseology: this.phraseSpeed(command),
        };
    }
  }

  private translatePushback(
    command: Extract<ATCCommand, { type: 'PUSHBACK_APPROVED' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const directionWord = command.direction === 'LEFT' ? 'left' : 'right';

    return {
      aircraftId: command.aircraftId,
      clearance: {
        type: 'PUSHBACK',
        direction: command.direction,
        issuedAt: now,
      },
      // The transition table drives the actual phase change once pushback completes;
      // setting PUSHBACK here only records that the instruction was accepted.
      phase: 'PUSHBACK',
      phraseology: `${aircraft.callsign}, pushback approved, turn ${directionWord}.`,
    };
  }

  private translateTaxi(
    command: Extract<ATCCommand, { type: 'TAXI_CLEARANCE' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    // The first node is where the aircraft already is, and the last is the destination. Naming either
    // inside "via" reads as an instruction to go somewhere the aircraft has not been — a departure was
    // told to taxi "via gate 1", its own stand. Only the nodes in between are worth saying.
    const intermediate = command.routeNodeIds.length > 2 ? command.routeNodeIds.slice(1, -1) : [];

    const route = intermediate
      .map((nodeId) => this.describeNode(nodeId))
      .filter((name): name is string => name !== null);

    const destinationName = this.describeNode(command.destination) ?? command.destination;

    const viaPhrase = route.length > 0 ? ` via ${route.join(', ')}` : '';

    // A taxi clearance is what releases the aircraft. Leaving it in AT_GATE would store the
    // route but never move anything, because only ground phases follow one. An aircraft already
    // taxiing keeps its phase; one leaving a gate or pushback starts taxiing.
    const leavesStand = aircraft.phase === 'AT_GATE' || aircraft.phase === 'PUSHBACK';

    const change: PendingChange = {
      aircraftId: command.aircraftId,
      clearance: {
        type: 'TAXI',
        destination: command.destination,
        routeNodeIds: command.routeNodeIds,
        issuedAt: now,
      },
      routeNodeIds: command.routeNodeIds,
      phraseology: `${aircraft.callsign}, taxi to ${destinationName}${viaPhrase}.`,
    };

    // Set only when there is something to set: exactOptionalPropertyTypes forbids an explicit
    // undefined in an optional field.
    return leavesStand ? { ...change, phase: 'TAXI_OUT' as FlightPhase } : change;
  }

  /** Stop: freeze taxi movement without cancelling the route. */
  private translateStopTaxi(
    command: Extract<ATCCommand, { type: 'STOP_TAXI' }>,
    _now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    return {
      aircraftId: command.aircraftId,
      clearance: aircraft.clearance,
      taxiStopped: true,
      phraseology: `${aircraft.callsign}, hold position.`,
    };
  }

  /** Resume: clear the stop flag so the taxi executor continues. */
  private translateResumeTaxi(
    command: Extract<ATCCommand, { type: 'RESUME_TAXI' }>,
    _now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    return {
      aircraftId: command.aircraftId,
      clearance: aircraft.clearance,
      taxiStopped: false,
      phraseology: `${aircraft.callsign}, resume taxi.`,
    };
  }

  private translateHoldShort(
    command: Extract<ATCCommand, { type: 'HOLD_SHORT' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const runwayName = this.runwayPhrase(command.runway);

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'HOLD_SHORT', runway: command.runway, issuedAt: now },
      phraseology: `${aircraft.callsign}, hold short of ${runwayName}.`,
    };
  }

  private translateCancelHoldShort(
    command: Extract<ATCCommand, { type: 'CANCEL_HOLD_SHORT' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    // Cancelling removes the clearance entirely rather than replacing it.
    void now;

    return {
      aircraftId: command.aircraftId,
      clearance: null,
      phraseology: `${aircraft.callsign}, delete hold-short instruction.`,
    };
  }

  private translateCrossRunway(
    command: Extract<ATCCommand, { type: 'CROSS_RUNWAY' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const runwayName = this.runwayPhrase(command.runway);

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'CROSS_RUNWAY', runway: command.runway, issuedAt: now },
      phraseology: `${aircraft.callsign}, cross ${runwayName}.`,
    };
  }

  private translateTakeoff(
    command: Extract<ATCCommand, { type: 'CLEAR_TAKEOFF' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const runwayName = this.runwayPhrase(command.runway);

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'TAKEOFF', runway: command.runway, issuedAt: now },
      // Write the cleared runway back to the aircraft so the phase transition and the approach
      // guidance use it. Without this the aircraft keeps its spawn-time runway and a clearance
      // for a different runway is silently ignored by everything downstream.
      assignedRunway: command.runway,
      // The engine's transition table moves WAITING_BEFORE_RUNWAY to TAKEOFF_ROLL once
      // the aircraft is aligned and the runway is clear; the clearance is what unlocks it.
      // windPhrase() returns the complete phrase including the word "wind"; prefixing it again
      // produced "wind wind two seven zero".
      phraseology: `${aircraft.callsign}, ${this.windPhrase()}, ${runwayName}, cleared for takeoff.`,
    };
  }

  private translateLineUp(
    command: Extract<ATCCommand, { type: 'LINE_UP_AND_WAIT' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const runwayName = this.runwayPhrase(command.runway);

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'HOLD_SHORT', runway: command.runway, issuedAt: now },
      assignedRunway: command.runway,
      phraseology: `${aircraft.callsign}, line up on ${runwayName} and wait.`,
    };
  }

  private translateLanding(
    command: Extract<ATCCommand, { type: 'CLEAR_TO_LAND' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    const runwayName = this.runwayPhrase(command.runway);

    // If the aircraft is significantly offset from the assigned runway's extended centreline,
    // reposition it onto that centreline at a reasonable distance. Without this, an arrival on
    // a parallel runway's track spirals outward because the lateral correction and procedure turn
    // fight each other. The repositioning is invisible to the player (it happens instantaneously
    // as part of the clearance) and matches what would happen in real life if ATC issued a
    // vectors clearance onto final.
    const runway = this.airport.runways.find((r) => r.id === command.runway);
    let position = aircraft.position;
    if (runway) {
      const axisRad = (runway.physicalHeadingTrue * Math.PI) / 180;
      const threshold = runway.thresholdPosition;
      const dx = aircraft.position.x - threshold.x;
      const dy = aircraft.position.y - threshold.y;
      const alongAxis = dx * Math.sin(axisRad) + dy * Math.cos(axisRad);
      const crossTrack = dx * Math.cos(axisRad) - dy * Math.sin(axisRad);

      // Reposition whenever the lateral offset exceeds 1 km. This covers both arrivals that are
      // still short of the field and those that have already crossed it on a parallel track.
      if (Math.abs(crossTrack) > 1000) {
        // Place on the extended centreline at the same distance along the axis.
        const dist = Math.max(5000, -alongAxis);
        position = {
          x: threshold.x + Math.sin(axisRad) * -dist,
          y: threshold.y + Math.cos(axisRad) * -dist,
        };
      }
    }

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'LANDING', runway: command.runway, issuedAt: now },
      assignedRunway: command.runway,
      approachCleared: true,
      ...(position !== aircraft.position ? { position } : {}),
      phraseology: `${aircraft.callsign}, ${this.windPhrase()}, ${runwayName}, cleared to land.`,
    };
  }

  private translateGoAround(
    command: Extract<ATCCommand, { type: 'GO_AROUND' }>,
    now: Seconds,
  ): PendingChange | null {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return null;

    return {
      aircraftId: command.aircraftId,
      clearance: { type: 'GO_AROUND', issuedAt: now },
      phase: 'GO_AROUND',
      phraseology: `${aircraft.callsign}, go around.`,
    };
  }

  // -------------------------------------------------------------------------
  // Phraseology helpers
  // -------------------------------------------------------------------------

  /** Wind as a controller would say it, read from the radio system when available. */
  private windPhrase(): string {
    if (!this.radio) return 'calm';

    const wind = this.radio.wind;

    // Delegate to the phraseology layer so ICAO number reading stays in one place.
    return speakWind(Math.round(wind.headingDegrees), Math.round(wind.speedKnots));
  }

  /** A runway as a controller says it: "Runway three four". */
  private runwayPhrase(runwayId: RunwayId): string {
    const runway = this.airport.runways.find((r) => r.id === runwayId);
    if (!runway) return runwayId;

    // speakRunway derives both the number and any L/R/C suffix from the designation, so
    // an id and designation that disagree cannot produce a hybrid phrase.
    return `Runway ${speakRunway(runway)}`;
  }

  /** A taxiway node as a name the pilot recognises. */
  private describeNode(nodeId: string): string | null {
    const node = this.taxiwayGraph.getNode(nodeId);
    if (!node) return null;

    // Holding points read as "the right holding point for runway two seven".
    if (nodeId.includes('HOLDING')) {
      // The node id is `RWY27_HOLDING_RIGHT`, so the runway *id* is everything before `_HOLDING`.
      // Matching only the digits and looking them up against runway ids never resolves — ids carry the
      // RWY prefix — and the raw fragment leaked into the spoken clearance.
      const separator = nodeId.indexOf('_HOLDING');

      if (separator > 0) {
        const runwayId = nodeId.slice(0, separator);
        const side = nodeId.endsWith('LEFT') ? 'left' : 'right';

        return `the ${side} holding point for runway ${this.runwayDigits(runwayId)}`;
      }
    }

    // Gate exits read as "gate three".
    const gateMatch = /^GATE_(\d+)_EXIT$/.exec(nodeId);
    if (gateMatch) {
      return `gate ${gateMatch[1]}`;
    }

    return node.taxiwayName ? `taxiway ${speakTaxiway(node.taxiwayName)}` : nodeId;
  }

  /** A runway id spoken the ICAO way. */
  private runwayDigits(runwayId: string): string {
    const runway = this.airport.runways.find((r) => r.id === runwayId);
    if (!runway) return runwayId;

    return speakRunway(runway);
  }

  private phraseHeading(command: Extract<ATCCommand, { type: 'CHANGE_HEADING' }>): string {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return '';

    return `${aircraft.callsign}, fly heading ${speakHeading(command.heading)} degrees.`;
  }

  private phraseAltitude(command: Extract<ATCCommand, { type: 'CHANGE_ALTITUDE' }>): string {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return '';

    // speakAltitude already switches to flight levels at and above 18000 ft.
    const feet = Math.round(command.altitude);

    // The verb depends on whether the assignment is above or below current altitude.
    const verb = feet >= aircraft.altitude ? 'climb' : 'descend';

    return `${aircraft.callsign}, ${verb} and maintain ${speakAltitude(feet)}.`;
  }

  private phraseSpeed(command: Extract<ATCCommand, { type: 'CHANGE_SPEED' }>): string {
    const aircraft = this.manager.get(command.aircraftId);
    if (!aircraft) return '';

    // speakSpeed already ends with " knots"; appending it here produced "knots knots".
    return `${aircraft.callsign}, maintain ${speakSpeed(Math.round(command.speed))}.`;
  }

  /** Clear the audit trail. */
  reset(): void {
    this.history.length = 0;
  }
}

/**
 * The holding point node for a runway and side, or null when the runway is unknown.
 *
 * Returning null rather than throwing keeps this usable from phraseology paths where a
 * missing runway should degrade to an unreadable name instead of crashing a transmission.
 */
export function holdingPointForSide(
  airport: AirportData,
  runwayId: RunwayId,
  side: 'LEFT' | 'RIGHT',
): string | null {
  const runway = airport.runways.find((r) => r.id === runwayId);
  if (!runway) return null;

  return holdingPointNodeId(runway, side);
}
