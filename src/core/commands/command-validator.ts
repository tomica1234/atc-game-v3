/**
 * Command validation.
 *
 * Every instruction is checked against aircraft state before it reaches the engine, so a
 * rejected command changes nothing and says why. The alternative — accepting commands and
 * failing silently inside the tick — produces an aircraft that ignores the player with no
 * explanation, which is the single most confusing failure a controller game can have.
 *
 * Validation is synchronous and side-effect free. It reads state; it never writes.
 */

import type { AircraftId, FlightPhase, RunwayId } from '../domain/aircraft-types';
import type { AircraftManager } from '../domain/aircraft-manager';
import type { RunwayController } from '../airport/runway-controller';
import { getActiveRunway } from '../airport/airport-data';
import type { AirportData } from '../airport/airport-data';
import type { TaxiwayGraph } from '../airport/taxiway-graph';
import { holdingPointNodeId } from '../airport/taxiway-graph';
import type { Seconds } from '../units/time';
import type { ATCCommand, CommandOf, RejectionCode, RejectionMessage } from './atc-command';

// ---------------------------------------------------------------------------
// Phase compatibility matrix (docs/ATC_COMMAND_SPEC.md §3.3)
// ---------------------------------------------------------------------------

/** Phases in which each command may be issued. */
export const COMMAND_PHASE_MATRIX: ReadonlyMap<ATCCommand['type'], readonly FlightPhase[]> =
  new Map<ATCCommand['type'], readonly FlightPhase[]>([
    ['PUSHBACK_APPROVED', ['AT_GATE']],

    // An aircraft may be re-cleared while taxiing, including after landing.
    ['TAXI_CLEARANCE', ['PUSHBACK', 'TAXI_OUT', 'LANDING_ROLL', 'TAXI_IN']],

    // Stop/resume apply while the aircraft is moving under a taxi clearance.
    ['STOP_TAXI', ['PUSHBACK', 'TAXI_OUT', 'TAXI_IN']],
    ['RESUME_TAXI', ['PUSHBACK', 'TAXI_OUT', 'TAXI_IN']],

    ['HOLD_SHORT', ['TAXI_OUT', 'WAITING_BEFORE_RUNWAY']],
    ['CROSS_RUNWAY', ['TAXI_OUT']],

    // Line-up-and-wait is a hold-short variant issued at the holding point.
    ['CANCEL_HOLD_SHORT', ['TAXI_OUT', 'WAITING_BEFORE_RUNWAY']],

    ['CLEAR_TAKEOFF', ['WAITING_BEFORE_RUNWAY', 'LINED_UP']],
    ['LINE_UP_AND_WAIT', ['WAITING_BEFORE_RUNWAY', 'ENTERING_RUNWAY', 'LINING_UP']],

    // DESCENT is included because that is where an arrival actually is when a controller clears
    // it for the approach. Requiring APPROACH here would be a deadlock: the only thing that moves
    // an aircraft into APPROACH is this very clearance.
    ['CLEAR_APPROACH', ['EN_ROUTE_ARRIVAL', 'DESCENT']],
    ['CLEAR_TO_LAND', ['DESCENT', 'APPROACH', 'FINAL_APPROACH']],
    ['GO_AROUND', ['APPROACH', 'FINAL_APPROACH']],
    ['CONTINUE_APPROACH', ['APPROACH', 'FINAL_APPROACH']],
    ['STAND_BY', ['AT_GATE', 'PUSHBACK', 'TAXI_OUT', 'WAITING_BEFORE_RUNWAY', 'FINAL_APPROACH']],

    // Flight control is legal whenever the aircraft is airborne and controllable.
    [
      'CHANGE_HEADING',
      [
        'INITIAL_CLIMB',
        'EN_ROUTE_DEPARTURE',
        'EN_ROUTE_ARRIVAL',
        'DESCENT',
        'APPROACH',
        'FINAL_APPROACH',
        'GO_AROUND',
        'HOLDING',
      ],
    ],
    [
      'CHANGE_ALTITUDE',
      [
        'INITIAL_CLIMB',
        'EN_ROUTE_DEPARTURE',
        'EN_ROUTE_ARRIVAL',
        'DESCENT',
        'APPROACH',
        'FINAL_APPROACH',
        'GO_AROUND',
        'HOLDING',
      ],
    ],
    [
      'CHANGE_SPEED',
      [
        // Ground phases included: slowing or stopping before the runway is a routine instruction,
        // and without them the speed buttons in the panel would always be refused on the ground.
        'TAXI_OUT',
        'TAXI_IN',
        'INITIAL_CLIMB',
        'EN_ROUTE_DEPARTURE',
        'EN_ROUTE_ARRIVAL',
        'DESCENT',
        'APPROACH',
        'FINAL_APPROACH',
        'GO_AROUND',
        'HOLDING',
      ],
    ],
  ]);

/** True when a command may be issued in a phase. */
export function isPhaseValid(commandType: ATCCommand['type'], phase: FlightPhase): boolean {
  const valid = COMMAND_PHASE_MATRIX.get(commandType);
  return valid ? valid.includes(phase) : false;
}

/** The phases a command may be issued in. */
export function validPhasesFor(commandType: ATCCommand['type']): readonly FlightPhase[] {
  return COMMAND_PHASE_MATRIX.get(commandType) ?? [];
}

// ---------------------------------------------------------------------------
// Validation inputs
// ---------------------------------------------------------------------------

/** Everything validation needs to read. Passed explicitly so it stays testable. */
export interface ValidationContext {
  readonly manager: AircraftManager;
  readonly airport: AirportData;
  readonly taxiwayGraph: TaxiwayGraph;
  readonly runwayController: RunwayController;
  readonly nowSeconds: Seconds;
}

/** The outcome of validating one command. */
export type ValidationResult =
  { readonly valid: true } | { readonly valid: false; readonly rejection: RejectionMessage };

// ---------------------------------------------------------------------------
// Rejection builders
// ---------------------------------------------------------------------------

/** Build a rejection with a consistent shape. */
function reject(
  code: RejectionCode,
  title: string,
  detail: string,
  suggestion?: string,
): { valid: false; rejection: RejectionMessage } {
  return suggestion === undefined
    ? { valid: false, rejection: { code, title, detail } }
    : { valid: false, rejection: { code, title, detail, suggestion } };
}

/** A readable name for a phase, for error messages. */
function describePhase(phase: FlightPhase): string {
  return phase.replace(/_/g, ' ').toLowerCase();
}

// ---------------------------------------------------------------------------
// Individual checks
// ---------------------------------------------------------------------------

/** Step 1: the aircraft must exist. */
function checkAircraftExists(aircraftId: AircraftId, context: ValidationContext): ValidationResult {
  if (context.manager.get(aircraftId)) return { valid: true };

  return reject(
    'AIRCRAFT_NOT_FOUND',
    'Aircraft not found',
    `Aircraft ${aircraftId} is not in the simulation.`,
    'Select an aircraft before issuing instructions.',
  );
}

/** Step 2: the command must be legal in the current phase. */
function checkPhase(command: ATCCommand, context: ValidationContext): ValidationResult {
  const aircraft = context.manager.get(command.aircraftId);
  if (!aircraft) return { valid: true }; // Caught by the existence check.

  if (isPhaseValid(command.type, aircraft.phase)) return { valid: true };

  const phases = validPhasesFor(command.type);
  const readable = phases.map(describePhase).join(', ');

  // Name the concrete place rather than the abstract phase name where one exists, so the
  // player knows where to wait instead of having to decode "waiting before runway".
  const guidance =
    command.type === 'CLEAR_TAKEOFF' || command.type === 'LINE_UP_AND_WAIT'
      ? `Wait until ${aircraft.callsign} reaches the runway holding point.`
      : phases.length > 0
        ? `Wait until the aircraft reaches: ${readable}.`
        : undefined;

  return reject(
    'INVALID_PHASE',
    `Cannot ${describeCommand(command.type)}`,
    `${aircraft.callsign} is ${describePhase(aircraft.phase)}; this instruction is only valid when the aircraft is ${readable}.`,
    guidance,
  );
}

/** A readable verb phrase for a command type. */
function describeCommand(type: ATCCommand['type']): string {
  switch (type) {
    case 'PUSHBACK_APPROVED':
      return 'approve pushback';
    case 'TAXI_CLEARANCE':
      return 'clear to taxi';
    case 'STOP_TAXI':
      return 'stop taxiing';
    case 'RESUME_TAXI':
      return 'resume taxi';
    case 'HOLD_SHORT':
      return 'hold short';
    case 'CROSS_RUNWAY':
      return 'cross runway';
    case 'CANCEL_HOLD_SHORT':
      return 'cancel the hold-short';
    case 'CLEAR_TAKEOFF':
      return 'clear for takeoff';
    case 'LINE_UP_AND_WAIT':
      return 'line up and wait';
    case 'CLEAR_APPROACH':
      return 'clear the approach';
    case 'CLEAR_TO_LAND':
      return 'clear to land';
    case 'GO_AROUND':
      return 'order a go-around';
    case 'CONTINUE_APPROACH':
      return 'continue the approach';
    case 'STAND_BY':
      return 'ask to stand by';
    case 'CHANGE_HEADING':
      return 'assign a heading';
    case 'CHANGE_ALTITUDE':
      return 'assign an altitude';
    case 'CHANGE_SPEED':
      return 'assign a speed';
  }
}

/** Step 3: prerequisite clearances must already be in place. */
function checkClearanceDependencies(
  command: ATCCommand,
  context: ValidationContext,
): ValidationResult {
  const aircraft = context.manager.get(command.aircraftId);
  if (!aircraft) return { valid: true };

  if (command.type === 'STAND_BY' && !aircraft.hasPendingRequest) {
    return reject('INVALID_PHASE', 'No pending radio call', '応答を待っている交信がありません。');
  }
  if (command.type === 'CONTINUE_APPROACH') {
    if (aircraft.clearance?.type === 'LANDING' || aircraft.awaitingLandingClearance) {
      return reject(
        'DUPLICATE_COMMAND',
        'Approach instruction already issued',
        '進入継続または着陸許可を伝達済みです。',
      );
    }
    if (aircraft.operation !== 'ARRIVAL' || !aircraft.approachCleared) {
      return reject(
        'MISSING_CLEARANCE',
        'Approach not cleared',
        '進入許可を受けた到着機に出せる指示です。',
      );
    }
  }

  // An aircraft cannot be cleared for takeoff while still holding short of the runway.
  // Checked first: an aircraft holding short usually does have a taxi clearance, so the
  // more specific reason is the useful one.
  if (command.type === 'CLEAR_TAKEOFF' && aircraft.clearance?.type === 'HOLD_SHORT') {
    return reject(
      'MISSING_CLEARANCE',
      'Still holding short',
      `${aircraft.callsign} is holding short of ${aircraft.clearance.runway}.`,
      'Cancel the hold-short before clearing for takeoff.',
    );
  }

  // A departure must have been cleared to taxi before it can be cleared for takeoff.
  // Without this an aircraft could depart straight from its gate.
  //
  // The phase alone is not evidence: an aircraft can be sitting at the holding point
  // because a scenario placed it there, or because it was towed, without ever having been
  // cleared. Only a taxi clearance or a recorded route proves the instruction was issued.
  if (command.type === 'CLEAR_TAKEOFF') {
    const hasTaxied = aircraft.clearance?.type === 'TAXI' || aircraft.taxiRouteNodeIds !== null;

    if (!hasTaxied) {
      return reject(
        'MISSING_CLEARANCE',
        'Missing taxi clearance',
        `${aircraft.callsign} has not been cleared to taxi, so it cannot depart.`,
        'Issue a taxi clearance first.',
      );
    }
  }

  // A landing clearance requires the aircraft to already be on an approach.
  if (command.type === 'CLEAR_TO_LAND' && aircraft.clearance?.type === 'LANDING') {
    return reject(
      'DUPLICATE_COMMAND',
      'Landing clearance already issued',
      `${aircraft.callsign} already holds a landing clearance for ${aircraft.clearance.runway}.`,
      undefined,
    );
  }

  // Phase B audit: a landing clearance requires an active approach clearance.
  // Without this, an aircraft in DESCENT could receive CLEAR_TO_LAND but never satisfy
  // the DESCENT→APPROACH transition (which waits on approachCleared), leaving it stuck
  // with a landing clearance and no path to FINAL_APPROACH or touchdown.
  if (command.type === 'CLEAR_TO_LAND' && !aircraft.approachCleared) {
    return reject(
      'MISSING_CLEARANCE',
      'Approach not cleared',
      `${aircraft.callsign} has not been cleared for the approach yet.`,
      'Issue CLEAR_APPROACH first.',
    );
  }

  if (command.type === 'CLEAR_TAKEOFF' && aircraft.clearance?.type === 'TAKEOFF') {
    return reject(
      'DUPLICATE_COMMAND',
      'Takeoff clearance already issued',
      `${aircraft.callsign} already holds a takeoff clearance for ${aircraft.clearance.runway}.`,
      undefined,
    );
  }

  return { valid: true };
}

/** Step 4: external conditions — runway occupancy and reachability. */
function checkExternalConditions(
  command: ATCCommand,
  context: ValidationContext,
): ValidationResult {
  const aircraft = context.manager.get(command.aircraftId);
  if (!aircraft) return { valid: true };

  // A takeoff clearance needs the runway clear of everything else.
  if (command.type === 'CLEAR_TAKEOFF' || command.type === 'LINE_UP_AND_WAIT') {
    const occupantId = context.runwayController.blockingAircraft(
      command.runway,
      context.manager.getAll(),
      command.aircraftId,
    );

    if (occupantId) {
      // The controller returns an id; the message needs a callsign the player recognises.
      const occupant = context.manager.get(occupantId);
      const who = occupant?.callsign ?? occupantId;

      return reject(
        'RUNWAY_OCCUPIED',
        'Runway occupied',
        `${command.runway} is occupied by ${who}.`,
        'Wait for the runway to clear.',
      );
    }

    // The runway must exist and be operational.
    const runway = context.airport.runways.find((r) => r.id === command.runway);
    if (!runway) {
      return reject(
        'INVALID_PHASE',
        'Unknown runway',
        `${command.runway} is not a runway at ${context.airport.name}.`,
        undefined,
      );
    }
  }

  // A taxi route must consist of nodes that exist and connect.
  if (command.type === 'TAXI_CLEARANCE') {
    const routeCheck = checkTaxiRoute(command, context);
    if (!routeCheck.valid) return routeCheck;
  }

  return { valid: true };
}

/** Verify a taxi route is real and connected. */
function checkTaxiRoute(
  command: CommandOf<'TAXI_CLEARANCE'>,
  context: ValidationContext,
): ValidationResult {
  const { routeNodeIds } = command;

  if (routeNodeIds.length === 0) {
    return reject(
      'UNREACHABLE_DESTINATION',
      'Empty taxi route',
      'The taxi route contains no nodes.',
      'Choose a destination first.',
    );
  }

  // Every node must exist in the graph.
  for (const nodeId of routeNodeIds) {
    if (!context.taxiwayGraph.hasNode(nodeId)) {
      return reject(
        'UNKNOWN_TAXIWAY_NODE',
        'Unknown taxiway node',
        `Taxiway node "${nodeId}" does not exist at ${context.airport.name}.`,
        undefined,
      );
    }
  }

  // Consecutive nodes must be adjacent; a route that jumps across the field is not a
  // route the aircraft can follow.
  for (let i = 0; i < routeNodeIds.length - 1; i++) {
    const from = routeNodeIds[i]!;
    const to = routeNodeIds[i + 1]!;

    const edges = context.taxiwayGraph.getEdgesFrom(from);
    // Match findPath's neighbor logic: a bidirectional edge is traversable in both directions.
    // getEdgesFrom returns edges indexed at 'from'; for bidirectional edges the same object
    // appears at both endpoints, so we must check whether 'to' is either endpoint.
    const connected = edges.some((edge) => edge.fromNode === to || edge.toNode === to);

    if (!connected) {
      return reject(
        'UNREACHABLE_DESTINATION',
        'Taxi route is not connected',
        `There is no taxiway from "${from}" to "${to}".`,
        'Recompute the route through connecting taxiways.',
      );
    }
  }

  return { valid: true };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Validate a command against current simulation state.
 *
 * Checks run in the order the spec prescribes — existence, phase, clearance dependencies,
 * external conditions — and stop at the first failure. Reporting one clear reason beats
 * listing four that all stem from the same mistake.
 */
export function validateCommand(command: ATCCommand, context: ValidationContext): ValidationResult {
  const steps: readonly ((c: ATCCommand) => ValidationResult)[] = [
    (c) => checkAircraftExists(c.aircraftId, context),
    (c) => checkPhase(c, context),
    (c) => checkClearanceDependencies(c, context),
    (c) => checkExternalConditions(c, context),
  ];

  for (const step of steps) {
    const result = step(command);
    if (!result.valid) return result;
  }

  return { valid: true };
}

/**
 * The node id where an aircraft holds short of a runway.
 *
 * Looks the runway up by the requested id rather than always returning the first one: on a
 * multi-runway airport the two differ, and a hold-short for 32R that points at 32L's holding
 * point routes the aircraft to the wrong side of the field.
 */
export function holdingPointFor(
  airport: AirportData,
  runwayId: RunwayId,
  side: 'LEFT' | 'RIGHT' = 'RIGHT',
): string {
  const runway = airport.runways.find((r) => r.id === runwayId) ?? getActiveRunway(airport);

  return holdingPointNodeId(runway, side);
}

/** True when a command type requires a readback before execution. */
export function requiresReadback(type: ATCCommand['type']): boolean {
  // Only takeoff and landing clearances require the pilot to read back, per ICAO.
  return type === 'CLEAR_TAKEOFF' || type === 'CLEAR_TO_LAND';
}
