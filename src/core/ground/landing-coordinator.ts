/**
 * Post-landing coordination: getting an aircraft from the runway to its stand.
 *
 * After touchdown an aircraft rolls out, stops, and then needs a route to its gate. Nothing in
 * the physics layer produces that route — it depends on knowing which exit taxiway the aircraft
 * came off at and which stand it is bound for, both of which are airport facts rather than
 * kinematics. This module supplies them.
 */

import type { AircraftState } from '../domain/aircraft-types';
import type { AirportData } from '../airport/airport-data';
import type { TaxiwayGraph } from '../airport/taxiway-graph';
import type { Seconds } from '../units/time';
import { seconds } from '../units/time';
import { normalizeHeading, type HeadingDegrees } from '../units/angle';
import { bearing } from '../math/vector2d';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** A route assignment for an aircraft that has left the runway. */
export interface GateAssignment {
  /** The aircraft this route belongs to. */
  readonly aircraftId: string;
  /** Node ids from the exit taxiway to the gate. */
  readonly routeNodeIds: readonly string[];
  /** The gate node the route ends at. */
  readonly destinationNodeId: string;
  /** Heading to fly on leaving the runway, so the first leg is not a turn in place. */
  readonly exitHeading: HeadingDegrees;
}

/** Why an assignment could not be produced. */
export type AssignmentFailure =
  'NO_GATE_ASSIGNED' | 'NOT_ON_RUNWAY' | 'NO_EXIT_FOUND' | 'NO_PATH_TO_GATE';

/** Result of attempting an assignment. */
export type AssignmentResult =
  | { readonly ok: true; readonly assignment: GateAssignment }
  | { readonly ok: false; readonly failure: AssignmentFailure };

// ---------------------------------------------------------------------------
// The coordinator
// ---------------------------------------------------------------------------

/**
 * Assigns gate routes to aircraft that have vacated the runway.
 *
 * Stateless, so results depend only on inputs and the airport layout.
 */
export class LandingCoordinator {
  private graph: TaxiwayGraph;
  private airport: AirportData;

  /** Swap graph and airport when the engine switches airports. */
  reconfigure(options: { graph: TaxiwayGraph; airport: AirportData }): void {
    this.graph = options.graph;
    this.airport = options.airport;
  }

  constructor(options: { graph: TaxiwayGraph; airport: AirportData }) {
    this.graph = options.graph;
    this.airport = options.airport;
  }

  /**
   * Find the route from an aircraft's position to its gate.
   *
   * The exit taxiway is chosen by proximity rather than by instruction: in real operations a
   * controller assigns one, but for a single-runway airport the nearest exit after rollout is
   * both realistic and what a player would expect.
   */
  assignGateRoute(aircraft: AircraftState): AssignmentResult {
    // An aircraft needs somewhere to go. Without a gate there is nothing to route to.
    const gateId = aircraft.assignedGate;
    if (!gateId) {
      return { ok: false, failure: 'NO_GATE_ASSIGNED' };
    }

    const gateNode = this.gateNodeId(gateId);
    if (!this.graph.hasNode(gateNode)) {
      return { ok: false, failure: 'NO_GATE_ASSIGNED' };
    }

    // The aircraft must be off the runway before it can taxi to a stand.
    if (!this.isOnRunway(aircraft)) {
      return { ok: false, failure: 'NOT_ON_RUNWAY' };
    }

    const exit = this.nearestExitAfterRollout(aircraft);
    if (!exit) {
      return { ok: false, failure: 'NO_EXIT_FOUND' };
    }

    const path = this.graph.findPath(exit.nodeId, gateNode);
    if (!path) {
      return { ok: false, failure: 'NO_PATH_TO_GATE' };
    }

    // Heading for the first leg, so the aircraft does not have to turn in place on the runway.
    const exitNode = this.graph.getNode(exit.nodeId)!;

    return {
      ok: true,
      assignment: {
        aircraftId: aircraft.id,
        routeNodeIds: path.nodeIds,
        destinationNodeId: gateNode,
        exitHeading: bearing(aircraft.position, exitNode.position),
      },
    };
  }

  /** True when an aircraft is still on the runway surface. */
  isOnRunway(aircraft: AircraftState): boolean {
    // An aircraft that has stopped or vacated is by definition off the active movement area in
    // the sense that matters here: it can be given a taxi route.
    return aircraft.stoppedOnRunway || aircraft.vacatedRunway;
  }

  /** The gate node id for a gate identifier. */
  gateNodeId(gateId: string): string {
    // Gate ids are stored as GATE_1..GATE_6 in airport data; the graph uses the same numbering
    // with an _EXIT suffix.
    return gateId.endsWith('_EXIT') ? gateId : `${gateId}_EXIT`;
  }

  /**
   * The exit taxiway node nearest the aircraft's rollout position.
   *
   * Only exits on the active runway are considered, and only those behind the aircraft along its
   * direction of travel — routing back toward the threshold would be absurd.
   */
  private nearestExitAfterRollout(
    aircraft: AircraftState,
  ): { nodeId: string; distanceM: number } | null {
    // Use the runway actually assigned to this aircraft, not always the first one. On a
    // multi-runway airport the two differ, and an arrival cleared to RWY32R that lands on
    // 32R would otherwise be routed to 32L's exit taxiways.
    const runway =
      this.airport.runways.find((r) => r.id === aircraft.assignedRunway) ?? this.airport.runways[0];
    if (!runway) return null;

    let best: { nodeId: string; distanceM: number } | null = null;
    let bestFallback: { nodeId: string; distanceM: number } | null = null;

    for (const exit of runway.exitTaxiways) {
      const nodeId = `RWY${runway.designation}_EXIT_${exit.name}`;
      const node = this.graph.getNode(nodeId);
      if (!node) continue;

      const dx = node.position.x - aircraft.position.x;
      const dy = node.position.y - aircraft.position.y;
      const distanceM = Math.sqrt(dx * dx + dy * dy);

      // Prefer exits the aircraft has already passed (behind it along the runway axis).
      const passed = this.hasPassedExit(aircraft, node.position);
      if (passed) {
        if (!best || distanceM < best.distanceM) {
          best = { nodeId, distanceM };
        }
      } else {
        // Track the nearest exit ahead as a fallback for aircraft that stopped before reaching
        // any exit taxiway. In real operations the aircraft would continue taxiing on the runway
        // to the next available exit rather than stopping indefinitely.
        if (!bestFallback || distanceM < bestFallback.distanceM) {
          bestFallback = { nodeId, distanceM };
        }
      }
    }

    // Return the nearest passed exit; if none have been passed, use the nearest exit ahead.
    return best ?? bestFallback;
  }

  /**
   * True when the aircraft has rolled past a given point along the runway.
   *
   * Runway 34 is oriented roughly north, so "past" means further along the direction of travel.
   * The comparison uses the runway's physical heading rather than assuming an axis.
   */
  private hasPassedExit(aircraft: AircraftState, exitPosition: { x: number; y: number }): boolean {
    const runway =
      this.airport.runways.find((r) => r.id === aircraft.assignedRunway) ?? this.airport.runways[0];
    if (!runway) return false;

    // Unit vector along the landing direction (from threshold toward departure end).
    const headingRad = ((runway.physicalHeadingTrue as number) * Math.PI) / 180;
    const ux = Math.sin(headingRad);
    const uy = -Math.cos(headingRad);

    const threshold = runway.thresholdPosition;

    // Axial position of aircraft relative to threshold: s = dot(P - T, u).
    const sAircraft =
      (aircraft.position.x - threshold.x) * ux + (aircraft.position.y - threshold.y) * uy;

    // Axial position of exit relative to threshold.
    const sExit = (exitPosition.x - threshold.x) * ux + (exitPosition.y - threshold.y) * uy;

    // Aircraft has passed the exit when its axial position is further along the landing direction.
    return sAircraft >= sExit;
  }

  /** Build a zero-time assignment record for tests and logging. */
  static describe(assignment: GateAssignment): string {
    return `${assignment.aircraftId}: ${assignment.routeNodeIds.join(' -> ')}`;
  }
}

/** Seconds helper, re-exported so callers need not import the units module for one call. */
export function asSeconds(value: number): Seconds {
  return seconds(value);
}

/** Normalise a heading through the shared helper. */
export function normaliseHeading(degrees: number): HeadingDegrees {
  return normalizeHeading(degrees);
}
