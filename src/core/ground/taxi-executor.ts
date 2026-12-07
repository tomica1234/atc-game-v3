/**
 * Taxi execution: moving aircraft along their assigned route.
 *
 * The taxi graph knows how to find a path; this module makes an aircraft actually follow it.
 * The two are separate because pathfinding is a graph problem while following is a kinematics
 * problem, and conflating them would make either harder to test.
 *
 * Two departures from docs/GROUND_MOVEMENT_SPEC.md §4.1:
 *
 * 1. Waypoint arrival uses a capture radius rather than the spec's "within 15 m of the
 *    current node". The spec tests distance to the node the aircraft has already passed, which
 *    means an aircraft that overshoots never registers arrival and keeps circling it. Here the
 *    test is against the node being flown toward, with a radius that scales with speed so a
 *    fast taxi does not skip a waypoint between ticks.
 *
 * 2. Heading is limited by the turn rate but position integration still happens every tick.
 *    The spec's sketch turns and moves in one step; splitting them keeps the aircraft on the
 *    centerline instead of cutting corners at high speed.
 */

import type { AircraftState, FlightPhase } from '../domain/aircraft-types';
import type { TaxiwayGraph } from '../airport/taxiway-graph';
import type { AircraftPerformanceProfile } from '../domain/performance-profile';
import type { Seconds } from '../units/time';
import { seconds } from '../units/time';
import {
  knots,
  knotsToMPS,
  mpsToKnots,
  metersPerSecond,
  type SpeedKnots,
  type SpeedMPS,
} from '../units/speed';
import { meters, type DistanceMeters } from '../units/distance';
import { degrees, degreesToRadians, normalizeHeading, type HeadingDegrees } from '../units/angle';
import { bearing, distance, position, type WorldPosition } from '../math/vector2d';
import { shortestDiff, updateGroundTurn, updateHorizontalPosition } from '../physics/flight-model';

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

/** Base capture radius for a waypoint, metres. */
export const WAYPOINT_CAPTURE_RADIUS_M = 15;

/**
 * Capture radius as a multiple of the aircraft's ground turn radius.
 *
 * This is the term that matters. A taxiing aircraft cannot stop and pivot: at 25 kt with a
 * 15 deg/s nosewheel limit its turn radius is about 49 m, so a fixed 21 m capture target is
 * geometrically unreachable and the aircraft orbits the waypoint forever. Sizing the target to
 * the turn radius makes arrival possible at any speed.
 *
 * The multiplier is modest on purpose. Anything much larger than 1 swallows the approach to a
 * close-in waypoint: an aircraft 60 m from a holding point would register as already arrived and
 * never apply the reduced approach speed, which is exactly when that limit matters most.
 */
export const CAPTURE_RADIUS_TURN_MULTIPLIER = 1.1;

/** Speed limit near a runway holding point, knots. */
export const HOLDING_POINT_APPROACH_SPEED_KT = 10;

/** Distance at which the holding-point speed limit applies, metres. */
export const HOLDING_POINT_LOOKAHEAD_M = 100;

/** Speed limit near a gate, knots. */
export const GATE_APPROACH_SPEED_KT = 8;

/** Distance at which the gate speed limit applies, metres. */
export const GATE_LOOKAHEAD_M = 50;

/**
 * A.4: Radius for final destination detection, metres.
 *
 * Separate from WAYPOINT_CAPTURE_RADIUS_M because control-critical points (gates,
 * holding points, runway crossings) must not be declared "reached" while the aircraft
 * is still tens of metres away. The general capture radius scales with turn radius to
 * allow fast taxis to advance routes without orbiting; this tighter threshold ensures
 * actual proximity before phase transitions fire.
 */
export const FINAL_DESTINATION_RADIUS_M = 15;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** An aircraft's progress along its assigned route. */
export interface TaxiProgress {
  /** Index into the route of the node being flown toward. */
  readonly targetIndex: number;
  /** Distance remaining to that node, metres. */
  readonly distanceToTargetM: number;
  /** Total nodes in the original route. */
  readonly totalNodes: number;
}

/** What the executor did during one update. */
export interface TaxiUpdateResult {
  /** The updated aircraft state. */
  readonly aircraft: AircraftState;
  /** True when the aircraft reached its destination this tick. */
  readonly arrived: boolean;
  /** True when the aircraft reached an intermediate waypoint this tick. */
  readonly waypointReached: boolean;
}

/** Options for the executor. */
export interface TaxiExecutorOptions {
  readonly graph: TaxiwayGraph;
  /** Profile lookup, so each type taxis at its own limits. */
  readonly profileFor: (type: AircraftState['type']) => AircraftPerformanceProfile;
}

// ---------------------------------------------------------------------------
// The executor
// ---------------------------------------------------------------------------

/**
 * Moves aircraft along taxi routes.
 *
 * Stateless apart from its injected graph and airport, so the same instance can drive every
 * aircraft and results depend only on inputs.
 */
export class TaxiExecutor {
  private graph: TaxiwayGraph;
  private readonly profileFor: (type: AircraftState['type']) => AircraftPerformanceProfile;

  /** Swap the taxiway graph when the engine switches airports. */
  reconfigureGraph(graph: TaxiwayGraph): void {
    this.graph = graph;
  }

  constructor(options: TaxiExecutorOptions) {
    this.graph = options.graph;
    this.profileFor = options.profileFor;
  }

  /**
   * Advance one aircraft along its route by `dt` seconds.
   *
   * Returns the updated state plus whether anything significant happened, so the caller can
   * emit events without re-deriving progress from the state diff.
   */
  update(aircraft: AircraftState, dt: number): TaxiUpdateResult {
    // A.2: STOP_TAXI triggers continuous deceleration, not an instant freeze.
    // The aircraft coasts to a stop using the ground braking rate while keeping
    // its route intact. Once stopped (speed ≈ 0), it holds position until RESUME_TAXI.
    if (aircraft.taxiStopped) {
      const profile = this.profileFor(aircraft.type);
      const currentMPS = knotsToMPS(aircraft.speed);

      // Already stopped: hold position and accumulate hold time.
      if (currentMPS <= 0) {
        const stoppedSeconds = (aircraft.taxiStoppedSeconds ?? 0) + dt;
        return {
          aircraft: {
            ...aircraft,
            speed: knots(0),
            taxiStoppedSeconds: stoppedSeconds,
          },
          arrived: false,
          waypointReached: false,
        };
      }

      // Decelerating: apply braking rate and integrate position.
      const brakingRate = profile.ground.groundAccelerationRate * 2.5;
      const maxChange = metersPerSecond(brakingRate * dt);
      const newMPS = Math.abs(currentMPS) <= maxChange ? 0 : currentMPS - maxChange;
      const newSpeed = mpsToKnots(newMPS as SpeedMPS);

      // Integrate position along current heading while decelerating.
      const nextPosition = updateHorizontalPosition(
        aircraft.position,
        newSpeed,
        aircraft.heading,
        dt,
      );

      const stoppedSeconds = (aircraft.taxiStoppedSeconds ?? 0) + dt;

      return {
        aircraft: {
          ...aircraft,
          position: nextPosition,
          speed: newSpeed,
          taxiStoppedSeconds: stoppedSeconds,
        },
        arrived: false,
        waypointReached: false,
      };
    }

    // Moving: clear any accumulated hold time so a later stop starts from zero.
    if ((aircraft.taxiStoppedSeconds ?? 0) > 0) {
      aircraft = { ...aircraft, taxiStoppedSeconds: 0 };
    }

    let route = aircraft.taxiRouteNodeIds;

    // Nothing assigned: the aircraft holds position.
    if (!route || route.length === 0) {
      return { aircraft, arrived: false, waypointReached: false };
    }

    const profile = this.profileFor(aircraft.type);

    // Drop leading nodes the aircraft is already standing on. An aircraft placed at its first
    // node would otherwise target that same node, get an unstable bearing from a zero-length
    // vector, and spiral around it instead of leaving. This is what makes "start on the route"
    // behave the same as "arrive at the first node".
    //
    // A.4: Control-critical nodes (holding points, gates) are NOT skipped by this logic.
    // They must be approached and captured through normal proximity detection to ensure
    // the aircraft actually reaches them before phase transitions fire.
    const skipRadius = this.captureRadiusFor(aircraft.speed, profile);
    let cursor = 0;

    while (cursor < route.length) {
      const nodeId = route[cursor]!;
      const leadingNode = this.graph.getNode(nodeId);
      if (!leadingNode) break;

      // A.4: Never skip control-critical nodes via the leading-node logic.
      const isCritical = this.isHoldingPoint(nodeId) || this.isGate(nodeId);
      if (isCritical) break;

      if (distance(aircraft.position, leadingNode.position) > skipRadius) break;

      cursor += 1;
    }

    if (cursor > 0) {
      // Rewriting the route is a state change, so it happens before any movement is computed.
      aircraft = { ...aircraft, taxiRouteNodeIds: route.slice(cursor) };
      route = aircraft.taxiRouteNodeIds!;

      if (route.length === 0) {
        // Every node is behind the aircraft. Clear the route to null rather than leaving an
        // empty array, so callers can test `=== null` for "no route" without also checking
        // length. This matches the arrival path below.
        return {
          aircraft: { ...aircraft, taxiRouteNodeIds: null },
          arrived: true,
          waypointReached: false,
        };
      }
    }

    // The first node is now the target by construction.
    const targetNode = this.graph.getNode(route[0]!);

    if (!targetNode) {
      return {
        aircraft: { ...aircraft, taxiRouteNodeIds: null },
        arrived: true,
        waypointReached: false,
      };
    }

    const progress: TaxiProgress = {
      targetIndex: 0,
      distanceToTargetM: distance(aircraft.position, targetNode.position),
      totalNodes: route.length,
    };

    // Steer toward the target, respecting the ground turn rate.
    const targetBearing = bearing(aircraft.position, targetNode.position);
    const heading = updateGroundTurn(aircraft.heading, targetBearing, profile, dt);

    // Move at the speed appropriate for this stretch of taxiway, ramped gradually
    // using ground acceleration limit rather than set directly.
    const targetSpeed = this.targetSpeedFor(aircraft, progress, profile);
    const accelRate = profile.ground.groundAccelerationRate;

    // Ramp current speed toward target using acceleration/deceleration limits.
    // Braking deceleration is higher than acceleration (realistic: stronger brakes).
    const currentMPS = knotsToMPS(aircraft.speed);
    const targetMPS = knotsToMPS(targetSpeed);
    const diff = targetMPS - currentMPS;
    const rate = diff < 0 ? accelRate * 2.5 : accelRate; // Braking is ~2.5x stronger
    const maxChange = metersPerSecond(rate * dt);
    const newMPS =
      Math.abs(diff) <= maxChange ? targetMPS : currentMPS + Math.sign(diff) * maxChange;
    const speed = mpsToKnots(newMPS as SpeedMPS);

    const nextPosition = updateHorizontalPosition(aircraft.position, speed, heading, dt);

    // Did we reach the target?
    const captureRadius = this.captureRadiusFor(speed, profile);
    const distanceToTarget = distance(nextPosition, targetNode.position);
    const reached = distanceToTarget <= captureRadius;

    if (!reached) {
      return {
        aircraft: {
          ...aircraft,
          position: nextPosition,
          heading,
          speed,
        },
        arrived: false,
        waypointReached: false,
      };
    }

    // Waypoint reached: advance route progress WITHOUT snapping position.
    // The aircraft stays at its integrated nextPosition and will naturally steer
    // toward the next waypoint on subsequent ticks. This eliminates the ~54m teleportation
    // that occurred when captureRadius was large (e.g., 54m at 25kt for A320).
    const advanced: AircraftState = {
      ...aircraft,
      position: nextPosition,
      heading,
      speed,
    };

    const remaining = route.slice(progress.targetIndex + 1);

    if (remaining.length === 0) {
      // A.4: Final destination detection is separate from waypoint capture.
      // The general captureRadius (scaled by turn radius) allows fast taxis to advance
      // routes without orbiting, but for control-critical points (gates, holding points)
      // we require actual proximity before declaring arrival. This prevents an aircraft
      // 50m from a gate from being told "you've arrived" when it hasn't reached the stand.
      const lastNodeId = route[route.length - 1]!;
      const lastNode = this.graph.getNode(lastNodeId);
      const distToLast = lastNode ? distance(nextPosition, lastNode.position) : Infinity;

      if (distToLast > FINAL_DESTINATION_RADIUS_M) {
        // Not yet close enough for final arrival. Keep the last node as the sole
        // remaining route so the aircraft continues approaching on subsequent ticks.
        return {
          aircraft: { ...advanced, taxiRouteNodeIds: [lastNodeId] },
          arrived: false,
          waypointReached: false,
        };
      }

      // Destination reached at final proximity. Clear the route; caller decides phase change.
      //
      // Arriving at a gate also marks the aircraft as parked, which is what the transition table
      // waits for before moving it to AT_GATE_COMPLETED. Nothing else sets this flag, so without
      // it an arriving aircraft would sit on its stand forever with engines nominally running.
      const reachedGate = this.isGate(lastNodeId);

      return {
        aircraft: {
          ...advanced,
          taxiRouteNodeIds: null,
          ...(reachedGate ? { gateArrived: true } : {}),
        },
        arrived: true,
        waypointReached: false,
      };
    }

    return {
      aircraft: { ...advanced, taxiRouteNodeIds: remaining },
      arrived: false,
      waypointReached: true,
    };
  }

  /**
   * How far along the route an aircraft is.
   *
   * Returns null when the aircraft has no route or has passed its last node. The index is the
   * node being flown toward, not the one just left — that distinction is what the spec gets
   * wrong and what causes circling behaviour.
   */
  progressOf(aircraft: AircraftState): TaxiProgress | null {
    const route = aircraft.taxiRouteNodeIds;
    if (!route || route.length === 0) return null;

    // Find the first node still ahead of the aircraft. Nodes already passed are skipped, so an
    // aircraft sitting exactly on its first node targets the second one rather than steering
    // toward its own position and never moving.
    const radius = this.captureRadiusFor(aircraft.speed, this.profileFor(aircraft.type));

    for (let i = 0; i < route.length; i++) {
      const nodeId = route[i]!;
      const node = this.graph.getNode(nodeId);

      if (!node) continue;

      const distanceToNode = distance(aircraft.position, node.position);

      // Within capture radius means this node is behind us.
      if (distanceToNode > radius) {
        return {
          targetIndex: i,
          distanceToTargetM: distanceToNode,
          totalNodes: route.length,
        };
      }
    }

    // Every node is behind us: the route is complete.
    return null;
  }

  /** True when an aircraft has a route still to follow. */
  isTaxiing(aircraft: AircraftState): boolean {
    return this.progressOf(aircraft) !== null;
  }

  // -------------------------------------------------------------------------
  // Speed and capture radius
  // -------------------------------------------------------------------------

  /**
   * The speed appropriate for this moment of the taxi.
   *
   * Slower near a runway holding point, because crossing or entering one at taxi speed is how
   * runway incursions happen, and slower near a gate, because parking stands are tight.
   */
  targetSpeedFor(
    aircraft: AircraftState,
    progress: TaxiProgress,
    profile: AircraftPerformanceProfile,
  ): SpeedKnots {
    // Pushback is done by the tug, not by taxiing.
    if (aircraft.phase === 'PUSHBACK') {
      return profile.ground.pushbackSpeed;
    }

    const route = aircraft.taxiRouteNodeIds;
    const targetNodeId = route?.[progress.targetIndex];

    // Slowing for a holding point is only meaningful when that is where we are going.
    if (targetNodeId && targetNodeId.includes('HOLDING')) {
      if (progress.distanceToTargetM <= HOLDING_POINT_LOOKAHEAD_M) {
        return knots(Math.min(HOLDING_POINT_APPROACH_SPEED_KT, profile.ground.maxTaxiSpeed));
      }
    }

    // Slowing for a gate.
    if (targetNodeId && targetNodeId.startsWith('GATE_')) {
      if (progress.distanceToTargetM <= GATE_LOOKAHEAD_M) {
        return knots(Math.min(GATE_APPROACH_SPEED_KT, profile.ground.maxTaxiSpeed));
      }
    }

    return profile.ground.maxTaxiSpeed;
  }

  /**
   * Capture radius for a waypoint at a given speed.
   *
   * Scales with speed so an aircraft cannot skip a node between ticks: at 25 kt and 60 Hz an
   * aircraft moves about 0.8 m per tick, so the base radius is already generous, but a faster
   * taxi or a lower tick rate would need more.
   */
  captureRadiusFor(speed: SpeedKnots, profile?: AircraftPerformanceProfile): DistanceMeters {
    // Without a profile there is no turn rate to reason about, so fall back to the base radius.
    if (!profile) return meters(WAYPOINT_CAPTURE_RADIUS_M);

    const turnRadius = this.groundTurnRadius(speed, profile);

    // The larger of the two: the base radius covers slow taxis, the turn-radius term covers
    // fast ones that cannot physically reach a tight target.
    return meters(Math.max(WAYPOINT_CAPTURE_RADIUS_M, turnRadius * CAPTURE_RADIUS_TURN_MULTIPLIER));
  }

  /**
   * Ground turn radius in metres: speed divided by the maximum nosewheel turn rate.
   *
   * Distinct from the airborne `turnRadius()` helper, which is bank-angle based. On the ground
   * the limit is the steering geometry, not load factor.
   */
  groundTurnRadius(speed: SpeedKnots, profile: AircraftPerformanceProfile): number {
    const ratePerSecond = profile.ground.maxTurnRateOnGround;

    // A zero turn rate means the aircraft cannot turn at all, so it can never reach a waypoint
    // off its current heading. Report infinity rather than dividing by zero.
    if (ratePerSecond <= 0) return Number.POSITIVE_INFINITY;

    return knotsToMPS(speed) / degreesToRadians(degrees(ratePerSecond));
  }

  // -------------------------------------------------------------------------
  // Route helpers
  // -------------------------------------------------------------------------

  /**
   * The position an aircraft should hold at for a destination node.
   *
   * Used when an aircraft has arrived: it stops exactly on the node rather than coasting past.
   */
  holdingPositionFor(nodeId: string): WorldPosition | null {
    const node = this.graph.getNode(nodeId);
    return node ? node.position : null;
  }

  /** True when a node is a runway holding point. */
  isHoldingPoint(nodeId: string): boolean {
    return nodeId.includes('HOLDING');
  }

  /** True when a node is a gate. */
  isGate(nodeId: string): boolean {
    return nodeId.startsWith('GATE_');
  }

  /** The runway id encoded in a holding-point node, or null. */
  runwayIdFromNode(nodeId: string): string | null {
    const match = /RWY([A-Z0-9]+)_HOLDING/.exec(nodeId);
    return match ? `RWY${match[1]}` : null;
  }

  /** Build a zero-length route at a single node, for an aircraft already in position. */
  static singleNodeRoute(nodeId: string): readonly string[] {
    return [nodeId];
  }

  /** Distance from an aircraft to its current target, in metres. */
  distanceToTarget(aircraft: AircraftState): number | null {
    const progress = this.progressOf(aircraft);
    return progress ? progress.distanceToTargetM : null;
  }
}

/**
 * Advance every taxiing aircraft by one tick.
 *
 * Returns the updated states plus which aircraft arrived, so the engine can emit events in a
 * stable order rather than diffing states afterwards.
 */
export function stepTaxiMovement(
  executor: TaxiExecutor,
  aircraftList: readonly AircraftState[],
  dt: number,
): {
  readonly updated: readonly AircraftState[];
  readonly arrivedIds: readonly string[];
} {
  const updated: AircraftState[] = [];
  const arrivedIds: string[] = [];

  for (const aircraft of aircraftList) {
    // Only ground phases taxi. An airborne aircraft with a stale route is left alone rather
    // than dragged back to the surface.
    if (!isGroundPhase(aircraft.phase)) {
      updated.push(aircraft);
      continue;
    }

    const result = executor.update(aircraft, dt);

    updated.push(result.aircraft);
    if (result.arrived) arrivedIds.push(aircraft.id);
  }

  return { updated, arrivedIds };
}

/** Phases in which an aircraft moves under its own power on the surface. */
const TAXIABLE_PHASES: readonly FlightPhase[] = ['PUSHBACK', 'TAXI_OUT', 'LANDING_ROLL', 'TAXI_IN'];

/** True when a phase permits taxi movement. */
export function isGroundPhase(phase: FlightPhase): boolean {
  return TAXIABLE_PHASES.includes(phase);
}

/** Seconds helper re-exported so callers do not need the units import for one call. */
export function asSeconds(value: number): Seconds {
  return seconds(value);
}

/** A position at the origin, for tests and placeholders. */
export function originPosition(): WorldPosition {
  return position(0, 0);
}

/** Normalise a heading through the shared helper, re-exported for convenience. */
export function normaliseHeading(degrees: number): HeadingDegrees {
  return normalizeHeading(degrees);
}

/** Shortest signed difference between two headings, re-exported. */
export function headingDifference(a: HeadingDegrees, b: HeadingDegrees): number {
  return shortestDiff(a, b);
}
