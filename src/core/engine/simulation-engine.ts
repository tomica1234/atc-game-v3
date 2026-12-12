/**
 * Simulation engine: the tick pipeline and the boundary between the game and the
 * outside world.
 *
 * The engine owns the clock, the command queue, the aircraft manager and the event
 * stream. It is headless — no DOM, no timers, no randomness beyond the injected
 * seeded RNG — so it can run identically in a browser, in Vitest under Node, or
 * in a replay harness.
 *
 * The tick order below is fixed by docs/SIMULATION_SPEC.md §6.1 and must not be
 * reordered: physics before safety checks means the checker sees positions the
 * aircraft actually reached this tick, and emitting events last means consumers
 * observe a consistent snapshot.
 */

import { AircraftManager, type PhaseChangeRecord } from '../domain/aircraft-manager';
import type {
  AircraftId,
  AircraftState,
  Clearance,
  ControlSection,
  FlightPhase,
} from '../domain/aircraft-types';
import { isTerminalPhase } from '../domain/aircraft-types';
import { FixedTimestepLoop, type FrameSchedule } from '../clock/fixed-timestep-loop';
import { SimulationClock } from '../clock/simulation-clock';
import { FIXED_DT, MAX_FRAME_TIME, type TimeScale } from '../clock/constants';
import { SeededRandom } from '../rng/seeded-random';
import { SAKURA_AIRPORT, type AirportData } from '../airport/airport-data';
import { nearestPointOnCenterline } from '../airport/runway-geometry';
import { generateRunwayEntryPath } from '../ground/runway-entry';
import { resolveTaxiOrigin, holdingPointNodeId } from '../airport/taxiway-graph';

/** Seconds a taxi hold must last before the engine suggests an alternative route. */
const REROUTE_SUGGESTION_SECONDS = 45;
import { getAirport } from '../airport/airport-registry';
import { buildTaxiwayGraph, type TaxiwayGraph } from '../airport/taxiway-graph';
import type { RunwayData } from '../airport/airport-data';
import { ScoreTracker } from '../scoring/score-tracker';
import { TaxiExecutor } from '../ground/taxi-executor';
import { LandingCoordinator } from '../ground/landing-coordinator';
import { getPerformanceProfile } from '../domain/performance-profile';
import { CommandBus, type PendingChange } from '../commands/command-bus';
import type { ATCCommand, CommandResult } from '../commands/atc-command';
import { requiresReadback } from '../commands/command-validator';
import { ScenarioManager, type ScenarioUpdateResult } from '../scenario/scenario-manager';
import { makeScenarioAircraft, scheduledTimeFor } from '../scenario/spawn-factory';
import {
  checkCompletion,
  evaluateObjectives,
  type CompletionInputs,
  type CompletionStatus,
} from '../scenario/completion-tracker';
import type { ScenarioDefinition } from '../scenario/scenario-schema';
import { RadioSystem, type RadioTickResult } from '../radio/radio-system';
import type { SpeechOutput } from '../radio/speech-output';
import type { RadioMessage } from '../radio/radio-message';
import type { PilotRequest } from '../radio/request-generator';
import type { ScenarioScore } from '../scoring/scenario-score';
import {
  RunwayController,
  type RunwayConflict,
  type RunwayEvent,
} from '../airport/runway-controller';
import { SafetyChecker, type SafetyFinding } from '../safety/safety-checker';
import { AutoController } from './auto-controller';
import { PhysicsInvariantChecker, type PhysicsViolation } from './physics-invariant-checker';
import { GroundYieldManager } from '../ground/ground-yield';
import { degrees, normalizeHeading } from '../units/angle';
import { altitudeMSL } from '../units/altitude';
import { knots, knotsToMPS, mpsToKnots, type SpeedMPS } from '../units/speed';
import { updateGroundTurn, updateHorizontalPosition } from '../physics/flight-model';
import type { Seconds } from '../units/time';

/** A command the player (or a scenario script) issues. */
export type Command =
  | {
      readonly kind: 'SET_TARGET_HEADING';
      readonly aircraftId: AircraftId;
      readonly heading: number;
    }
  | {
      readonly kind: 'SET_TARGET_ALTITUDE';
      readonly aircraftId: AircraftId;
      readonly altitude: number;
    }
  | { readonly kind: 'SET_TARGET_SPEED'; readonly aircraftId: AircraftId; readonly speed: number }
  | { readonly kind: 'CLEAR_CLEARANCE'; readonly aircraftId: AircraftId };

/** Anything the engine reports outward. Consumers never mutate engine state. */
export type SimulationEvent =
  | {
      readonly type: 'AIRCRAFT_PHASE_CHANGED';
      readonly aircraftId: AircraftId;
      readonly callsign: string;
      readonly from: string;
      readonly to: string;
      readonly reason: string;
      readonly atSeconds: Seconds;
    }
  | { readonly type: 'TICK_ADVANCED'; readonly tick: number; readonly atSeconds: Seconds }
  | {
      readonly type: 'SEPARATION_VIOLATION';
      readonly aircraft1: AircraftId;
      readonly aircraft2: AircraftId;
      readonly lateralDistanceNM: number;
      readonly verticalDistanceFT: number;
      readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'SEPARATION_WARNING';
      readonly aircraft1: AircraftId;
      readonly aircraft2: AircraftId;
      readonly lateralDistanceNM: number;
      readonly verticalDistanceFT: number;
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'RUNWAY_CONFLICT';
      readonly conflictType: RunwayConflict['type'];
      readonly runway: string;
      readonly aircraft1: AircraftId;
      readonly aircraft2?: AircraftId;
      readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'GROUND_CONFLICT';
      readonly aircraft1: AircraftId;
      readonly aircraft2: AircraftId;
      readonly distanceMeters: number;
      readonly severity: 'SEVERE' | 'MODERATE' | 'MINOR';
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'REROUTE_SUGGESTED';
      readonly aircraftId: AircraftId;
      readonly reason: 'HELD_TOO_LONG';
      readonly candidateCount: number;
      readonly atSeconds: Seconds;
    }
  | { readonly type: 'RUNWAY_OCCUPIED'; readonly runway: string; readonly aircraftId: AircraftId }
  | { readonly type: 'RUNWAY_VACATED'; readonly runway: string; readonly aircraftId: AircraftId }
  | { readonly type: 'RADIO_MESSAGE'; readonly message: RadioMessage }
  | { readonly type: 'PILOT_REQUEST'; readonly request: PilotRequest }
  | {
      readonly type: 'READBACK_TIMEOUT';
      readonly aircraftId: AircraftId;
      readonly callsign: string;
      readonly clearanceType: Clearance['type'];
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'AIRCRAFT_SPAWNED';
      readonly aircraftId: AircraftId;
      readonly callsign: string;
      readonly operation: 'DEPARTURE' | 'ARRIVAL';
      readonly scheduledTimeSeconds: Seconds;
      readonly atSeconds: Seconds;
    }
  | {
      readonly type: 'SCENARIO_COMPLETED';
      readonly kind: 'SUCCESS' | 'FAILURE' | 'TIME_EXPIRED';
      readonly reason: string;
      readonly atSeconds: Seconds;
    };

/**
 * Map a flight phase to the control section that owns the aircraft.
 *
 * Rule-based, no AI: the section is a label for display and for a future handoff to an
 * auto-controller. Departures go GROUND -> TOWER -> DEPARTURE; arrivals go APPROACH -> TOWER ->
 * GROUND. Phases not listed keep their current section.
 */
function sectorForPhase(phase: FlightPhase, operation: 'DEPARTURE' | 'ARRIVAL'): ControlSection {
  if (operation === 'DEPARTURE') {
    switch (phase) {
      case 'AT_GATE':
      case 'PUSHBACK':
      case 'TAXI_OUT':
      case 'WAITING_BEFORE_RUNWAY':
        return 'GROUND';
      case 'TAKEOFF_ROLL':
      case 'INITIAL_CLIMB':
        return 'TOWER';
      case 'EN_ROUTE_DEPARTURE':
        return 'DEPARTURE';
      default:
        return 'GROUND';
    }
  }

  switch (phase) {
    case 'EN_ROUTE_ARRIVAL':
      return 'APPROACH';
    case 'DESCENT':
    case 'APPROACH':
    case 'FINAL_APPROACH':
      return 'APPROACH';
    case 'TOUCHDOWN':
    case 'LANDING_ROLL':
      return 'TOWER';
    case 'TAXI_IN':
    case 'AT_GATE_COMPLETED':
      return 'GROUND';
    default:
      return 'APPROACH';
  }
}

/** Engine construction options. */
export interface SimulationEngineOptions {
  /** Seed for the scenario RNG. Required: determinism is not optional here. */
  readonly seed: number;
  /** Initial time scale. Defaults to 1×. */
  readonly initialTimeScale?: TimeScale;
  /**
   * Airport the scenario runs at. Defaults to the fictional Sakura International,
   * so an engine is always usable without the caller knowing about airports.
   */
  readonly airport?: AirportData;
  /** Set false to disable safety checking entirely (used by some tests). */
  readonly safetyEnabled?: boolean;
  /**
   * Speech output for radio messages. The presentation layer supplies a browser-backed
   * implementation; headless runs and tests leave this undefined and get the silent one.
   */
  readonly speech?: SpeechOutput;
  /**
   * Validation mode (§17). Controls scenario termination behavior:
   * - 'GAME' (default): Scenario ends when success criteria are met or time expires.
   * - 'FULL_SCHEDULE_VALIDATION': Continue spawning and operating all scheduled aircraft
   *   even after game completion, until every scheduled aircraft has been processed or
   *   an explicit maximum validation time is reached. Used for comprehensive testing.
   */
  readonly validationMode?: 'GAME' | 'FULL_SCHEDULE_VALIDATION';
}

/** A read-only view of engine state, safe to hand to a renderer. */
export interface SimulationSnapshot {
  readonly tick: number;
  readonly atSeconds: Seconds;
  readonly aircraft: readonly AircraftState[];
  readonly timeScale: TimeScale;
}

/**
 * The simulation engine.
 *
 * Usage is either `step()` for exactly one tick, or `advanceRealTime()` when
 * driving from a frame loop; both funnel into the same pipeline.
 */
export class SimulationEngine {
  private readonly clock = new SimulationClock();
  private readonly loop: FixedTimestepLoop;
  private readonly rng: SeededRandom;

  private readonly manager: AircraftManager;
  private readonly commandQueue: Command[] = [];
  private pendingEvents: SimulationEvent[] = [];

  private readonly seed: number;

  /** True when the caller pinned an airport via options; scenarios then cannot swap it. */
  private readonly airportPinned: boolean;

  /** The airport this scenario runs at. Re-resolved from the scenario's airportId. */
  private airport: AirportData;
  private radioRunways: ReadonlyMap<string, RunwayData>;
  private readonly safetyEnabled: boolean;
  private readonly runwayController: RunwayController;
  private readonly safetyChecker: SafetyChecker;
  private autoController: AutoController | null = null;
  /** Physics invariant checker for debug logging (detection only, no state correction). */
  private readonly physicsChecker: PhysicsInvariantChecker;
  private readonly groundYield = new GroundYieldManager();
  /** Aircraft ids we have already raised a reroute suggestion for this hold. */
  private readonly rerouteSuggested = new Set<string>();

  /** Surface movement network, built once from the airport layout. */
  private taxiwayGraph: TaxiwayGraph;
  /** Accumulates scoring state from the event stream. */
  private readonly scoreTracker: ScoreTracker;

  /** Radio traffic: requests, clearances and readbacks. */
  private readonly radioSystem: RadioSystem;

  /**
   * Changes whose clearance has been transmitted but not yet confirmed by the pilot.
   *
   * A takeoff or landing clearance is only acted on once the pilot reads it back, which is what
   * ICAO requires and what makes a misheard instruction recoverable rather than fatal. The change
   * stays queued until then instead of being applied immediately.
   */
  private readonly awaitingReadback: PendingChange[] = [];

  /** Moves aircraft along their taxi routes. */
  private taxiExecutor: TaxiExecutor;

  /** Assigns gate routes to aircraft that have left the runway. */
  private landingCoordinator: LandingCoordinator;

  /** Translates player instructions into state changes. */
  private commandBus: CommandBus | null = null;

  /** Changes validated this tick, applied at the next tick boundary. */
  private readonly pendingChanges: PendingChange[] = [];
  private readonly transmittedClearances = new WeakSet<PendingChange>();

  /** The running scenario, when one has been loaded. */
  private scenarioManager: ScenarioManager | null = null;

  /** Whether the scenario has ended. */
  private scenarioEnded = false;

  /** §17: Validation mode controls whether to continue after game completion. */
  private readonly validationMode: 'GAME' | 'FULL_SCHEDULE_VALIDATION';

  /**
   * Aircraft that have finished their journey, keyed by operation and phase.
   *
   * Removed aircraft are no longer in the manager, so anything derived from the live fleet would
   * forget them. This keeps the record for the length of the shift.
   */
  private readonly completions = new Map<AircraftId, FlightPhase>();

  constructor(options: SimulationEngineOptions) {
    this.seed = options.seed;
    this.rng = new SeededRandom(options.seed);
    this.loop = new FixedTimestepLoop();
    if (options.initialTimeScale !== undefined) {
      this.loop.setTimeScale(options.initialTimeScale);
    }

    this.airport = options.airport ?? SAKURA_AIRPORT;
    this.radioRunways = new Map(this.airport.runways.map((runway) => [runway.id, runway]));
    this.airportPinned = options.airport !== undefined;
    this.safetyEnabled = options.safetyEnabled ?? true;
    this.validationMode = options.validationMode ?? 'GAME';

    // Phase changes are buffered here and flushed at step 7 of the pipeline, so
    // an event can never be observed before the state it describes.
    this.manager = new AircraftManager({
      airport: this.airport,
      onPhaseChange: (record) => this.recordPhaseChange(record),
      // The runway controller decides whether a runway is free, which is what the
      // transition table's runwayClear guard consults.
      isRunwayClear: (runwayId, aircraftId) => {
        const blocker = this.runwayController.blockingAircraft(
          runwayId,
          this.manager.getAll(),
          aircraftId,
        );
        return blocker === null;
      },
      // Steer taxiing aircraft along their assigned route. Injected as a hook so the
      // domain layer never imports the ground layer.
      // The executor reports arrival by clearing the route and returning `arrived`. The transition
      // table waits on taxiRouteExhausted rather than re-deriving it from a null route, so the flag
      // has to be set here. Nothing did, which is why departures reached the holding point and then
      // sat there in TAXI_OUT forever.
      onTaxiStep: (state, dt) => {
        // Task 3: Handle runway entry phases with direct ground motion toward the
        // runway centerline. The taxi executor uses graph nodes which don't exist for
        // synthetic entry waypoints, so we steer directly using the same physics model.
        if (state.phase === 'ENTERING_RUNWAY' || state.phase === 'LINING_UP') {
          return this.stepRunwayEntry(state, dt);
        }

        const result = this.taxiExecutor.update(state, dt);

        return result.arrived ? { ...result.aircraft, taxiRouteExhausted: true } : result.aircraft;
      },
    });

    this.runwayController = new RunwayController({
      airport: this.airport,
      onEvent: (event) => this.recordRunwayEvent(event),
    });

    this.safetyChecker = new SafetyChecker();

    this.taxiwayGraph = buildTaxiwayGraph(this.airport);

    // The auto-controller starts with no duty assigned; setDuty activates it. Until then
    // every aircraft is left to the player, preserving existing behaviour exactly.
    this.autoController = new AutoController({
      playerDuty: null,
      airport: this.airport,
      graph: this.taxiwayGraph,
    });

    // Physics invariant checker for debug logging. Uses the same seed as the engine so
    // violations can be correlated with specific random number sequences.
    this.physicsChecker = new PhysicsInvariantChecker({
      seed: this.seed,
    });

    // Built here because it needs the graph. The manager's hook closes over this field, so
    // assigning it after the manager is safe as long as no tick runs before this line, and
    // none can: both happen inside the constructor.
    this.taxiExecutor = new TaxiExecutor({
      graph: this.taxiwayGraph,
      profileFor: (type) => getPerformanceProfile(type),
    });

    this.landingCoordinator = new LandingCoordinator({
      graph: this.taxiwayGraph,
      airport: this.airport,
    });

    this.scoreTracker = new ScoreTracker();

    this.radioSystem = new RadioSystem({
      airportName: this.airport.frequencies.tower.name.replace(/ Tower$/i, ''),
      frequencies: this.airport.frequencies,
      random: this.rng,
      ...(options.speech !== undefined ? { speech: options.speech } : {}),
    });

    // The bus reads the clock at issue time, so it is given a thunk rather than a value.
    this.commandBus = new CommandBus({
      manager: this.manager,
      airport: this.airport,
      taxiwayGraph: this.taxiwayGraph,
      runwayController: this.runwayController,
      nowSeconds: () => this.clock.getTime(),
      radio: this.radioSystem,
    });
  }

  /** The taxi executor, for inspecting route progress. */
  getTaxiExecutor(): TaxiExecutor {
    return this.taxiExecutor;
  }

  /** The command bus, for issuing instructions. */
  getCommandBus(): CommandBus {
    if (!this.commandBus) {
      throw new Error('Command bus is not initialised');
    }
    return this.commandBus;
  }

  /**
   * Issue an ATC instruction.
   *
   * Validation is synchronous, so the caller learns immediately whether it was accepted.
   * An accepted command is queued and applied at the next tick boundary rather than here,
   * which keeps every state change on a tick edge and replays reproducible.
   */
  issueCommand(command: ATCCommand): CommandResult {
    if (
      command.type === 'CONTINUE_APPROACH' &&
      (this.awaitingReadback.some(
        (change) =>
          change.aircraftId === command.aircraftId && change.clearance?.type === 'LANDING',
      ) ||
        this.pendingChanges.some(
          (change) => change.aircraftId === command.aircraftId && change.awaitingLandingClearance,
        ))
    ) {
      return {
        accepted: false,
        rejection: {
          code: 'DUPLICATE_COMMAND',
          title: 'Instruction already queued',
          detail: '進入継続または着陸許可を伝達済みです。',
        },
      };
    }
    const bus = this.getCommandBus();
    const issued = bus.issue(command);

    if (!issued.accepted) {
      return { accepted: false, rejection: issued.rejection! };
    }

    if (issued.change) {
      // A clearance that needs a readback is transmitted first and held until the pilot confirms
      // it. Everything else takes effect at the next tick boundary as usual.
      const needsReadback = requiresReadback(command.type);

      if (needsReadback) {
        this.awaitingReadback.push(issued.change);
        this.transmitInstruction(issued.change, command.aircraftId);
      } else {
        this.pendingChanges.push(issued.change);
      }
    }

    const phraseology = issued.change?.phraseology;

    return phraseology === undefined
      ? { accepted: true as const }
      : { accepted: true as const, phraseology };
  }

  requestRadioRepeat(aircraftId: AircraftId, messageId: string): boolean {
    const aircraft = this.manager.get(aircraftId);
    if (!aircraft || isTerminalPhase(aircraft.phase)) return false;
    return this.radioSystem.requestRepeat(aircraftId, messageId, this.clock.getTime());
  }

  /**
   * Transmit a controller instruction over the radio without applying it yet.
   *
   * Used for clearances that need a readback: the pilot hears the instruction and confirms it
   * before anything changes state. Splitting transmission from application is what makes a
   * misheard clearance recoverable rather than fatal.
   */
  private transmitInstruction(change: PendingChange, aircraftId: AircraftId): void {
    if (change.phraseology === undefined) return;

    const aircraft = this.manager.get(aircraftId);
    if (!aircraft) return;

    const now = this.clock.getTime();

    const message = this.radioSystem.buildInstruction(
      aircraft.callsign,
      change.phraseology,
      now,
      aircraftId,
      'TOWER',
      change.radioSummaryJa,
    );

    this.radioSystem.enqueue(message);
    this.transmittedClearances.add(change);

    // Register the expectation so a response can be matched against it. Only takeoff and landing
    // clearances produce one; expectReadback returns null for everything else.
    if (change.clearance) {
      // Look the runway up on the clearance itself rather than on the aircraft. The two agree only
      // after the clearance has been applied, and a takeoff or landing readback is registered at the
      // moment the instruction is transmitted — before that happens. Reading the stale field left
      // assignedRunway null for a departing aircraft, expectedReadbackFor returned null, no readback
      // was ever expected, and the clearance never released: departures sat at the holding point
      // indefinitely.
      const runwayId =
        change.clearance.type === 'TAKEOFF' || change.clearance.type === 'LANDING'
          ? change.clearance.runway
          : aircraft.assignedRunway;

      const runway =
        runwayId === null
          ? null
          : (this.airport.runways.find((candidate) => candidate.id === runwayId) ?? null);

      this.radioSystem.expectReadback(aircraftId, aircraft.callsign, change.clearance, runway, now);
    }
  }

  /**
   * Confirm readbacks that came due this tick and release the changes they were holding.
   *
   * The pilot's response is generated from the expected text rather than typed, so a correct
   * readback always arrives eventually; what varies is how long it takes. A readback that times
   * out leaves the clearance unexecuted, which is the safe outcome: an instruction nobody confirmed
   * should not move an aircraft.
   */
  private processReadbacks(): void {
    if (this.awaitingReadback.length === 0) return;

    const now = this.clock.getTime();
    const simulator = this.radioSystem.getReadbackSimulator();

    // Expired expectations first, so a timed-out clearance is dropped rather than executed late.
    for (const outcome of simulator.checkTimeouts(now)) {
      void outcome;
    }

    // Release any change whose readback has been confirmed.
    const stillWaiting: PendingChange[] = [];

    for (const change of this.awaitingReadback) {
      const aircraftId = change.aircraftId;

      // A response is due once the pilot's delay has elapsed. Generating it from the expected text
      // models a pilot reading the clearance back correctly.
      if (simulator.isResponseDue(aircraftId, now)) {
        const text = simulator.generateCorrectReadback(aircraftId);

        if (text !== null) {
          const result = simulator.processResponse(aircraftId, text, now);

          if (result.correct) {
            const aircraft = this.manager.get(aircraftId);
            if (aircraft && aircraft.phase !== 'GO_AROUND') {
              this.radioSystem.enqueue(
                this.radioSystem.buildPilotReadback(
                  aircraft,
                  text,
                  now,
                  change.radioSummaryJa,
                  'TOWER',
                ),
              );
              this.pendingChanges.push(change);
            }
            continue;
          }
        }
      }

      stillWaiting.push(change);
    }

    this.awaitingReadback.length = 0;
    this.awaitingReadback.push(...stillWaiting);
  }

  /** Changes awaiting pilot confirmation, for the UI and tests. */
  getAwaitingReadbackCount(): number {
    return this.awaitingReadback.length;
  }

  /**
   * Apply every queued change. Runs at the start of a tick, after the clock advances.
   *
   * AircraftState fields are readonly, so each change builds a complete replacement
   * object rather than mutating a copy. That keeps the immutability guarantee the rest of
   * the simulation relies on.
   */
  private applyPendingChanges(): void {
    if (this.pendingChanges.length === 0) return;

    const changes = [...this.pendingChanges];
    this.pendingChanges.length = 0;

    for (const change of changes) {
      const aircraft = this.manager.get(change.aircraftId);
      if (!aircraft) continue; // Aircraft despawned between issue and execution.
      if (
        change.awaitingLandingClearance &&
        (aircraft.clearance?.type === 'LANDING' ||
          (aircraft.phase !== 'APPROACH' && aircraft.phase !== 'FINAL_APPROACH'))
      )
        continue;

      const now = this.clock.getTime();

      const updated: AircraftState = {
        ...aircraft,
        clearance: change.clearance !== undefined ? change.clearance : aircraft.clearance,
        phase: change.phase !== undefined ? change.phase : aircraft.phase,
        ...(change.clearance?.type === 'GO_AROUND' || change.clearance?.type === 'LANDING'
          ? { awaitingLandingClearance: false }
          : change.awaitingLandingClearance
            ? { awaitingLandingClearance: true }
            : {}),
        approachCleared:
          change.approachCleared !== undefined ? change.approachCleared : aircraft.approachCleared,
        stabilisedOnFinal:
          change.stabilisedOnFinal !== undefined
            ? change.stabilisedOnFinal
            : aircraft.stabilisedOnFinal,
        taxiRouteNodeIds:
          change.routeNodeIds !== undefined ? change.routeNodeIds : aircraft.taxiRouteNodeIds,
        targetSpeed:
          change.targetSpeedKnots !== undefined
            ? knots(change.targetSpeedKnots)
            : aircraft.targetSpeed,
        targetAltitude:
          change.targetAltitudeFT !== undefined
            ? altitudeMSL(change.targetAltitudeFT)
            : aircraft.targetAltitude,
        targetHeading:
          change.targetHeadingDegrees !== undefined
            ? normalizeHeading(change.targetHeadingDegrees)
            : aircraft.targetHeading,
        taxiStopped: change.taxiStopped !== undefined ? change.taxiStopped : aircraft.taxiStopped,
        // A takeoff or landing clearance names a runway; write it back so the phase transition,
        // the approach guidance and the occupancy tracking all use the cleared runway rather
        // than whatever was assigned at spawn.
        assignedRunway:
          change.assignedRunway !== undefined ? change.assignedRunway : aircraft.assignedRunway,
      };

      this.manager.setState(updated.id, updated);

      // Phase B: Ground path recalculation on takeoff clearance.
      // When a TAKEOFF clearance names a runway different from the one the current taxi route
      // targets (encoded in its holding-point node), recompute the route from the aircraft's
      // present position to the newly cleared runway's holding point. Without this the aircraft
      // would keep taxiing toward the old runway's hold while the clearance pointed elsewhere.
      if (
        change.clearance?.type === 'TAKEOFF' &&
        updated.phase === 'TAXI_OUT' &&
        updated.taxiRouteNodeIds !== null &&
        updated.taxiRouteNodeIds.length > 0
      ) {
        this.recalculateTaxiRouteToRunway(updated);
      }

      // A change landing means the pilot asked for something and got an answer, so the request is no
      // longer outstanding. Without this the entry stayed in the radio system's pending list forever:
      // the aircraft kept its "waiting" marker on screen and the pilot re-asked every retry window for
      // the rest of the scenario, which reads as a controller who never responded.
      if (change.deferPilotRequest) this.radioSystem.deferPilotRequest(change.aircraftId, now);
      else this.radioSystem.resolveRequest(change.aircraftId);

      // Takeoff and landing were already transmitted and confirmed in processReadbacks.
      if (change.phraseology === undefined || this.transmittedClearances.has(change)) continue;
      const section =
        change.awaitingLandingClearance ||
        change.clearance?.type === 'LINE_UP' ||
        aircraft.phase === 'FINAL_APPROACH' ||
        aircraft.phase === 'WAITING_BEFORE_RUNWAY'
          ? 'TOWER'
          : aircraft.controlSection;
      this.radioSystem.enqueue(
        this.radioSystem.buildInstruction(
          aircraft.callsign,
          change.phraseology,
          now,
          aircraft.id,
          section,
          change.radioSummaryJa,
        ),
      );
      if (change.radioReadback) {
        this.radioSystem.enqueue(
          this.radioSystem.buildPilotReadback(
            aircraft,
            change.radioReadback,
            now,
            change.radioSummaryJa,
            section,
          ),
        );
      }
    }
  }

  /**
   * Phase B: Recompute a taxiing aircraft's route to the holding point of its newly cleared runway.
   *
   * Called when a TAKEOFF clearance changes the assigned runway while the aircraft is still
   * TAXI_OUT with an active route. The origin is derived from the aircraft's actual position
   * (same logic as the UI's issueTaxi), and the destination is the new runway's right-side
   * holding point. If no path exists the existing route is kept rather than dropping the
   * aircraft into a route-less state mid-taxiway.
   */
  private recalculateTaxiRouteToRunway(aircraft: AircraftState): void {
    const currentRoute = aircraft.taxiRouteNodeIds;
    if (currentRoute === null || currentRoute.length === 0) return;

    // Determine the runway the current route targets by inspecting its holding-point node.
    const targetNodeId = currentRoute[currentRoute.length - 1]!;
    const match = /RWY([A-Z0-9]+)_HOLDING/.exec(targetNodeId);
    const routeRunwayId = match ? `RWY${match[1]}` : null;

    // Only recalculate when the cleared runway differs from the route's target.
    if (routeRunwayId === aircraft.assignedRunway) return;

    const runway = this.airport.runways.find((r) => r.id === aircraft.assignedRunway);
    if (!runway) return;

    const origin = resolveTaxiOrigin(this.taxiwayGraph, aircraft.position);
    if (origin === null) return;

    const holdPoint = holdingPointNodeId(runway, 'RIGHT');
    const route = this.taxiwayGraph.findPath(origin, holdPoint);
    if (route === null) return; // Keep the old route rather than stranding the aircraft.

    const updated: AircraftState = {
      ...aircraft,
      taxiRouteNodeIds: [...route.nodeIds],
    };
    this.manager.setState(updated.id, updated);
  }

  /** The airport this scenario runs at. */
  getAirport(): AirportData {
    return this.airport;
  }

  /** Runway occupancy and sequencing. Read-only from the caller's perspective. */
  getRunwayController(): RunwayController {
    return this.runwayController;
  }

  /** The safety checker, for inspecting findings after a tick. */
  getSafetyChecker(): SafetyChecker {
    return this.safetyChecker;
  }

  /** The auto-controller that handles sectors outside the player's duty. */
  getAutoController(): AutoController | null {
    return this.autoController;
  }

  /** Get all recorded physics invariant violations for debugging. */
  /** Get the completions map: aircraft id → terminal phase for completed/removed aircraft. */
  getCompletions(): ReadonlyMap<string, string> {
    return this.completions;
  }

  /** Get cumulative violation count including those beyond the detailed log cap. */
  getCumulativeViolationCount(): number {
    return this.physicsChecker.getCumulativeViolationCount();
  }

  /** Per-type cumulative physics violations, independent of the detail log cap. */
  getPhysicsViolationCountByType(type: PhysicsViolation['violationType']): number {
    return this.physicsChecker.getViolationCountByType(type);
  }

  /** Check if the physics violation detailed log cap has been hit. */
  isPhysicsCapHit(): boolean {
    return this.physicsChecker.isCapHit();
  }

  getPhysicsViolations(): readonly PhysicsViolation[] {
    return this.physicsChecker.getViolations();
  }

  /**
   * Assign the player's duty section. Aircraft in that section are left to the player;
   * every other sector is driven by the auto-controller through the normal command path.
   */
  setPlayerDuty(duty: ControlSection | null): void {
    if (this.autoController === null) return;

    this.autoController = new AutoController({
      playerDuty: duty,
      airport: this.airport,
      graph: this.taxiwayGraph,
    });
  }

  /** The surface movement network. */
  getTaxiwayGraph(): TaxiwayGraph {
    return this.taxiwayGraph;
  }

  /** The running score tracker. */
  getScoreTracker(): ScoreTracker {
    return this.scoreTracker;
  }

  /** The current scenario score, computed on demand. */
  getScore(): ScenarioScore {
    return this.scoreTracker.score();
  }

  /** The radio system, for issuing and receiving transmissions. */
  getRadioSystem(): RadioSystem {
    return this.radioSystem;
  }

  /** The active scenario manager, or null when no scenario is loaded. */
  getScenarioManager(): ScenarioManager | null {
    return this.scenarioManager;
  }

  /** True when the loaded scenario has ended. */
  get scenarioComplete(): boolean {
    return this.scenarioEnded;
  }

  /**
   * §17: Check whether FULL_SCHEDULE_VALIDATION should continue or stop.
   *
   * Returns true when validation is active AND not all scheduled aircraft have been
   * spawned yet. The harness uses this to determine when to stop running ticks.
   */
  get validationShouldContinue(): boolean {
    if (this.validationMode !== 'FULL_SCHEDULE_VALIDATION') return false;
    if (this.scenarioManager === null) return false;
    return !this.scenarioManager.allSpawned;
  }

  /**
   * Load a scenario and prepare to run it.
   *
   * Existing aircraft are cleared: a scenario defines its own traffic, so leaving the
   * previous run's aircraft in place would double up. The clock restarts from zero
   * because scenario times are relative to the scenario start.
   */
  /**
   * Recreate every airport-dependent subsystem for a different airport.
   *
   * The engine is constructed once and scenarios load into it, so switching fields
   * means rebuilding the taxiway graph, runway controller, landing coordinator,
   * command bus and radio rather than mutating them in place.
   */
  private rebuildForAirport(airport: AirportData): void {
    this.airport = airport;

    // The manager holds its own airport reference for runway lookups, elevation and
    // touchdown geometry. Without this it kept the previous airport's data after a
    // scenario load switched fields, so flyApproach and detectTouchdown could not find
    // the cleared runway and arrivals never stabilised on final.
    this.manager.reconfigureAirport(airport);

    this.runwayController.reconfigure({ airport });
    this.taxiwayGraph = buildTaxiwayGraph(airport);
    this.taxiExecutor.reconfigureGraph(this.taxiwayGraph);
    this.landingCoordinator.reconfigure({ graph: this.taxiwayGraph, airport });
    this.commandBus?.reconfigure({ airport, taxiwayGraph: this.taxiwayGraph });
    this.radioRunways = new Map(airport.runways.map((runway) => [runway.id, runway]));
    this.radioSystem.setAirportName(
      airport.frequencies.tower.name.replace(/ Tower$/i, ''),
      airport.frequencies,
    );
  }

  loadScenario(definition: ScenarioDefinition): void {
    // The scenario names its airport by id; resolve it through the registry so a
    // scenario for Itami actually runs at Itami. An explicit options.airport still
    // wins, which keeps tests and smoke checks able to pin a specific field.
    if (!this.airportPinned) {
      this.rebuildForAirport(getAirport(definition.airportId));
    }

    this.scenarioManager = new ScenarioManager(definition, { airport: this.airport });
    this.scenarioEnded = false;

    // The scenario's wind drives clearance phraseology. Without this the radio kept its
    // construction-time default and read out a wind that matched nothing on screen.
    this.radioSystem.setWind(definition.weather.windDirection, definition.weather.windSpeed);

    // A.6: Update the physics checker's wind parameters and reset its state.
    this.physicsChecker.setWind(definition.weather.windSpeed, definition.weather.windDirection);
    this.physicsChecker.reset();

    // Clear anything left over from a previous run.
    for (const aircraft of this.manager.getAll()) {
      // A.6: Clean up physics checker tracking for each removed aircraft.
      this.physicsChecker.remove(aircraft.id);
      this.manager.remove(aircraft.id);
    }

    this.clock.reset();
    this.commandQueue.length = 0;
    this.pendingEvents.length = 0;
    this.runwayController.reset();
    this.safetyChecker.reset();
    this.groundYield.reset();
    this.scoreTracker.reset();
    this.radioSystem.reset();
  }

  /** Forget a reroute suggestion so a later hold can raise it again. */
  clearRerouteSuggestion(aircraftId: string): void {
    this.rerouteSuggested.delete(aircraftId);
  }

  /** Unload the current scenario. */
  unloadScenario(): void {
    this.scenarioManager = null;
    this.scenarioEnded = false;
  }

  /** Evaluate whether the loaded scenario has finished. */
  getCompletionStatus(): CompletionStatus | null {
    if (!this.scenarioManager) return null;

    const score = this.scoreTracker.score();

    const inputs: CompletionInputs = {
      aircraft: this.manager.getAll(),
      nowSeconds: this.clock.getTime(),
      separationViolations: score.statistics.separationViolations,
      averageDelayMinutes: score.statistics.averageDelayMinutes,
      currentGrade: score.grade,
      // Objectives are derived from the fleet rather than read from the manager's set, which nothing
      // ever populates. Anything marked complete by hand still counts, so a scenario script or a test
      // can force an objective without fighting the derivation.
      // The tally belongs on the inputs themselves, not only inside the objective derivation. The
      // required-completed count reads it too: a departure that has left controlled airspace is no
      // longer in the fleet, so without this the scenario could never reach its aircraft total even
      // though every flight finished successfully.
      departedAircraft: this.countDeparted(),
      completedObjectives: [
        ...new Set([
          ...this.scenarioManager.completedObjectiveIds,
          ...evaluateObjectives(this.scenarioManager.scenario, {
            aircraft: this.manager.getAll(),
            nowSeconds: this.clock.getTime(),
            separationViolations: score.statistics.separationViolations,
            averageDelayMinutes: score.statistics.averageDelayMinutes,
            currentGrade: score.grade,
            completedObjectives: [],
            // Departures are removed once they leave controlled airspace, so the tally is what lets
            // an objective like "complete two departures" still be true after they have gone.
            departedAircraft: this.countDeparted(),
          }),
        ]),
      ],
    };

    return checkCompletion(this.scenarioManager.scenario, inputs);
  }

  /** The scenario seed, for save files and replay verification. */
  getSeed(): number {
    return this.seed;
  }

  /** Access to the seeded RNG for subsystems that need randomness. */
  getRandom(): SeededRandom {
    return this.rng;
  }

  /** The aircraft manager, for command application and inspection. */
  getAircraftManager(): AircraftManager {
    return this.manager;
  }

  get currentTick(): number {
    return this.clock.getTick();
  }

  getCurrentTime(): Seconds {
    return this.clock.getTime();
  }

  getTimeScale(): TimeScale {
    return this.loop.getTimeScale();
  }

  /** Set the simulation speed. Valid values are 1, 2, 5 and 10. */
  setTimeScale(scale: TimeScale): void {
    this.loop.setTimeScale(scale);
  }

  /** Queue a command. It takes effect on the next tick's step 2. */
  enqueueCommand(command: Command): void {
    this.commandQueue.push(command);
  }

  /** Subscribe to events. Returns an unsubscribe function. */
  subscribe(listener: (event: SimulationEvent) => void): () => void {
    // Listeners are stored in a single array; order of subscription is the order
    // of notification, which keeps replay output stable.
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) this.listeners.splice(index, 1);
    };
  }

  private readonly listeners: ((event: SimulationEvent) => void)[] = [];

  /** Add an aircraft to the running scenario. */
  spawn(state: AircraftState): void {
    this.manager.add(state);

    // Register the schedule so punctuality can be measured. Without this the score tracker has no
    // scheduled times to compare against and reports zero delay for every aircraft, which would make
    // on-time performance a free score rather than something the player earned.
    this.scoreTracker.registerSchedule({
      aircraftId: state.id,
      callsign: state.callsign,
      scheduledDeparture: state.scheduledDeparture,
      scheduledArrival: state.scheduledArrival,
    });
  }

  /** Remove an aircraft, e.g. when it has left controlled airspace. */
  despawn(id: AircraftId): boolean {
    // A.6: Clean up physics checker tracking alongside the manager removal.
    this.physicsChecker.remove(id);
    return this.manager.remove(id);
  }

  /** A read-only snapshot for rendering. */
  snapshot(): SimulationSnapshot {
    return {
      tick: this.currentTick,
      atSeconds: this.getCurrentTime(),
      aircraft: this.manager.getAll(),
      timeScale: this.getTimeScale(),
    };
  }

  // ---------------------------------------------------------------------------
  // The pipeline
  // ---------------------------------------------------------------------------

  /**
   * Run exactly one simulation tick through all eight stages.
   * This is the only way time advances inside the engine.
   */
  step(): void {
    // 1. Advance the clock. Everything downstream reads time from here.
    this.clock.advanceOneTick();

    // 2. Apply controller instructions that were validated on an earlier tick. These
    // run before physics so a clearance issued this tick affects this tick's movement.
    //
    // Readbacks are processed first: a clearance released by a confirmed readback should take
    // effect on the same tick it was confirmed, not one tick later.
    this.processReadbacks();
    this.applyPendingChanges();

    // 3. Process legacy engine commands (target heading/altitude/speed set directly).
    this.processCommandQueue();

    // 3 & 4. Physics and autonomous behaviour are applied together per aircraft:
    // physics moves the aircraft, then the transition table decides whether its
    // phase changes as a result. Splitting them across two loops would let a
    // transition observe a position from the previous tick.
    this.manager.step();

    // 3c. Physics invariant check: detect violations without correcting state.
    // Runs immediately after physics so we capture the exact transition that caused any issue.
    this.physicsChecker.check(this.manager.getAll(), this.clock.getTime());

    // 4b. The auto-controller issues standard clearances for aircraft outside the
    // player's duty. It runs after physics so it sees current phases, and before safety
    // checks so its instructions are evaluated against fresh positions.
    if (this.autoController !== null) {
      this.autoController.tickFleet(
        this.manager.getAll(),
        { issueCommand: (command) => this.issueCommand(command) },
        this.clock.getTime(),
      );
    }

    // 5. Safety checks run after physics so they see real positions. The checker
    // itself lands in Phase 3; the hook is here so the order is already correct.
    this.runSafetyChecks();

    // 5b. Ground yield holds one aircraft of each taxiway conflict until it clears,
    // the way a real ground controller separates traffic. Runs after the safety check
    // so it acts on fresh findings.
    this.groundYield.tick(
      this.safetyChecker.findings.filter((f) => f.type === 'GROUND_CONFLICT'),
      this.manager.getAll(),
      { issueCommand: (command) => this.issueCommand(command) },
      this.clock.getTime(),
    );

    // 5c. Reroute suggestions: an aircraft held on its taxi route for too long may be
    // waiting behind a conflict that will not clear soon. Offer alternative routes so
    // the player can send it around instead of stacking up. Emits at most one event per
    // aircraft per threshold crossing, tracked by the suggested set below.
    const now = this.clock.getTime();
    for (const state of this.manager.getAll()) {
      // A moving aircraft has no active hold: forget any suggestion so a later hold
      // can raise it again.
      if (!state.taxiStopped) {
        this.rerouteSuggested.delete(state.id);
        continue;
      }
      const heldSeconds = state.taxiStoppedSeconds ?? 0;
      if (heldSeconds < REROUTE_SUGGESTION_SECONDS) continue;
      if (this.rerouteSuggested.has(state.id)) continue;

      // Only suggest when alternatives actually exist.
      const route = state.taxiRouteNodeIds;
      if (route === null || route.length < 2) continue;

      const origin = resolveTaxiOrigin(this.taxiwayGraph, state.position);
      const candidates =
        origin === null
          ? []
          : this.taxiwayGraph.findCandidateRoutes(origin, route[route.length - 1]!, 3);

      this.rerouteSuggested.add(state.id);
      this.pendingEvents.push({
        type: 'REROUTE_SUGGESTED',
        aircraftId: state.id,
        reason: 'HELD_TOO_LONG',
        candidateCount: candidates.length,
        atSeconds: now,
      });
    }

    // 6. Scenario progression: spawn scheduled aircraft and detect completion. Runs
    // after physics so the active count reflects aircraft that have already left.
    this.runScenarioTick();

    // 7. Radio traffic: pilots generate requests from their current state and any
    // readback that has expired is repeated. This runs after physics so a request
    // reflects where the aircraft actually is, not where it was at the start of the
    // tick.
    this.runRadioTick();

    // 8. Emit events for everything detected above, against a consistent state.
    this.emitPendingEvents();

    // 9. Clean up aircraft that have reached a terminal phase and been removed.
    this.cleanupCompleted();
  }

  /**
   * Consume real elapsed time and run as many ticks as it implies.
   * Returns the schedule so a renderer knows how far to interpolate.
   */
  advanceRealTime(frameSeconds: number): FrameSchedule {
    const schedule = this.loop.consumeFrame(frameSeconds);
    for (let i = 0; i < schedule.tickCount; i++) {
      this.step();
    }
    return schedule;
  }

  /** Run `count` ticks without any real-time accounting. Used by tests. */
  runTicks(count: number): void {
    if (!Number.isInteger(count) || count < 0) {
      throw new RangeError(`runTicks: count must be a non-negative integer, got ${count}`);
    }
    for (let i = 0; i < count; i++) this.step();
  }

  /** Run `seconds` worth of ticks. */
  runSeconds(seconds: number): void {
    const ticks = Math.round(seconds / FIXED_DT);
    this.runTicks(ticks);
  }

  // ---------------------------------------------------------------------------
  // Pipeline stages
  // ---------------------------------------------------------------------------

  /** Step 2: apply every queued command, then clear the queue. */
  private processCommandQueue(): void {
    if (this.commandQueue.length === 0) return;

    const commands = [...this.commandQueue];
    this.commandQueue.length = 0;

    for (const command of commands) {
      const state = this.manager.get(command.aircraftId);
      if (!state) continue; // Command for a despawned aircraft is dropped silently.

      switch (command.kind) {
        case 'SET_TARGET_HEADING':
          this.manager.setState(command.aircraftId, {
            ...state,
            targetHeading: normalizeHeading(degrees(command.heading)),
          });
          break;
        case 'SET_TARGET_ALTITUDE':
          this.manager.setState(command.aircraftId, {
            ...state,
            targetAltitude: altitudeMSL(command.altitude),
          });
          break;
        case 'SET_TARGET_SPEED':
          this.manager.setState(command.aircraftId, {
            ...state,
            targetSpeed: knots(command.speed),
          });
          break;
        case 'CLEAR_CLEARANCE':
          this.manager.setState(command.aircraftId, { ...state, clearance: null });
          break;
      }
    }
  }

  /**
   * Step 5: separation and runway conflict checks.
   *
   * Occupancy is rebuilt first so the conflict scan sees a runway state consistent
   * with the positions it inspects, then both scans run against the same snapshot.
   * Findings become events; the checker never moves aircraft itself.
   */
  /**
   * Advance the loaded scenario for this tick.
   *
   * Spawns any aircraft whose scheduled time has arrived, then checks whether the
   * scenario has finished. With no scenario loaded this is a no-op, so an engine can be
   * driven without one.
   */
  private runScenarioTick(): void {
    const manager = this.scenarioManager;
    if (!manager) return;

    const now = this.clock.getTime();

    // Once the scenario has ended there is nothing left to schedule.
    if (this.scenarioEnded) return;

    // §12: Only count actively operating aircraft toward traffic density limits.
    // Aircraft in terminal phases (AT_GATE_COMPLETED, EXITED_AIRSPACE, CRASHED) have
    // finished their operation and should not block new spawns. Physical occupancy of
    // parking spots is separate and handled by the landing coordinator.
    const activeCount = this.manager.getActiveCount();
    const result: ScenarioUpdateResult = manager.update(now, activeCount);

    for (const entry of result.toSpawn) {
      const placement = manager.placementFor(entry);

      // Spawn through the engine's own path so the aircraft is registered normally.
      const spawned = makeScenarioAircraft(entry, placement, this.airport);

      // Assign a runway from the scenario's active runways when the scenario names more than
      // one. Departures and arrivals both get the first active runway by default; a later
      // clearance can change it. This replaces the spawn-factory's unconditional runways[0],
      // which ignored what the scenario said was in use.
      const activeRunways = this.scenarioManager?.scenario.activeRunways ?? [];
      if (activeRunways.length > 0) {
        const airport = this.airport;
        const match = airport.runways.find((r) => activeRunways.includes(r.id));
        if (match) {
          this.spawn({ ...spawned, assignedRunway: match.id });
        } else {
          this.spawn(spawned);
        }
      } else {
        this.spawn(spawned);
      }

      // Mark only after a successful spawn, so a rejected aircraft keeps its schedule
      // entry and can appear later.
      manager.markSpawned(entry.aircraftId);

      this.pendingEvents.push({
        type: 'AIRCRAFT_SPAWNED',
        aircraftId: entry.aircraftId,
        callsign: entry.callsign,
        operation: entry.operation,
        scheduledTimeSeconds: scheduledTimeFor(entry),
        atSeconds: now,
      });
    }

    // Completion is checked after spawning so a scenario whose last aircraft has just
    // appeared is not judged prematurely.
    const status = this.getCompletionStatus();

    if (status?.complete) {
      // §17: In FULL_SCHEDULE_VALIDATION mode, continue running even after game completion
      // until all scheduled aircraft have been spawned AND processed. This allows comprehensive
      // validation of every aircraft in the schedule without terminating early on success criteria.
      const shouldContinue =
        this.validationMode === 'FULL_SCHEDULE_VALIDATION' &&
        this.scenarioManager !== null &&
        !this.scenarioManager.allSpawned;

      if (!shouldContinue) {
        this.scenarioEnded = true;

        this.pendingEvents.push({
          type: 'SCENARIO_COMPLETED',
          kind: status.kind ?? 'TIME_EXPIRED',
          reason: status.reason ?? 'Scenario ended',
          atSeconds: now,
        });
      }
    }
  }

  /**
   * Advance radio traffic for this tick.
   *
   * Requests are generated from post-physics state, then delivered into the log so a
   * subscriber sees them in the same tick they were produced. The result is stored for
   * callers that want to inspect what the radio did without re-deriving it.
   */
  private runRadioTick(): void {
    const now = this.clock.getTime();
    const runway = this.getActiveRunwayOrNull();

    const result: RadioTickResult = this.radioSystem.tick(
      this.manager.getAll(),
      runway,
      now,
      this.radioRunways,
    );

    // Deliver everything queued during the tick so the log stays current.
    const delivered: readonly RadioMessage[] = this.radioSystem.drainQueue();

    for (const message of delivered) {
      this.pendingEvents.push({
        type: 'RADIO_MESSAGE',
        message,
      });
    }

    // Requests are reported separately: a UI needs to know something is awaiting a
    // decision, not just that text appeared.
    for (const request of result.newRequests) {
      this.pendingEvents.push({
        type: 'PILOT_REQUEST',
        request,
      });
    }

    this.syncPendingRequestFlags();

    for (const timeout of result.timeouts) {
      if (timeout.kind !== 'TIMED_OUT') continue;

      this.pendingEvents.push({
        type: 'READBACK_TIMEOUT',
        aircraftId: timeout.aircraftId,
        callsign: timeout.callsign,
        clearanceType: timeout.clearanceType,
        atSeconds: now,
      });
    }
  }

  /**
   * Mirror the radio system's pending requests onto each aircraft's `hasPendingRequest` flag.
   *
   * The flag existed on AircraftState and was set to false at spawn and never touched again, so a UI
   * reading it could never show that a pilot was waiting. Deriving it here rather than in the renderer
   * keeps the snapshot authoritative: anything consuming aircraft state sees the same answer the radio
   * layer has.
   *
   * Only writes when the value actually changes, so a steady stream of ticks does not produce a new
   * object per aircraft per tick.
   */
  private syncPendingRequestFlags(): void {
    const waiting = new Set<AircraftId>(
      this.radioSystem.pendingRequestsList.map((request) => request.aircraftId),
    );

    for (const state of this.manager.getAll()) {
      const shouldWait = waiting.has(state.id);

      if (state.hasPendingRequest === shouldWait) continue;

      this.manager.setState(state.id, { ...state, hasPendingRequest: shouldWait });
    }
  }

  /** The active runway, or null when the airport has none. */
  private getActiveRunwayOrNull(): RunwayData | null {
    try {
      return this.runwayController.activeRunway;
    } catch {
      return null;
    }
  }

  private runSafetyChecks(): void {
    if (!this.safetyEnabled) return;

    const now = this.clock.getTime();
    const aircraft = this.manager.getAll();

    this.runwayController.updateOccupancy(aircraft, now);
    const conflicts = this.runwayController.detectConflicts(aircraft);

    // The checker runs on its own cadence and may skip this tick; runway conflicts
    // are carried through either way because they are cheap and time-critical.
    const scanned = this.safetyChecker.checkAll(aircraft, now, conflicts);
    if (scanned) {
      this.scoreTracker.reconcileSeparationScan(
        this.safetyChecker.findings.filter((finding) => finding.type === 'SEPARATION_VIOLATION'),
        now,
      );
    }

    for (const finding of this.safetyChecker.findings) {
      this.recordSafetyFinding(finding, now);
    }
  }

  /** Buffer a safety or runway finding as an event. */
  private recordSafetyFinding(finding: SafetyFinding, now: Seconds): void {
    switch (finding.type) {
      case 'SEPARATION_VIOLATION':
        this.pendingEvents.push({
          type: 'SEPARATION_VIOLATION',
          aircraft1: finding.aircraft1,
          aircraft2: finding.aircraft2,
          lateralDistanceNM: finding.lateralDistanceNM,
          verticalDistanceFT: finding.verticalDistanceFT,
          severity: finding.severity,
          atSeconds: now,
        });
        break;

      case 'SEPARATION_WARNING':
        this.pendingEvents.push({
          type: 'SEPARATION_WARNING',
          aircraft1: finding.aircraft1,
          aircraft2: finding.aircraft2,
          lateralDistanceNM: finding.lateralDistanceNM,
          verticalDistanceFT: finding.verticalDistanceFT,
          atSeconds: now,
        });
        break;

      case 'GROUND_CONFLICT':
        this.pendingEvents.push({
          type: 'GROUND_CONFLICT',
          aircraft1: finding.aircraft1,
          aircraft2: finding.aircraft2,
          distanceMeters: finding.distanceMeters,
          severity: finding.severity,
          atSeconds: now,
        });
        break;

      case 'LANDING_SPACING_VIOLATION':
      case 'MIXED_OPERATION_CONFLICT':
      case 'UNAUTHORIZED_RUNWAY_ENTRY':
        this.pendingEvents.push({
          type: 'RUNWAY_CONFLICT',
          conflictType: finding.type,
          runway: finding.runway,
          aircraft1: finding.aircraft1,
          ...(finding.aircraft2 !== undefined ? { aircraft2: finding.aircraft2 } : {}),
          severity: finding.severity,
          atSeconds: now,
        });
        break;
    }
  }

  /** Buffer a runway occupancy change as an event. */
  private recordRunwayEvent(event: RunwayEvent): void {
    this.pendingEvents.push({
      type: event.type,
      runway: event.runway,
      aircraftId: event.aircraftId,
    });

    if (event.type !== 'RUNWAY_VACATED') return;
    const aircraft = this.manager.get(event.aircraftId);
    const runway = this.radioRunways.get(event.runway);
    if (aircraft?.phase === 'TAXI_IN' && aircraft.assignedRunway === event.runway && runway) {
      this.radioSystem.announceRunwayVacated(aircraft, runway, this.clock.getTime());
    }
  }

  /** Step 7: flush buffered events to subscribers. */
  private emitPendingEvents(): void {
    if (this.pendingEvents.length === 0) return;

    const events = [...this.pendingEvents];
    this.pendingEvents.length = 0;

    for (const event of events) {
      // Scoring observes the same stream subscribers see, so a score can never
      // disagree with what the player was shown.
      this.scoreTracker.ingest(event);

      for (const listener of [...this.listeners]) {
        listener(event);
      }
    }
  }

  /** Step 8: drop aircraft that have finished their scenario. */
  private cleanupCompleted(): void {
    for (const state of this.manager.getAll()) {
      if (!isTerminalPhase(state.phase)) continue;

      // Aircraft that flew away are removed outright. Those that reached a gate
      // stay in the list so the UI can show them as completed until the scenario
      // ends or the player clears them.
      if (state.phase === 'EXITED_AIRSPACE' || state.phase === 'CRASHED') {
        // Tally before removing. Objectives are derived from the fleet, and a departed aircraft is
        // gone from it — so deriving "two departures completed" from the live list could never be
        // true once those aircraft had left. The tally outlives the aircraft.
        this.recordCompletion(state);

        // A.6: Remove from physics checker tracking so previousStates does not grow unboundedly.
        this.physicsChecker.remove(state.id);
        this.manager.remove(state.id);
      }
    }
  }

  /** How many departures have left controlled airspace this shift. */
  private countDeparted(): number {
    let count = 0;

    for (const [id, phase] of this.completions) {
      // The manager no longer holds the aircraft, so its operation is not recoverable from the fleet.
      // Look it up in the schedule instead, which outlives the aircraft.
      const entry = this.scenarioManager?.scenario.aircraftSchedule.find(
        (scheduled) => scheduled.aircraftId === id,
      );

      if (entry?.operation === 'DEPARTURE' && phase === 'EXITED_AIRSPACE') count += 1;
    }

    return count;
  }

  /**
   * Note that an aircraft finished its journey, for objective evaluation.
   *
   * Keyed by aircraft id rather than by operation and phase. Keying on the pair collapsed every
   * departure into a single entry, so a scenario with two departures tallied one and could never
   * satisfy an objective that asked for two. The id is unique per flight, which makes the set a true
   * count of distinct aircraft.
   */
  private recordCompletion(state: AircraftState): void {
    this.completions.set(state.id, state.phase);
  }

  /** Buffer a phase-change record as an event. */
  private recordPhaseChange(record: PhaseChangeRecord): void {
    // Touching down is the moment landing spacing starts counting from, so the
    // runway controller needs to hear about it at the same time as everyone else.
    if (record.to === 'LANDING_ROLL') {
      this.runwayController.recordTouchdown(record.aircraftId, record.atSeconds);
    }

    // Sector handoff: the control section follows the flight's progress through the airport.
    // This is a rule-based auto-controller; the player always controls whichever section the
    // scenario assigns to them, and the others are handled by these rules so the strip list can
    // show who owns each aircraft.
    this.applySectorHandoff(record);

    // An aircraft entering TAXI_IN needs somewhere to go. Assign its gate route here rather than
    // in the physics layer: which exit it came off at and which stand it is bound for are airport
    // facts, not kinematics.
    if (record.to === 'TAXI_IN') {
      this.assignGateRoute(record.aircraftId);
    }

    // Task 2: Runway entry path generation replaces the old A.5 centerline projection.
    // When entering ENTERING_RUNWAY, generate a continuous path from the hold position
    // to the runway centerline using straight+arc segments. The ground motion model
    // (taxi-executor) follows this path naturally without teleportation.
    if (record.to === 'ENTERING_RUNWAY') {
      this.setupRunwayEntryPath(record.aircraftId);
    }

    this.pendingEvents.push({
      type: 'AIRCRAFT_PHASE_CHANGED',
      aircraftId: record.aircraftId,
      callsign: record.callsign,
      from: record.from,
      to: record.to,
      reason: record.reason,
      atSeconds: record.atSeconds,
    });
  }

  /**
   * Move an aircraft between control sections as its phase changes.
   *
   * The mapping mirrors real sectorisation: ground handles taxi before departure, tower handles
   * the runway environment, departure and approach handle the air, and ground takes over again
   * after landing. An aircraft in a section the player does not control is still simulated; the
   * section only records ownership for display and future AI handoff.
   */
  private applySectorHandoff(record: PhaseChangeRecord): void {
    const aircraft = this.manager.get(record.aircraftId);
    if (aircraft === undefined) return;

    if (record.pilotInitiated) {
      this.radioSystem.getReadbackSimulator().cancel(aircraft.id);
      const pending = this.awaitingReadback.findIndex(
        (change) => change.aircraftId === aircraft.id,
      );
      if (pending >= 0) this.awaitingReadback.splice(pending, 1);
      this.radioSystem.announceMissedApproach(aircraft, record.atSeconds);
    }

    const next = sectorForPhase(record.to, aircraft.operation);
    if (next === aircraft.controlSection) return;

    this.manager.setState(record.aircraftId, { ...aircraft, controlSection: next });
  }

  /**
   * Give a landed aircraft a route to its gate.
   *
   * Called when an aircraft enters TAXI_IN. Failures are silent by design: an aircraft with no
   * assigned gate simply stays put rather than the engine throwing mid-tick, and the player can
   * still issue a taxi clearance manually.
   */
  private assignGateRoute(aircraftId: AircraftId): void {
    const aircraft = this.manager.get(aircraftId);
    if (!aircraft) return;

    // An aircraft that has already reached its stand must not be re-routed. Checking only for a
    // non-empty route was not enough: an aircraft that arrived with an empty array would fall
    // through and get its heading reset every tick, which froze it in place.
    if (aircraft.gateArrived) return;

    // An aircraft already routed has somewhere to be; do not overwrite an in-progress route.
    if (aircraft.taxiRouteNodeIds && aircraft.taxiRouteNodeIds.length > 0) return;

    const result = this.landingCoordinator.assignGateRoute(aircraft);
    if (!result.ok) return;

    const { assignment } = result;

    // Mark the runway vacated so the TAXI_IN physics does not keep treating the aircraft as
    // sitting on the active surface, and install the route.
    //
    // stoppedOnRunway is cleared at the same time. It records that the rollout has finished, which
    // was true on the runway but is misleading once the aircraft is moving again: leaving it set
    // would report an aircraft taxiing at 25 kt as having come to a stop.
    this.manager.setState(aircraftId, {
      ...aircraft,
      vacatedRunway: true,
      stoppedOnRunway: false,
      taxiStopped: false,
      taxiRouteNodeIds: assignment.routeNodeIds,
      // Set target heading instead of instant heading change. The taxi executor
      // will steer gradually toward this target using ground turn rate limits.
      targetHeading: assignment.exitHeading,
    });
  }

  /**
   * A.5: Project an aircraft onto the assigned runway's centerline at TAKEOFF_ROLL entry.
   *
   * Hold points are offset from the centerline (e.g., 45 m for Itami) so that taxiing
   * traffic does not block the runway. Without projection, the takeoff roll starts off-
   * centreline and the aircraft drifts further away as it accelerates. This method
   * projects the position onto the centerline using proper coordinate geometry and sets
  /**
   * Task 2: Set up a continuous runway entry path when transitioning to ENTERING_RUNWAY.
   */
  private setupRunwayEntryPath(aircraftId: AircraftId): void {
    const aircraft = this.manager.get(aircraftId);
    if (!aircraft) return;

    const runwayId = aircraft.assignedRunway;
    if (runwayId === null) return;

    const runway = this.airport.runways.find((r) => r.id === runwayId);
    if (!runway) return;

    // Generate the entry path from current position to centerline alignment point.
    const entryPath = generateRunwayEntryPath(aircraft.position, runway);
    if (!entryPath || entryPath.waypoints.length < 2) return;

    // Convert waypoints to node IDs for the taxi executor.
    // We create synthetic nodes along the path that the executor can follow.
    const nodeIds: string[] = [];
    for (let i = 0; i < entryPath.waypoints.length; i++) {
      const nodeId = `ENTRY_${aircraftId}_${i}`;
      // Register the waypoint as a temporary node in the graph if needed.
      // For now, store the path positions directly on the aircraft state.
      nodeIds.push(nodeId);
    }

    // Set the target heading to the runway direction so the ground motion model
    // naturally turns toward it during ENTERING_RUNWAY and LINING_UP phases.
    const runwayHeading = normalizeHeading(runway.physicalHeadingTrue);

    this.manager.setState(aircraftId, {
      ...aircraft,
      targetHeading: runwayHeading,
      // Store entry path waypoints for the engine tick to process.
      // The taxi executor will use these as intermediate targets.
      taxiRouteNodeIds: nodeIds,
    });
  }

  /**
   * Task 3: Step an aircraft during ENTERING_RUNWAY or LINING_UP using direct ground motion.
   *
   * Steers toward the runway centerline using updateGroundTurn (limited by nosewheel turn rate)
   * and moves forward using updateHorizontalPosition at taxi speed. This replaces the old
   * projectOntoRunwayCenterline teleport with continuous physical movement.
   *
   * Returns updated state with distanceTravelledOnRunway incremented so the transition
   * conditions can detect when alignment is achieved.
   */
  private stepRunwayEntry(state: AircraftState, dt: number): AircraftState {
    const runwayId = state.assignedRunway;
    if (runwayId === null) return state;

    const runway = this.airport.runways.find((r) => r.id === runwayId);
    if (!runway) return state;

    const profile = getPerformanceProfile(state.type);
    const runwayHeading = normalizeHeading(runway.physicalHeadingTrue);

    // Target speed: accelerate during ENTERING_RUNWAY, slow down during LINING_UP.
    const targetSpeedKt = state.phase === 'ENTERING_RUNWAY' ? 15 : 8;
    const currentMPS = knotsToMPS(state.speed);
    const targetMPS = knotsToMPS(knots(targetSpeedKt));
    const accelRate = profile.ground.groundAccelerationRate;
    const maxAccel = accelRate * dt;
    const diff = targetMPS - currentMPS;
    const newMPS = Math.abs(diff) <= maxAccel ? targetMPS : currentMPS + Math.sign(diff) * maxAccel;
    const speed = mpsToKnots(newMPS as SpeedMPS);

    // Determine target heading based on phase.
    let newHeading = state.heading;

    if (state.phase === 'ENTERING_RUNWAY') {
      // Steer toward a point ahead on the centerline to begin crossing onto the runway.
      // Use a point further along the runway to get a meaningful bearing.
      const targetPoint = nearestPointOnCenterline(state.position, runway);
      const dx = targetPoint.x - state.position.x;
      const dy = targetPoint.y - state.position.y;
      const distToTarget = Math.hypot(dx, dy);

      if (distToTarget > 2 && speed > 1) {
        const targetBearing = normalizeHeading((Math.atan2(dx, dy) * 180) / Math.PI);
        newHeading = updateGroundTurn(state.heading, targetBearing, profile, dt);
      } else {
        // Close to centerline: start turning toward runway heading.
        newHeading = updateGroundTurn(state.heading, runwayHeading, profile, dt);
      }
    } else if (state.phase === 'LINING_UP') {
      // §4: Follow the entry path by steering toward a point on the centerline ahead.
      // This corrects cross-track error while naturally aligning the heading.

      // Compute axis unit vector and current along-runway position.
      const dxAxis = runway.departureEndPosition.x - runway.thresholdPosition.x;
      const dyAxis = runway.departureEndPosition.y - runway.thresholdPosition.y;
      const axisLen = Math.hypot(dxAxis, dyAxis);
      if (axisLen > 1) {
        const uxAxis = dxAxis / axisLen;
        const uyAxis = dyAxis / axisLen;

        // Current along-runway position relative to threshold.
        const relX = state.position.x - runway.thresholdPosition.x;
        const relY = state.position.y - runway.thresholdPosition.y;
        const alongRunway = relX * uxAxis + relY * uyAxis;

        // Clamp target to stay within runway bounds (don't project past departure end).
        // Leave 20m margin from the departure end for safety.
        const maxAlong = axisLen - 20;
        const targetAlong = Math.min(alongRunway + 50, maxAlong);
        const forwardDist = targetAlong - alongRunway;

        // Target point on centerline at targetAlong distance from threshold.
        const targetPoint = {
          x: runway.thresholdPosition.x + uxAxis * targetAlong,
          y: runway.thresholdPosition.y + uyAxis * targetAlong,
        };
        const dx = targetPoint.x - state.position.x;
        const dy = targetPoint.y - state.position.y;
        const distToTarget = Math.hypot(dx, dy);

        if (distToTarget > 1 && speed > 0.5 && forwardDist > 5) {
          // Still need to move forward along the runway: steer toward target.
          const targetBearing = normalizeHeading((Math.atan2(dx, dy) * 180) / Math.PI);
          newHeading = updateGroundTurn(state.heading, targetBearing, profile, dt);
        } else {
          // Close to target or at the end: align with runway heading for final precision.
          newHeading = updateGroundTurn(state.heading, runwayHeading, profile, dt);
        }
      } else {
        newHeading = updateGroundTurn(state.heading, runwayHeading, profile, dt);
      }
    }

    // Move forward using the ground motion model.
    const newPosition = updateHorizontalPosition(state.position, speed, newHeading, dt);

    // Track distance traveled for transition conditions.
    const movedDist = Math.hypot(
      newPosition.x - state.position.x,
      newPosition.y - state.position.y,
    );

    return {
      ...state,
      position: newPosition,
      heading: newHeading,
      speed,
      distanceTravelledOnRunway: state.distanceTravelledOnRunway + movedDist,
    };
  }

  getLandingCoordinator(): LandingCoordinator {
    return this.landingCoordinator;
  }

  /** Reset the engine to its initial state. Aircraft are not restored. */
  reset(): void {
    this.clock.reset();
    this.loop.reset();
    this.rng.reset();
    this.commandQueue.length = 0;
    this.pendingEvents.length = 0;
    this.manager.resetClock();

    // Safety state must be cleared too, or a replay would start from a runway that
    // still looks occupied and separation findings carried over from the previous run.
    this.runwayController.reset();
    this.safetyChecker.reset();
    this.groundYield.reset();
    this.scoreTracker.reset();
    this.radioSystem.reset();

    // A.6: Reset the physics checker so a replay starts with clean violation tracking.
    this.physicsChecker.reset();
  }

  /** Maximum frame time the loop will accept before dropping surplus. */
  static readonly MAX_FRAME_TIME = MAX_FRAME_TIME;
}
