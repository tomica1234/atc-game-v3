/**
 * Taxiway network graph.
 *
 * The airport's surface movement network as a directed weighted graph, with A*
 * pathfinding over it. Built from airport data rather than authored separately, so
 * the graph cannot drift out of sync with the layout it describes.
 *
 * Nodes are named by role (docs/GROUND_MOVEMENT_SPEC.md §2.2): intersections, gate
 * exits, holding points and runway entry/exit points. Edges carry length and
 * optional restrictions.
 */

import type { WorldPosition } from '../math/vector2d';
import { distance } from '../math/vector2d';
import type { AirportData, RunwayData } from './airport-data';

/** What a node represents on the surface. */
export type TaxiwayNodeType =
  'INTERSECTION' | 'GATE_EXIT' | 'HOLDING_POINT' | 'RUNWAY_ENTRY' | 'RUNWAY_EXIT';

/** A node in the taxi network. */
export interface TaxiwayNode {
  readonly id: string;
  readonly position: WorldPosition;
  readonly type: TaxiwayNodeType;
  /** Taxiway this node belongs to, for display. */
  readonly taxiwayName: string;
}

/** Direction restriction on an edge. */
export type EdgeDirection = 'FORWARD' | 'BACKWARD';

/** An edge between two nodes. */
export interface TaxiwayEdge {
  readonly id: string;
  readonly fromNode: string;
  readonly toNode: string;
  readonly taxiwayName: string;
  readonly lengthMeters: number;
  /** Set when travel is permitted in only one direction. */
  readonly oneWayDirection?: EdgeDirection;
}

/** A route through the network. */
export interface TaxiRoute {
  readonly nodeIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly totalDistanceMeters: number;
  /** Estimated time at a given taxi speed, seconds. */
  estimatedTimeSeconds(taxiSpeedKnots: number): number;
}

/** Constraints a route must satisfy. */
export interface RouteConstraints {
  /** Avoid edges with this direction restriction. */
  readonly avoidOneWay?: boolean;
}

/** The taxi network for one airport. */
export class TaxiwayGraph {
  private readonly nodes = new Map<string, TaxiwayNode>();
  private readonly edges: TaxiwayEdge[] = [];
  /** Adjacency list: node id to outgoing edges. */
  private readonly adjacency = new Map<string, TaxiwayEdge[]>();

  constructor(airport: AirportData) {
    this.buildFromAirport(airport);
  }

  /**
   * Derive nodes and edges from the airport layout.
   *
   * Each taxiway contributes its endpoints as nodes plus an intersection where it
   * meets the parallel taxiway, so aircraft can move between runways and apron.
   */
  private buildFromAirport(airport: AirportData): void {
    // Gate exits: one node per gate, on the parallel taxiway.
    for (const gate of airport.gates) {
      this.addNode({
        id: `GATE_${gate.number}_EXIT`,
        position: gate.position,
        type: 'GATE_EXIT',
        taxiwayName: gate.connectingTaxiway,
      });
    }

    // Taxiway endpoints become nodes. The parallel taxiway (A) runs east-west north
    // of the runway; connectors (B, C, D) run south to it.
    for (const taxiway of airport.taxiways) {
      const start = taxiway.path[0];
      const end = taxiway.path[taxiway.path.length - 1];
      if (!start || !end) continue;

      this.addNode({
        id: `TWY_${taxiway.name}_START`,
        position: start,
        type: 'INTERSECTION',
        taxiwayName: taxiway.name,
      });
      this.addNode({
        id: `TWY_${taxiway.name}_END`,
        position: end,
        type: 'INTERSECTION',
        taxiwayName: taxiway.name,
      });

      // Each connector gets an edge to and from the parallel taxiway.
      this.addEdge({
        id: `EDGE_${taxiway.name}_A`,
        fromNode: `TWY_${taxiway.name}_START`,
        toNode: `TWY_A_${taxiway.name === 'A' ? 'END' : 'START'}`,
        taxiwayName: taxiway.name,
        lengthMeters: distance(start, end),
      });
    }

    // Holding points, exits and their connections, for every runway the airport has.
    // Building only the first runway left a multi-runway airport with no nodes on the second:
    // taxi routes could not reach it and hold-short instructions named a point that did not exist.
    for (const runway of airport.runways) {
      for (const hold of runway.holdingPositions) {
        this.addNode({
          id: `RWY${runway.designation}_HOLDING_${hold.side}`,
          position: hold.position,
          type: 'HOLDING_POINT',
          taxiwayName: runway.designation,
        });
      }

      // Runway entry/exit at each exit taxiway.
      for (const exit of runway.exitTaxiways) {
        this.addNode({
          id: `RWY${runway.designation}_EXIT_${exit.name}`,
          position: exit.position,
          type: 'RUNWAY_EXIT',
          taxiwayName: exit.name,
        });
      }

      // Connect holding points to the runway exits so a departing aircraft can reach
      // the runway and an arriving one can leave it.
      const rightHold = `RWY${runway.designation}_HOLDING_RIGHT`;
      const leftHold = `RWY${runway.designation}_HOLDING_LEFT`;

      for (const exit of runway.exitTaxiways) {
        const exitNode = `RWY${runway.designation}_EXIT_${exit.name}`;

        // Exit to holding point, both directions.
        this.addEdge({
          id: `EDGE_RWI_${runway.designation}_${exit.name}_HOLD`,
          fromNode: exitNode,
          toNode: rightHold,
          taxiwayName: runway.designation,
          lengthMeters: distance(
            this.getNode(exitNode)?.position ?? exit.position,
            this.getNode(rightHold)?.position ?? exit.position,
          ),
        });
        this.addEdge({
          id: `EDGE_HOLD_RWI_${runway.designation}_${exit.name}`,
          fromNode: rightHold,
          toNode: exitNode,
          taxiwayName: runway.designation,
          lengthMeters: distance(
            this.getNode(rightHold)?.position ?? exit.position,
            this.getNode(exitNode)?.position ?? exit.position,
          ),
        });

        // Connect the parallel taxiway to each runway exit.
        //
        // The nearest end of TWY A is chosen by position rather than by name. Tying it to a fixed
        // mapping sent every exit to TWY_A_START, so an aircraft leaving exit C at x=+800 had to
        // taxi two kilometres west and then back east to reach a stand on the eastern half of the
        // apron.
        const parallelNode = this.nearestParallelTaxiwayEnd(exit.position);
        if (this.nodes.has(parallelNode)) {
          this.addEdge({
            id: `EDGE_A_RWI_${runway.designation}_${exit.name}`,
            fromNode: parallelNode,
            toNode: exitNode,
            taxiwayName: 'A',
            lengthMeters: distance(
              this.getNode(parallelNode)?.position ?? exit.position,
              exit.position,
            ),
          });
        }
      }

      void leftHold;
    }

    // Gate exits connect to the parallel taxiway.
    for (const gate of airport.gates) {
      const gateNode = `GATE_${gate.number}_EXIT`;
      const position = this.getNode(gateNode)?.position;
      if (!position) continue;

      // Find the nearest node on the parallel taxiway and connect to it.
      const nearest = this.findNearestParallelNode(position);
      if (nearest) {
        this.addEdge({
          id: `EDGE_${gate.number}_GATE`,
          fromNode: gateNode,
          toNode: nearest,
          taxiwayName: gate.connectingTaxiway.replace('TWY_', ''),
          lengthMeters: distance(position, this.getNode(nearest)?.position ?? position),
        });
      }
    }
  }

  /** The node on the parallel taxiway nearest to a position. */
  private findNearestParallelNode(position: WorldPosition): string | null {
    let best: { id: string; distance: number } | null = null;

    for (const [id, node] of this.nodes) {
      if (!id.startsWith('TWY_A_')) continue;

      const d = distance(position, node.position);
      if (best === null || d < best.distance) {
        best = { id, distance: d };
      }
    }

    return best?.id ?? null;
  }

  private addNode(node: TaxiwayNode): void {
    if (this.nodes.has(node.id)) return;
    this.nodes.set(node.id, node);
  }

  private addEdge(edge: TaxiwayEdge): void {
    // Both endpoints must exist for the edge to be meaningful.
    if (!this.nodes.has(edge.fromNode) || !this.nodes.has(edge.toNode)) return;

    this.edges.push(edge);

    const outgoing = this.adjacency.get(edge.fromNode) ?? [];
    outgoing.push(edge);
    this.adjacency.set(edge.fromNode, outgoing);

    // A bidirectional edge must also be reachable from its far end. Indexing by fromNode alone
    // made every gate an isolated island: the gate edges are declared gate -> taxiway, so an
    // aircraft on the parallel taxiway could never be routed *to* a stand and arrivals had no
    // way off the runway. canTraverseEdge already enforces direction at search time, so adding
    // the reverse entry here does not make one-way edges two-way.
    if (!edge.oneWayDirection && edge.toNode !== edge.fromNode) {
      const inbound = this.adjacency.get(edge.toNode) ?? [];
      inbound.push(edge);
      this.adjacency.set(edge.toNode, inbound);
    }
  }

  /**
   * The nearer end of the parallel taxiway TWY A for a given position.
   *
   * Falls back to the start if neither end exists, so a malformed airport degrades rather than
   * throwing during graph construction.
   */
  private nearestParallelTaxiwayEnd(position: WorldPosition): string {
    const start = this.getNode('TWY_A_START');
    const end = this.getNode('TWY_A_END');

    if (!start) return 'TWY_A_END';
    if (!end) return 'TWY_A_START';

    const toStart = distance(position, start.position);
    const toEnd = distance(position, end.position);

    return toStart <= toEnd ? 'TWY_A_START' : 'TWY_A_END';
  }

  /** Look up a node by id. */
  getNode(nodeId: string): TaxiwayNode | null {
    return this.nodes.get(nodeId) ?? null;
  }

  /** All node ids, in insertion order. */
  getNodeIds(): readonly string[] {
    return [...this.nodes.keys()];
  }

  /** Number of nodes. */
  get nodeCount(): number {
    return this.nodes.size;
  }

  /** Number of edges. */
  get edgeCount(): number {
    return this.edges.length;
  }

  /** Edges leaving a node, respecting direction restrictions. */
  getEdgesFrom(nodeId: string, constraints: RouteConstraints = {}): readonly TaxiwayEdge[] {
    const outgoing = this.adjacency.get(nodeId) ?? [];

    if (constraints.avoidOneWay) {
      return outgoing.filter((e) => e.oneWayDirection === undefined);
    }

    return outgoing;
  }

  /** All edges in the graph. */
  getEdges(): readonly TaxiwayEdge[] {
    return [...this.edges];
  }

  /** True when an edge may be traversed from the given node. */
  canTraverseEdge(edge: TaxiwayEdge, fromNodeId: string): boolean {
    if (!edge.oneWayDirection) return true;

    if (edge.oneWayDirection === 'FORWARD') {
      return edge.fromNode === fromNodeId;
    }
    return edge.toNode === fromNodeId;
  }

  /** True when a node exists. */
  hasNode(nodeId: string): boolean {
    return this.nodes.has(nodeId);
  }

  /**
   * Find the shortest route between two nodes using A*.
   *
   * The heuristic is straight-line distance, which is admissible because no edge can
   * be shorter than the distance between its endpoints. Returns null when unreachable
   * rather than throwing: an unreachable gate is a layout problem to report, not a
   * crash.
   */
  /**
   * Find up to `limit` distinct candidate routes between two nodes.
   *
   * Spec §5 asks the player to choose among taxi routes rather than receiving one computed answer.
   * The shortest path is always first; further candidates are found by forbidding each edge of the
   * previous route in turn and re-running A*, which yields genuinely different paths on a network
   * with parallel taxiways. Duplicates and nulls are filtered out.
   */
  findCandidateRoutes(fromNodeId: string, toNodeId: string, limit = 3): readonly TaxiRoute[] {
    const routes: TaxiRoute[] = [];
    const seen = new Set<string>();

    const pushUnique = (route: TaxiRoute | null): void => {
      if (route === null) return;
      const key = route.nodeIds.join('>');
      if (seen.has(key)) return;
      seen.add(key);
      routes.push(route);
    };

    pushUnique(this.findPath(fromNodeId, toNodeId));

    // Forbid one edge of the current best at a time and search again. Two rounds is enough for the
    // small networks this game uses; a larger airport would need a proper k-shortest-paths algorithm.
    let frontier: readonly TaxiRoute[] = [...routes];

    for (let round = 0; round < 2 && routes.length < limit; round++) {
      const next: TaxiRoute[] = [];

      for (const route of frontier) {
        for (let i = 0; i + 1 < route.nodeIds.length && routes.length + next.length < limit; i++) {
          const from = route.nodeIds[i]!;
          const to = route.nodeIds[i + 1]!;

          // Re-run A* with the forbidden edge excluded via a constraint the search honours.
          const alternative = this.findPathAvoiding(fromNodeId, toNodeId, from, to);
          if (alternative !== null) next.push(alternative);
        }
      }

      for (const route of next) pushUnique(route);
      frontier = next;
    }

    return routes.slice(0, limit);
  }

  /** A* between two nodes with one specific edge excluded. */
  private findPathAvoiding(
    fromNodeId: string,
    toNodeId: string,
    avoidFrom: string,
    avoidTo: string,
  ): TaxiRoute | null {
    const all = this.findPath(fromNodeId, toNodeId);
    if (all === null) return null;

    // If the shortest path does not use the forbidden edge it is already a candidate.
    const usesEdge = all.nodeIds.some(
      (_id, index) =>
        index + 1 < all.nodeIds.length &&
        all.nodeIds[index] === avoidFrom &&
        all.nodeIds[index + 1] === avoidTo,
    );
    if (!usesEdge) return all;

    // Otherwise search with the edge temporarily removed.
    const edgeIndex = this.edges.findIndex(
      (edge) =>
        (edge.fromNode === avoidFrom && edge.toNode === avoidTo) ||
        (edge.fromNode === avoidTo && edge.toNode === avoidFrom),
    );
    if (edgeIndex < 0) return all;

    const saved = this.edges[edgeIndex]!;
    this.edges.splice(edgeIndex, 1);
    this.rebuildAdjacency();

    try {
      return this.findPath(fromNodeId, toNodeId);
    } finally {
      this.edges.splice(edgeIndex, 0, saved);
      this.rebuildAdjacency();
    }
  }

  /** Rebuild the adjacency list after direct edge mutation. */
  private rebuildAdjacency(): void {
    this.adjacency.clear();

    for (const edge of this.edges) {
      const outgoing = this.adjacency.get(edge.fromNode) ?? [];
      outgoing.push(edge);
      this.adjacency.set(edge.fromNode, outgoing);

      // Same rule as addEdge: a bidirectional edge is also reachable from its far end, and the
      // same object is indexed at both ends so canTraverseEdge sees one consistent edge.
      if (!edge.oneWayDirection && edge.toNode !== edge.fromNode) {
        const inbound = this.adjacency.get(edge.toNode) ?? [];
        inbound.push(edge);
        this.adjacency.set(edge.toNode, inbound);
      }
    }
  }

  findPath(
    fromNodeId: string,
    toNodeId: string,
    constraints: RouteConstraints = {},
  ): TaxiRoute | null {
    if (!this.nodes.has(fromNodeId) || !this.nodes.has(toNodeId)) return null;
    if (fromNodeId === toNodeId) {
      // Already there: a zero-length route.
      return this.makeRoute([fromNodeId], []);
    }

    const start = this.nodes.get(fromNodeId)!;
    const goal = this.nodes.get(toNodeId)!;

    /** gScore: best known distance from start. */
    const gScore = new Map<string, number>([[fromNodeId, 0]]);
    /** cameFrom: how we reached each node. */
    const cameFrom = new Map<string, { node: string; edge: TaxiwayEdge }>();
    /** openSet: nodes still to explore, keyed by f-score. */
    const openSet: Array<{ id: string; f: number }> = [
      { id: fromNodeId, f: this.heuristic(start.position, goal.position) },
    ];
    const closedSet = new Set<string>();

    while (openSet.length > 0) {
      // Extract the lowest f-score. The graph is small enough that a linear scan is
      // simpler than a priority queue and behaves identically.
      let bestIndex = 0;
      for (let i = 1; i < openSet.length; i++) {
        const candidate = openSet[i]!;
        const current = openSet[bestIndex]!;
        if (candidate.f < current.f) bestIndex = i;
      }

      const currentEntry = openSet.splice(bestIndex, 1)[0]!;
      const currentId = currentEntry.id;

      if (currentId === toNodeId) {
        return this.reconstructPath(cameFrom, currentId);
      }

      if (closedSet.has(currentId)) continue;
      closedSet.add(currentId);

      const currentNode = this.nodes.get(currentId);
      if (!currentNode) continue;

      for (const edge of this.getEdgesFrom(currentId, constraints)) {
        if (!this.canTraverseEdge(edge, currentId)) continue;

        const neighborId = edge.fromNode === currentId ? edge.toNode : edge.fromNode;
        if (closedSet.has(neighborId)) continue;

        const tentativeG = (gScore.get(currentId) ?? Infinity) + edge.lengthMeters;
        const existingG = gScore.get(neighborId);

        if (existingG === undefined || tentativeG < existingG) {
          gScore.set(neighborId, tentativeG);
          cameFrom.set(neighborId, { node: currentId, edge });

          const neighbor = this.nodes.get(neighborId);
          if (!neighbor) continue;

          openSet.push({
            id: neighborId,
            f: tentativeG + this.heuristic(neighbor.position, goal.position),
          });
        }
      }
    }

    return null;
  }

  /** Straight-line distance heuristic. */
  private heuristic(a: WorldPosition, b: WorldPosition): number {
    return distance(a, b);
  }

  /** Walk cameFrom backwards to build the route. */
  private reconstructPath(
    cameFrom: Map<string, { node: string; edge: TaxiwayEdge }>,
    goalId: string,
  ): TaxiRoute | null {
    const nodeIds: string[] = [goalId];
    const edgeIds: string[] = [];

    let current = goalId;
    const guard = new Set<string>();

    while (true) {
      const previous = cameFrom.get(current);
      if (!previous) break;

      // A cycle would mean the graph has a malformed edge; bail rather than loop.
      if (guard.has(previous.node)) return null;
      guard.add(previous.node);

      nodeIds.unshift(previous.node);
      edgeIds.unshift(previous.edge.id);
      current = previous.node;
    }

    // If we never reached the start, the path is incomplete.
    if (nodeIds[0] === undefined) return null;

    return this.makeRoute(nodeIds, edgeIds);
  }

  /** Build a TaxiRoute from node and edge id sequences. */
  private makeRoute(nodeIds: readonly string[], edgeIds: readonly string[]): TaxiRoute {
    let totalDistance = 0;
    for (const edgeId of edgeIds) {
      const edge = this.edges.find((e) => e.id === edgeId);
      if (edge) totalDistance += edge.lengthMeters;
    }

    return {
      nodeIds: [...nodeIds],
      edgeIds: [...edgeIds],
      totalDistanceMeters: totalDistance,
      estimatedTimeSeconds(taxiSpeedKnots: number): number {
        if (taxiSpeedKnots <= 0) return Infinity;
        // Metres to nautical miles, then divide by speed for hours, then to seconds.
        const distanceNM = totalDistance / 1852;
        return (distanceNM / taxiSpeedKnots) * 3600;
      },
    };
  }

  /** The node nearest to a position, within `radiusMeters`. */
  findNearestNode(position: WorldPosition, radiusMeters = 100): string | null {
    let best: { id: string; distance: number } | null = null;

    for (const [id, node] of this.nodes) {
      const d = distance(position, node.position);
      if (d <= radiusMeters && (best === null || d < best.distance)) {
        best = { id, distance: d };
      }
    }

    return best?.id ?? null;
  }
}

/** Build the taxi graph for an airport. */
export function buildTaxiwayGraph(airport: AirportData): TaxiwayGraph {
  return new TaxiwayGraph(airport);
}

/** Look up a runway's holding point node id. */
/**
 * The graph node an aircraft should start a taxi route from.
 *
 * Derived from the aircraft's actual position rather than from its assigned stand name. Assembling an
 * id from `assignedGate` looks equivalent and is not: it silently produces a wrong answer when the
 * assignment is missing, routing the aircraft from another stand with no error. Position is what the
 * aircraft really is, and it also handles an aircraft that has been pushed clear of its stand.
 *
 * Returns null when the aircraft is further than `radiusMeters` from any node, which means it is not
 * on the taxi network and no route can start there.
 */
export function resolveTaxiOrigin(
  graph: TaxiwayGraph,
  position: WorldPosition,
  radiusMeters = 150,
): string | null {
  return graph.findNearestNode(position, radiusMeters);
}

export function holdingPointNodeId(runway: RunwayData, side: 'LEFT' | 'RIGHT'): string {
  return `RWY${runway.designation}_HOLDING_${side}`;
}
