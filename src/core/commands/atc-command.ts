/**
 * The ATC command catalog.
 *
 * These are the instructions a controller can actually issue. Each one is a discriminated
 * union member so the compiler can prove every handler covers every case — adding a new
 * instruction without handling it is a build error, not a runtime surprise.
 *
 * Commands are separated from the engine's internal `Command` type on purpose: this is the
 * vocabulary of the game (what a player presses), while the engine's own union is the
 * vocabulary of its physics. The command layer validates and translates; it does not
 * pretend to be physics.
 */

import type { AircraftId, RunwayId } from '../domain/aircraft-types';
import type { HeadingDegrees } from '../units/angle';
import type { AltitudeFeetMSL } from '../units/altitude';
import type { SpeedKnots } from '../units/speed';

// ---------------------------------------------------------------------------
// Ground operations
// ---------------------------------------------------------------------------

/** Approve pushback from the gate. */
export interface PushbackApprovedCommand {
  readonly type: 'PUSHBACK_APPROVED';
  readonly aircraftId: AircraftId;
  readonly direction: 'LEFT' | 'RIGHT';
}

/** Clear an aircraft to taxi along a route to a destination. */
export interface TaxiClearanceCommand {
  readonly type: 'TAXI_CLEARANCE';
  readonly aircraftId: AircraftId;
  /** Taxiway node ids, in order, from the current position to the destination. */
  readonly routeNodeIds: readonly string[];
  /** Where the aircraft is going, for phraseology and for validation. */
  readonly destination: string;
}

/** Stop taxiing immediately and wait in place. */
export interface StopTaxiCommand {
  readonly type: 'STOP_TAXI';
  readonly aircraftId: AircraftId;
}

/** Resume taxiing along the assigned route after a stop. */
export interface ResumeTaxiCommand {
  readonly type: 'RESUME_TAXI';
  readonly aircraftId: AircraftId;
}

/** Instruct an aircraft to hold short of a runway. */
export interface HoldShortCommand {
  readonly type: 'HOLD_SHORT';
  readonly aircraftId: AircraftId;
  readonly runway: RunwayId;
}

/** Cancel a previously issued hold-short instruction. */
export interface CancelHoldShortCommand {
  readonly type: 'CANCEL_HOLD_SHORT';
  readonly aircraftId: AircraftId;
}

// ---------------------------------------------------------------------------
// Takeoff operations
// ---------------------------------------------------------------------------

/** Clear an aircraft for takeoff. */
export interface ClearTakeoffCommand {
  readonly type: 'CLEAR_TAKEOFF';
  readonly aircraftId: AircraftId;
  readonly runway: RunwayId;
}

/** Instruct an aircraft to line up and wait rather than depart immediately. */
export interface LineUpAndWaitCommand {
  readonly type: 'LINE_UP_AND_WAIT';
  readonly aircraftId: AircraftId;
  readonly runway: RunwayId;
}

// ---------------------------------------------------------------------------
// Landing operations
// ---------------------------------------------------------------------------

/** Clear an aircraft to land. */
export interface ClearApproachCommand {
  readonly type: 'CLEAR_APPROACH';
  readonly aircraftId: AircraftId;
}

export interface ClearToLandCommand {
  readonly type: 'CLEAR_TO_LAND';
  readonly aircraftId: AircraftId;
  readonly runway: RunwayId;
}

/** Allow an aircraft to keep approaching while awaiting a landing decision. */
export interface ContinueApproachCommand {
  readonly type: 'CONTINUE_APPROACH';
  readonly aircraftId: AircraftId;
}

/** Ask the aircraft to wait for a reply to its pending radio request. */
export interface StandByCommand {
  readonly type: 'STAND_BY';
  readonly aircraftId: AircraftId;
}

/** Instruct an aircraft to abort the approach and climb away. */
export interface GoAroundCommand {
  readonly type: 'GO_AROUND';
  readonly aircraftId: AircraftId;
}

/** Clear an aircraft to cross a specific runway while taxiing. */
export interface CrossRunwayCommand {
  readonly type: 'CROSS_RUNWAY';
  readonly aircraftId: AircraftId;
  readonly runway: RunwayId;
}

// ---------------------------------------------------------------------------
// Flight control
// ---------------------------------------------------------------------------

/** Assign a new heading. */
export interface ChangeHeadingCommand {
  readonly type: 'CHANGE_HEADING';
  readonly aircraftId: AircraftId;
  readonly heading: HeadingDegrees;
}

/** Assign a new altitude to climb or descend to and maintain. */
export interface ChangeAltitudeCommand {
  readonly type: 'CHANGE_ALTITUDE';
  readonly aircraftId: AircraftId;
  readonly altitude: AltitudeFeetMSL;
}

/** Assign a new speed. */
export interface ChangeSpeedCommand {
  readonly type: 'CHANGE_SPEED';
  readonly aircraftId: AircraftId;
  readonly speed: SpeedKnots;
}

// ---------------------------------------------------------------------------
// The union
// ---------------------------------------------------------------------------

/** Every instruction a controller can issue. */
export type ATCCommand =
  | PushbackApprovedCommand
  | TaxiClearanceCommand
  | StopTaxiCommand
  | ResumeTaxiCommand
  | HoldShortCommand
  | CancelHoldShortCommand
  | CrossRunwayCommand
  | ClearTakeoffCommand
  | LineUpAndWaitCommand
  | ClearApproachCommand
  | ClearToLandCommand
  | ContinueApproachCommand
  | StandByCommand
  | GoAroundCommand
  | ChangeHeadingCommand
  | ChangeAltitudeCommand
  | ChangeSpeedCommand;

/** The command type discriminant, for exhaustive switches. */
export type ATCCommandType = ATCCommand['type'];

/** Every command that names an aircraft. All of them do, but the union makes this
 * explicit so a future aircraft-less command is a deliberate act. */
export type AnyATCCommandWithAircraft = { readonly aircraftId: AircraftId };

/** Extract one command variant by its type. */
export type CommandOf<T extends ATCCommandType> = Extract<ATCCommand, { type: T }>;

// ---------------------------------------------------------------------------
// Validation error codes
// ---------------------------------------------------------------------------

/** Machine-readable reasons a command was rejected. */
export const REJECTION_CODES = [
  'AIRCRAFT_NOT_FOUND',
  'INVALID_PHASE',
  'MISSING_CLEARANCE',
  'RUNWAY_OCCUPIED',
  'UNSTABLE_APPROACH',
  'DUPLICATE_COMMAND',
  'UNKNOWN_TAXIWAY_NODE',
  'UNREACHABLE_DESTINATION',
  'ILLEGAL_TRANSITION',
] as const;

export type RejectionCode = (typeof REJECTION_CODES)[number];

/** A user-facing rejection, in the shape the UI expects. */
export interface RejectionMessage {
  readonly code: RejectionCode;
  /** Short headline for a toast or button tooltip. */
  readonly title: string;
  /** Full explanation of why it was refused. */
  readonly detail: string;
  /** What the player should do instead, when there is an obvious alternative. */
  readonly suggestion?: string;
}

/** The result of sending a command. */
export type CommandResult =
  | {
      readonly accepted: true;
      /** Radio text the controller transmitted, if any. */
      readonly phraseology?: string;
    }
  | {
      readonly accepted: false;
      readonly rejection: RejectionMessage;
    };

/** A command together with its outcome, for the audit trail. */
export interface CommandExecutionRecord {
  readonly command: ATCCommand;
  readonly result: CommandResult;
  /** Simulation time when the command was issued. */
  readonly atSeconds: number;
}
