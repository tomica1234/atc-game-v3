/**
 * Aircraft manager: owns every aircraft in the scenario and advances them one
 * tick at a time.
 *
 * The manager is deliberately dumb about *why* an aircraft moves — it applies
 * physics, then evaluates the phase transition table, then records what changed.
 * Deciding what to command is the engine's job (Phase 3+).
 */

import type { AircraftId, AircraftState, FlightPhase, RunwayId } from './aircraft-types';
import { isGroundPhase, isTerminalPhase } from './aircraft-types';
import { getPerformanceProfile, type AircraftPerformanceProfile } from './performance-profile';
import {
  findNextTransition,
  transitionsFrom,
  type AircraftLike,
  type PhaseTransition,
  type TransitionContext,
} from './phase-transitions';
import { glidePathAltitude, isStopped, shortestDiff } from '../physics/flight-model';
import { FIXED_DT } from '../clock/constants';
import type { Seconds } from '../units/time';
import { seconds } from '../units/time';
import { degreesToRadians } from '../units/angle';
import { altitudeAGL, altitudeMSL, aglToMsl } from '../units/altitude';
import {
  clampAltitude,
  ALTITUDE_CAPTURE_BAND_FT,
  updateHeadingDuringTurn,
  updateHorizontalPosition,
  updateSpeed,
  updateVerticalSpeed,
} from '../physics/flight-model';
import { knots, verticalSpeedFPM } from '../units/speed';
import { mslToAgl } from '../units/altitude';
import { distance } from '../math/vector2d';
import { isPositionOverRunway, toRunwayCoordinates } from '../airport/runway-geometry';
import type { AirportData, RunwayData } from '../airport/airport-data';
import { normalizeHeading } from '../units/angle';

/** A phase change that actually happened, recorded for the event stream. */
export interface PhaseChangeRecord {
  readonly aircraftId: AircraftId;
  readonly callsign: string;
  readonly from: FlightPhase;
  readonly to: FlightPhase;
  readonly reason: string;
  readonly atTick: number;
  readonly atSeconds: Seconds;
}

/** Options controlling how the manager advances aircraft. */
/** Altitude above the runway surface at which touchdown is detected, feet AGL. */
const TOUCHDOWN_THRESHOLD_AGL_FT = 50;

/** Lateral tolerance for considering an aircraft on the extended centreline, in metres. */
// Tolerance for lateral alignment on final. Must be close to the runway half-width so the
// aircraft actually stops correcting only when it is over the paved surface. The previous value
// of 300 m let an aircraft sit 170 m off centreline and still count as aligned, well outside
// the 23 m half-width of a typical runway, so touchdown detection never fired.
const TURN_ONTO_FINAL_TOLERANCE_M = 50;

/** Altitude error within which an approach counts as stabilised, in feet. */
const STABILISED_ALTITUDE_TOLERANCE_FT = 200;

/**
 * Maximum distance from the threshold at which an aircraft counts as stabilised on final.
 *
 * Without this gate an arrival that is already aligned and level far out triggers the
 * APPROACH -> FINAL_APPROACH transition immediately, then sits in FINAL_APPROACH for minutes
 * while it closes on the field. Touchdown detection only fires over the runway surface, so the
 * aircraft never lands until it arrives — but by then the phase has been wrong for a long time
 * and the controller sees "final approach" on a aircraft 50 km out.
 */
const STABILISED_ON_FINAL_MAX_DISTANCE_M = 5_000;

/**
 * Maximum lateral offset from the extended centreline at which an aircraft counts as
 * established on final. Prevents a premature transition when the aircraft is close in
 * distance but still on a parallel runway's track.
 */
const STABILISED_ON_FINAL_MAX_CROSS_TRACK_M = 500;

/**
 * Distance short of the threshold at which a procedure turn ends and normal approach guidance
 * resumes. Must be large enough for the aircraft to complete a stable turn and align with the
 * final approach track before lateral correction takes over.
 */
const PROCEDURE_TURN_EXIT_M = 3_000;

/** Speed an aircraft slows to on final approach, in knots. */
const APPROACH_SPEED_KT = 140;

/** Altitude at which a departing climb-out is considered complete, feet MSL. */
const CLIMB_OUT_ALTITUDE_FT = 10000;

/** Radius of controlled airspace around the field, metres. Matches the arrival entry distance. */
const CONTROLLED_AIRSPACE_RADIUS_M = 55560;

/** Phases in which an aircraft follows a taxi route under its own power. */
const TAXI_STEERABLE_PHASES: readonly FlightPhase[] = ['TAXI_OUT', 'TAXI_IN'];

export interface AircraftManagerOptions {
  /**
   * The airport whose runways and elevation the manager reasons about.
   *
   * Touchdown detection needs both: runway geometry to know whether an aircraft is over the
   * surface, and field elevation to convert mean sea level altitude into height above ground.
   */
  readonly airport: AirportData;

  /** Called whenever an aircraft changes phase. */
  readonly onPhaseChange?: (record: PhaseChangeRecord) => void;
  /** Runway occupancy predicate supplied by the runway controller. */
  readonly isRunwayClear?: (runway: string) => boolean;
  /**
   * Steer a taxiing aircraft along its assigned route.
   *
   * Injected rather than imported so the domain layer stays independent of the ground
   * layer. When absent, taxiing aircraft move straight ahead along their heading, which is
   * the behaviour this layer had before routes existed.
   */
  readonly onTaxiStep?: (state: AircraftState, dt: number) => AircraftState;
}

/**
 * Holds all aircraft and steps them forward.
 *
 * Aircraft are stored in insertion order and iterated in that same order, so a
 * given seed plus a given command sequence always produces an identical result.
 */
export class AircraftManager {
  private readonly airport: AirportData;
  private readonly aircraft = new Map<AircraftId, AircraftState>();
  /** Insertion-ordered ids, kept separate so iteration order is stable. */
  private readonly order: AircraftId[] = [];

  private tickCount = 0;
  private readonly onPhaseChange: ((record: PhaseChangeRecord) => void) | undefined;
  private readonly isRunwayClear: (runway: string) => boolean;
  private readonly onTaxiStep: ((state: AircraftState, dt: number) => AircraftState) | undefined;

  /**
   * Point the manager at a different airport after construction.
   *
   * `SimulationEngine.rebuildForAirport` updates every subsystem except this one, so an
   * aircraft loaded for Itami kept reasoning about Sakura's runways and elevation. The
   * runway lookup in `flyApproach` and `detectTouchdown` returned null because the id
   * existed at Itami but not at the stale airport the manager held.
   */
  reconfigureAirport(airport: AirportData): void {
    (this as unknown as { airport: AirportData }).airport = airport;
  }

  constructor(options: AircraftManagerOptions) {
    this.airport = options.airport;
    this.onPhaseChange = options.onPhaseChange;
    this.isRunwayClear = options.isRunwayClear ?? (() => true);
    this.onTaxiStep = options.onTaxiStep;
  }

  /** Add an aircraft. Throws if the id is already in use. */
  add(state: AircraftState): void {
    if (this.aircraft.has(state.id)) {
      throw new Error(`AircraftManager: duplicate aircraft id "${state.id}"`);
    }
    this.aircraft.set(state.id, state);
    this.order.push(state.id);
  }

  /** Remove an aircraft. Returns true if it was present. */
  remove(id: AircraftId): boolean {
    const existed = this.aircraft.delete(id);
    if (existed) {
      const index = this.order.indexOf(id);
      if (index >= 0) this.order.splice(index, 1);
    }
    return existed;
  }

  /** Get one aircraft by id, or undefined. */
  get(id: AircraftId): AircraftState | undefined {
    return this.aircraft.get(id);
  }

  /** All aircraft in insertion order. The array is a copy; states are shared. */
  getAll(): readonly AircraftState[] {
    return this.order
      .map((id) => this.aircraft.get(id))
      .filter((ac): ac is AircraftState => ac !== undefined);
  }

  /** All aircraft matching a predicate, in insertion order. */
  filter(predicate: (state: AircraftState) => boolean): readonly AircraftState[] {
    return this.getAll().filter(predicate);
  }

  get count(): number {
    return this.aircraft.size;
  }

  get currentTick(): number {
    return this.tickCount;
  }

  /** Current simulation time derived from the tick count. */
  get currentTime(): Seconds {
    return seconds(this.tickCount * FIXED_DT);
  }

  /** Replace an aircraft's state wholesale. Used by command application. */
  setState(id: AircraftId, next: AircraftState): void {
    if (!this.aircraft.has(id)) {
      throw new Error(`AircraftManager: cannot update unknown aircraft "${id}"`);
    }
    this.aircraft.set(id, next);
  }

  /** Resolve the performance profile for an aircraft. */
  profileOf(state: AircraftState): AircraftPerformanceProfile {
    return getPerformanceProfile(state.type);
  }

  /** All transitions declared out of an aircraft's current phase. */
  availableTransitions(id: AircraftId): readonly PhaseTransition[] {
    const state = this.aircraft.get(id);
    if (!state) return [];
    return transitionsFrom(state.phase);
  }

  /**
   * Steer an aircraft along its taxi route, when a hook is installed and the phase can taxi.
   *
   * Returns the state unchanged when there is no hook, no route, or the phase does not permit
   * ground movement — so an airborne aircraft with a stale route is never dragged back down.
   */
  private steerIfTaxiing(state: AircraftState, dt: number): AircraftState {
    if (!this.onTaxiStep) return state;
    if (!state.taxiRouteNodeIds || state.taxiRouteNodeIds.length === 0) return state;

    // PUSHBACK is moved by the tug, not by steering toward a waypoint.
    if (state.phase === 'PUSHBACK') return state;

    if (!TAXI_STEERABLE_PHASES.includes(state.phase)) return state;

    return this.onTaxiStep(state, dt);
  }

  /**
   * Flag an aircraft that has touched down on its assigned runway.
   *
   * The transition table already waits for `touchdownDetected`; this is what sets it. Detection
   * uses altitude above the runway elevation rather than mean sea level, so an airport at
   * elevation does not require the aircraft to be below zero feet MSL.
   */
  /**
   * Fly an aircraft that has been cleared for the approach.
   *
   * The controller issues the clearance; the aircraft does the flying. Two things happen here, both
   * of which nothing else in the codebase did:
   *
   * 1. Turn onto the runway's final approach track when far enough out to do so cleanly.
   * 2. Follow the glide path down to the threshold rather than descending straight to field
   *    elevation, which would put the aircraft on the ground well short of the runway.
   *
   * Once the aircraft is aligned and on the glide path it reports itself stabilised, which is what
   * the transition table waits for before allowing FINAL_APPROACH.
   */
  /**
   * Advance a climbing departure out of controlled airspace.
   *
   * Two things happen here because the transition table cannot express either. INITIAL_CLIMB waits on
   * climbOutComplete, which nothing set; and EN_ROUTE_DEPARTURE declares its guard as `() => false`
   * with a comment saying the engine's boundary check drives it — but no such check existed. Departures
   * therefore piled up in INITIAL_CLIMB and never counted as completed, which is why a scenario could
   * satisfy its criteria and still be reported as unfinished.
   */
  private advanceClimbOut(state: AircraftState): AircraftState {
    if (state.phase !== 'INITIAL_CLIMB' && state.phase !== 'EN_ROUTE_DEPARTURE') return state;

    const distanceFromField = distance(state.position, this.airport.referencePoint);

    // Climb out to the transition altitude before handing over. 10,000 ft is the conventional
    // transition level in both directions and keeps the climb phase meaningful rather than
    // instantaneous.
    if (state.phase === 'INITIAL_CLIMB') {
      // The altitude controller eases in inside the capture band and approaches its target
      // asymptotically, so an aircraft can settle just short of 10,000 ft and never cross it exactly.
      // Comparing against the transition altitude minus that band is what makes the climb-out fire at
      // all; requiring exact equality would leave departures in INITIAL_CLIMB forever.
      if (state.altitude < altitudeMSL(CLIMB_OUT_ALTITUDE_FT - ALTITUDE_CAPTURE_BAND_FT)) {
        return state;
      }

      return { ...state, phase: 'EN_ROUTE_DEPARTURE', climbOutComplete: true };
    }

    // Past the controlled airspace boundary the flight is gone. The radius matches the arrival entry
    // distance so departures and arrivals use the same envelope.
    if (distanceFromField < CONTROLLED_AIRSPACE_RADIUS_M) return state;

    return { ...state, phase: 'EXITED_AIRSPACE' };
  }

  private flyApproach(state: AircraftState): AircraftState {
    if (state.phase !== 'APPROACH' && state.phase !== 'FINAL_APPROACH') return state;

    const runway = state.assignedRunway === null ? null : this.runwayFor(state.assignedRunway);
    if (!runway) return state;

    // The final approach track runs along the runway, extended backwards from the threshold.
    const finalTrack = normalizeHeading(runway.physicalHeadingTrue);

    // Distance along the runway axis, measured from the threshold. Negative means short of it.
    const threshold = runway.thresholdPosition;
    const axisRadians = degreesToRadians(finalTrack);
    const alongAxis =
      (state.position.x - threshold.x) * Math.sin(axisRadians) +
      (state.position.y - threshold.y) * Math.cos(axisRadians);

    // Lateral offset from the extended centreline.
    const crossTrack =
      (state.position.x - threshold.x) * Math.cos(axisRadians) -
      (state.position.y - threshold.y) * Math.sin(axisRadians);

    // Procedure turn: when in APPROACH and past the threshold, fly the reciprocal heading until
    // the aircraft is well short of the threshold (alongAxis < -PROCEDURE_TURN_EXIT_M). This
    // gives a clean racetrack pattern instead of oscillating around the threshold plane. The
    // exit margin ensures the aircraft has turned far enough to establish on final before the
    // normal lateral correction logic takes over.
    // Procedure turn activates whenever the aircraft is in APPROACH and not yet well short of
    // the threshold. The distance-based exit (alongAxis < -PROCEDURE_TURN_EXIT_M) is sufficient:
    // once the aircraft has turned around and flown back past the threshold in the opposite
    // direction, it is far enough short for normal approach guidance to take over. Adding a
    // heading-alignment check prevented the turn from ever starting when the aircraft was already
    // pointing along the final track but moving away from the field.
    const needsProcedureTurn = state.phase === 'APPROACH' && alongAxis > -PROCEDURE_TURN_EXIT_M;

    // Turn when the aircraft is offset from the extended centreline by more than the tolerance.
    const shouldTurn = Math.abs(crossTrack) > TURN_ONTO_FINAL_TOLERANCE_M;

    if (needsProcedureTurn) {
      state = { ...state, targetHeading: normalizeHeading(finalTrack + 180) };
    } else if (shouldTurn) {
      // Lateral correction: turn toward the centreline. The sign must be such that a negative
      // crossTrack (aircraft left of the extended centreline) produces a positive heading offset
      // (turn right). The old formula had the opposite sign, so an aircraft placed on a parallel
      // runway's centreline turned further away and its offset grew without bound.
      // Clamp to +/-30 degrees so the turn is never too aggressive at close range.
      // Negative crossTrack means the aircraft is to the left of the extended centreline;
      // turning right (increasing heading) closes the offset. The negation converts the
      // lateral error into the correct turn direction.
      // Gain tuned so that at typical intercept distances (5-20 km offset) the correction is
      // 10-25 degrees. The denominator floor of 2000 m prevents extreme corrections at very
      // close range where |alongAxis| is small but crossTrack is still significant.
      const lateralCorrectionDeg = Math.max(
        -30,
        Math.min(30, (-crossTrack / Math.max(2000, Math.abs(alongAxis))) * (180 / Math.PI)),
      );
      state = { ...state, targetHeading: normalizeHeading(finalTrack + lateralCorrectionDeg) };
    } else if (state.targetHeading !== null && !shouldTurn) {
      state = { ...state, targetHeading: null };
    }

    // Slow to approach speed as the aircraft closes on the field. A 3 degree glide path at 280 kt
    // needs about 1,500 fpm of descent, which is beyond what these profiles allow on approach; at
    // 140 kt the same path needs roughly 750 fpm, which every profile can hold. Slowing is also
    // what a pilot actually does, so this is both correct and realistic.
    const approachSpeed = knots(APPROACH_SPEED_KT);

    // Slow to approach speed whenever the aircraft is in an approach phase. The old condition
    // also required alongAxis < 0, which meant an aircraft that entered APPROACH past the
    // threshold (e.g. on a parallel runway's centreline) never decelerated and flew away at
    // cruise speed forever.
    if (state.speed > approachSpeed) {
      state = { ...state, targetSpeed: approachSpeed };
    }

    // Glide path altitude at the current distance from the threshold.
    const distanceToThreshold = Math.max(0, -alongAxis);
    // The glide path is referenced to the threshold elevation, which for a runway at field level
    // is the airport elevation expressed as an MSL altitude.
    const thresholdElevation = aglToMsl(altitudeAGL(0), this.airport.elevationFT);

    const glideAltitude = glidePathAltitude(
      distanceToThreshold,
      thresholdElevation,
      runway.glidePathAngle,
    );

    // Aligned and within a few hundred feet of the glide path counts as stabilised. That is what
    // lets the transition table move the aircraft to FINAL_APPROACH. The distance gate prevents
    // a premature transition: an aircraft 50 km out that happens to be aligned and level would
    // otherwise enter FINAL_APPROACH immediately and never reach the runway because touchdown
    // detection requires being over the paved surface.
    const headingAligned = Math.abs(shortestDiff(state.heading, finalTrack)) < 10;
    const onGlidePath = Math.abs(state.altitude - glideAltitude) < STABILISED_ALTITUDE_TOLERANCE_FT;
    // Require both proximity and lateral alignment. An aircraft on a parallel runway's
    // centreline can be within 5 km of this runway's threshold yet still 2 km off to the side;
    // the old distance-only gate let it trigger FINAL_APPROACH immediately. Requiring the
    // cross-track error to be small ensures the aircraft is actually established on final.
    const euclideanDistToThreshold = Math.sqrt(
      (state.position.x - threshold.x) ** 2 + (state.position.y - threshold.y) ** 2,
    );
    const closeEnough =
      euclideanDistToThreshold < STABILISED_ON_FINAL_MAX_DISTANCE_M &&
      Math.abs(crossTrack) < STABILISED_ON_FINAL_MAX_CROSS_TRACK_M;

    return {
      ...state,
      targetAltitude: glideAltitude,
      ...(headingAligned && onGlidePath && closeEnough ? { stabilisedOnFinal: true } : {}),
    };
  }

  private detectTouchdown(state: AircraftState): AircraftState {
    // Only approaches can land. Checking the phase first keeps this cheap on every tick.
    if (state.phase !== 'FINAL_APPROACH' && state.phase !== 'APPROACH') return state;

    // Already detected: nothing to do, and re-detecting would fight the transition.
    if (state.touchdownDetected === true) return state;

    const runwayId = state.assignedRunway;
    if (!runwayId || !this.isOverRunwaySurface(state)) return state;

    // Reject a meaningful climb rate: an aircraft bouncing back off the surface has not landed.
    if (state.verticalSpeed > verticalSpeedFPM(100)) return state;

    // Below the threshold altitude over the runway surface counts as touchdown. The 50 ft figure
    // matches checkTouchdown's default so both paths agree on what landing means.
    const agl = mslToAgl(state.altitude, this.airport.elevationFT);

    if (agl > TOUCHDOWN_THRESHOLD_AGL_FT) return state;

    return { ...state, touchdownDetected: true };
  }

  /**
   * Move an aircraft from TOUCHDOWN into LANDING_ROLL.
   *
   * The phase exists to mark the instant of contact, so it does not wait for a condition. Speed
   * and altitude are levelled here: on the ground the vertical rate must read zero, or the
   * display would show an aircraft still descending while rolling out.
   */
  private beginLandingRoll(state: AircraftState): AircraftState {
    return {
      ...state,
      phase: 'LANDING_ROLL',
      verticalSpeed: verticalSpeedFPM(0),
      // Rollout is decelerated by the LANDING_ROLL physics toward a zero target.
      targetAltitude: null,
    };
  }

  /** True when an aircraft is over the runway surface (with landing tolerance). */
  private isOverRunwaySurface(state: AircraftState): boolean {
    const runway = this.runwayFor(state.assignedRunway);
    if (!runway) return false;

    if (isPositionOverRunway(state.position, runway)) return true;

    // Allow a small lateral tolerance beyond the paved surface width. Real landing gear has
    // spread and the simulation's position update can accumulate a few metres of cross-track
    // error during the final flare. Without this, an aircraft that is visually on short final
    // but slightly off centreline never triggers touchdown even though it would in reality.
    const { alongRunway, crossTrack } = toRunwayCoordinates(state.position, runway);
    const landingToleranceM = 15;
    return (
      alongRunway >= 0 &&
      alongRunway <= runway.lengthMeters &&
      Math.abs(crossTrack) <= runway.widthMeters / 2 + landingToleranceM
    );
  }

  /** Look up a runway by id from the injected airport. */
  private runwayFor(runwayId: RunwayId | null): RunwayData | null {
    if (!runwayId) return null;
    return this.airport.runways.find((candidate: RunwayData) => candidate.id === runwayId) ?? null;
  }

  /** Build the context guards receive, reflecting current runway occupancy. */
  private buildContext(): TransitionContext {
    return {
      now: this.currentTime,
      runwayVacated: new Map(),
      runwayClear: (runway) => this.isRunwayClear(runway),
    };
  }

  /**
   * Advance every aircraft by one tick.
   *
   * Order within the tick is fixed: physics first, then transitions. Doing it in
   * that order means a transition sees the position and speed the aircraft
   * actually reached this tick rather than a stale value.
   */
  step(): void {
    const dt = FIXED_DT;
    const context = this.buildContext();

    for (const id of [...this.order]) {
      const state = this.aircraft.get(id);
      if (!state) continue;

      // Terminal aircraft are frozen: they have left the scenario or crashed.
      if (isTerminalPhase(state.phase)) continue;

      const profile = getPerformanceProfile(state.type);

      // Physics first, then route following. Order matters: physics sets the speed the
      // executor should use for this tick, and the executor decides where that speed takes
      // the aircraft. Reversing them would move the aircraft using last tick's speed.
      const moved = applyPhysics(state, profile, dt);
      const steered = this.steerIfTaxiing(moved, dt);

      // An aircraft on an approach flies its own glide path and turns onto final. This is the
      // autonomy layer doing what a pilot would: the controller clears the approach, the aircraft
      // flies it. Without this an arrival descends to the field elevation and flies straight over.
      const approached = this.flyApproach(steered);

      // Touchdown detection sits between physics and transitions so the guard sees a position
      // the aircraft actually reached this tick. Nothing else sets touchdownDetected, which is
      // why landings could never complete before this.
      const landed = this.detectTouchdown(approached);

      // TOUCHDOWN is an instantaneous event, not a phase to sit in: the transition table declares
      // its guard as `() => false` because reverse thrust and rollout are engine concerns rather
      // than a condition that becomes true over time. Advancing it here keeps the aircraft from
      // parking at 130 kt on the centreline.
      // The approach logic sets a target speed of 140 kt to keep the aircraft on the glide path.
      // That must not survive into the rollout, or the aircraft would hold approach speed down the
      // runway instead of decelerating to a stop.
      const rolled =
        landed.phase === 'TOUCHDOWN' ? this.beginLandingRoll(landed) : clearApproachSpeed(landed);

      // A departing aircraft that has climbed through the transition altitude leaves controlled
      // airspace and is no longer this controller's problem. Nothing advanced it past INITIAL_CLIMB,
      // so departures accumulated there forever and never counted as completed.
      const departed = this.advanceClimbOut(rolled);

      const transitioned = evaluateTransition(departed, context, this.tickCount, this.currentTime);

      this.aircraft.set(id, transitioned.state);

      if (transitioned.record) {
        this.onPhaseChange?.(transitioned.record);
      }
    }

    this.tickCount += 1;
  }

  /** Reset tick accounting without touching aircraft state. */
  resetClock(): void {
    this.tickCount = 0;
  }
}

/** Result of evaluating one aircraft for the tick. */
interface StepResult {
  readonly state: AircraftState;
  readonly record: PhaseChangeRecord | null;
}

/**
 * Apply one tick of physics to an aircraft.
 *
 * Which subsystems run depends on the phase, because a parked aircraft has no
 * business integrating climb rate. Ground phases move along the surface; airborne
 * phases integrate position, altitude and heading independently.
 */
export function applyPhysics(
  state: AircraftState,
  profile: AircraftPerformanceProfile,
  dt: number,
): AircraftState {
  switch (state.phase) {
    case 'PUSHBACK': {
      // The tug moves the aircraft backwards along its heading at crawl speed. Moving it is
      // what makes the following taxi clearance start from where the aircraft actually is:
      // leaving position untouched would begin the route from the gate even though the
      // aircraft has been pushed clear of the stand.
      const pushbackSpeed = profile.ground.pushbackSpeed;

      // Backwards means the reciprocal heading.
      const backwards = normalizeHeading(((state.heading as number) + 180) % 360);
      const position = updateHorizontalPosition(state.position, pushbackSpeed, backwards, dt);

      return {
        ...state,
        speed: pushbackSpeed,
        verticalSpeed: verticalSpeedFPM(0),
        position,
        pushbackElapsedSeconds: state.pushbackElapsedSeconds + dt,
      };
    }

    case 'AT_GATE':
    case 'WAITING_BEFORE_RUNWAY':
    case 'AT_GATE_COMPLETED': {
      // Stationary. Speed decays to zero so a following aircraft sees it stopped.
      return { ...state, speed: knots(0), verticalSpeed: verticalSpeedFPM(0) };
    }

    case 'TAKEOFF_ROLL': {
      const target = state.targetSpeed ?? knots(profile.takeoff.v2Speed + 15);
      const newSpeed = updateSpeed(state.speed, target, state.phase, profile, dt);
      const position = updateHorizontalPosition(state.position, newSpeed, state.heading, dt);

      // Track distance along the runway so guards can reason about remaining length.
      const stepDistance = Math.hypot(position.x - state.position.x, position.y - state.position.y);

      const rotated = state.hasRotated || newSpeed >= profile.takeoff.vrSpeed;

      return {
        ...state,
        speed: newSpeed,
        position,
        verticalSpeed: verticalSpeedFPM(0),
        distanceTravelledOnRunway: state.distanceTravelledOnRunway + stepDistance,
        // Rotation happens the instant Vr is reached. Recording it here rather
        // than in a separate pass keeps the flag and the speed consistent within
        // the same tick.
        hasRotated: rotated,
        // Once rotating, the aircraft needs somewhere to climb to. Nothing set a target before, so a
        // departure that reached INITIAL_CLIMB had no altitude to pursue and levelled off just above
        // the runway — which is why departures never completed their climb-out.
        targetAltitude:
          rotated && state.targetAltitude === null
            ? altitudeMSL(CLIMB_OUT_ALTITUDE_FT)
            : state.targetAltitude,
      };
    }

    case 'LANDING_ROLL': {
      // Once the aircraft has stopped it must stay stopped. Without this, the
      // speed target of 0 kt combined with the in-flight acceleration limit lets
      // the value creep back up on the tick after it crosses the stop threshold,
      // which reads as the aircraft accelerating while parked on the runway.
      if (state.stoppedOnRunway) {
        return { ...state, speed: knots(0), verticalSpeed: verticalSpeedFPM(0) };
      }

      const target = state.targetSpeed ?? knots(0);
      const newSpeed = updateSpeed(state.speed, target, state.phase, profile, dt);
      const position = updateHorizontalPosition(state.position, newSpeed, state.heading, dt);

      // Once the speed falls to the stop threshold the aircraft is considered stopped
      // and its speed is pinned to zero on that same tick. Reporting a residual 4.9 kt
      // would read as the aircraft still rolling on the runway display.
      const nowStopped = state.stoppedOnRunway || isStopped(newSpeed);

      return {
        ...state,
        speed: nowStopped ? knots(0) : newSpeed,
        position,
        stoppedOnRunway: nowStopped,
      };
    }

    case 'TAXI_OUT': {
      // Speed only. Position is owned by the taxi executor, which steers along the assigned
      // route; integrating it here as well would move the aircraft twice per tick and send it
      // drifting off the centerline. With no route installed the executor leaves position
      // alone, so a taxiing aircraft with no clearance simply holds still rather than sliding
      // down its current heading — which is the safer failure.
      const target = state.targetSpeed ?? knots(profile.ground.maxTaxiSpeed);
      const newSpeed = updateSpeed(state.speed, target, state.phase, profile, dt);

      return { ...state, speed: newSpeed };
    }

    case 'TAXI_IN': {
      // An aircraft that arrived in TAXI_IN by coming to a stop is still sitting on
      // the runway. It must not start taxiing toward the gate speed until the runway
      // controller has it vacated via an exit taxiway; otherwise it accelerates down
      // the centreline as though it had cleared the runway.
      const stoppedOnRunway = state.stoppedOnRunway && !state.vacatedRunway;
      if (stoppedOnRunway) {
        return { ...state, speed: knots(0), verticalSpeed: verticalSpeedFPM(0) };
      }

      // Speed only, for the same reason as TAXI_OUT: the taxi executor owns position.
      const target = state.targetSpeed ?? knots(profile.ground.maxTaxiSpeed);
      const newSpeed = updateSpeed(state.speed, target, state.phase, profile, dt);

      return { ...state, speed: newSpeed };
    }

    default: {
      // Airborne phases: turn toward the commanded heading, then integrate.
      const heading = updateHeadingDuringTurn(
        state.heading,
        state.targetHeading,
        state.speed,
        profile,
        dt,
      );

      const speedTarget = state.targetSpeed;
      const newSpeed =
        speedTarget === null
          ? state.speed
          : updateSpeed(state.speed, speedTarget, state.phase, profile, dt);

      // Altitude is only integrated when a target has been assigned.
      const { newAltitude, verticalSpeed } = updateVerticalSpeed(
        state.altitude,
        state.targetAltitude,
        state.phase,
        profile,
        dt,
      );

      const position = updateHorizontalPosition(state.position, newSpeed, heading, dt);

      return {
        ...state,
        position,
        speed: newSpeed,
        heading,
        altitude: clampAltitude(newAltitude, state.phase),
        verticalSpeed,
      };
    }
  }
}

/** Evaluate the transition table for one aircraft after physics. */
/**
 * Drop the approach speed target once an aircraft is no longer flying an approach.
 *
 * flyApproach sets a target of 140 kt to hold the glide path. Left in place it would carry into
 * the landing roll, where LANDING_ROLL reads targetSpeed and would hold that speed instead of
 * decelerating — the aircraft would roll off the far end of the runway.
 */
function clearApproachSpeed(state: AircraftState): AircraftState {
  if (state.phase !== 'LANDING_ROLL' && state.phase !== 'TAXI_IN') return state;
  if (state.targetSpeed === null) return state;

  return { ...state, targetSpeed: null };
}

function evaluateTransition(
  state: AircraftState,
  context: TransitionContext,
  tick: number,
  atSeconds: Seconds,
): StepResult {
  const asLike: AircraftLike = state;
  const transition = findNextTransition(asLike, context);

  if (!transition) return { state, record: null };

  const next: AircraftState = { ...state, phase: transition.to };

  const record: PhaseChangeRecord = {
    aircraftId: state.id,
    callsign: state.callsign,
    from: state.phase,
    to: transition.to,
    reason: transition.reason,
    atTick: tick,
    atSeconds,
  };

  return { state: next, record };
}

/** True when the aircraft is on the ground and therefore not a separation risk. */
export function isOnGround(state: AircraftState): boolean {
  return isGroundPhase(state.phase);
}
