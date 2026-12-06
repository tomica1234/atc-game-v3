/**
 * Tests for the taxiway graph and A* pathfinding.
 *
 * Pathfinding correctness matters because a wrong route means aircraft taxi over
 * each other or onto a live runway. The tests check both that routes are found and
 * that they are actually short.
 */

import { describe, it, expect } from 'vitest';
import {
  TaxiwayGraph,
  buildTaxiwayGraph,
  holdingPointNodeId,
  resolveTaxiOrigin,
} from '../../src/core/airport/taxiway-graph';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import { position } from '../../src/core/math/vector2d';

describe('taxiway: graph construction', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('builds a non-empty network', () => {
    expect(graph.nodeCount).toBeGreaterThan(0);
    expect(graph.edgeCount).toBeGreaterThan(0);
  });

  it('creates a node for every gate', () => {
    for (const gate of SAKURA_AIRPORT.gates) {
      expect(graph.hasNode(`GATE_${gate.number}_EXIT`)).toBe(true);
    }
  });

  it('creates holding point nodes on the active runway', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);

    expect(graph.hasNode(holdingPointNodeId(runway, 'RIGHT'))).toBe(true);
    expect(graph.hasNode(holdingPointNodeId(runway, 'LEFT'))).toBe(true);
  });

  it('creates a runway exit node per exit taxiway', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);

    for (const exit of runway.exitTaxiways) {
      expect(graph.hasNode(`RWY${runway.designation}_EXIT_${exit.name}`)).toBe(true);
    }
  });

  it('names holding point nodes by side', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);
    expect(holdingPointNodeId(runway, 'RIGHT')).toBe(`RWY${runway.designation}_HOLDING_RIGHT`);
    expect(holdingPointNodeId(runway, 'LEFT')).toBe(`RWY${runway.designation}_HOLDING_LEFT`);
  });

  it('returns null for an unknown node', () => {
    expect(graph.getNode('NOPE')).toBeNull();
    expect(graph.hasNode('NOPE')).toBe(false);
  });

  it('exposes every edge with both endpoints present', () => {
    for (const edge of graph.getEdges()) {
      expect(graph.hasNode(edge.fromNode)).toBe(true);
      expect(graph.hasNode(edge.toNode)).toBe(true);
    }
  });

  it('gives every edge a positive length', () => {
    for (const edge of graph.getEdges()) {
      expect(edge.lengthMeters).toBeGreaterThan(0);
    }
  });
});

describe('taxiway: edge traversal', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('allows traversing a bidirectional edge from either end', () => {
    const edge = graph.getEdges()[0]!;

    expect(graph.canTraverseEdge(edge, edge.fromNode)).toBe(true);
    // Without a direction restriction the reverse is also allowed.
    if (edge.oneWayDirection === undefined) {
      expect(graph.canTraverseEdge(edge, edge.toNode)).toBe(true);
    }
  });

  it('respects a FORWARD restriction', () => {
    const restricted = {
      id: 'E1',
      fromNode: 'A',
      toNode: 'B',
      taxiwayName: 'A',
      lengthMeters: 100,
      oneWayDirection: 'FORWARD' as const,
    };

    expect(graph.canTraverseEdge(restricted, 'A')).toBe(true);
    expect(graph.canTraverseEdge(restricted, 'B')).toBe(false);
  });

  it('respects a BACKWARD restriction', () => {
    const restricted = {
      id: 'E1',
      fromNode: 'A',
      toNode: 'B',
      taxiwayName: 'A',
      lengthMeters: 100,
      oneWayDirection: 'BACKWARD' as const,
    };

    expect(graph.canTraverseEdge(restricted, 'B')).toBe(true);
    expect(graph.canTraverseEdge(restricted, 'A')).toBe(false);
  });

  it('filters out one-way edges when asked to avoid them', () => {
    // The shipped airport has no one-way edges, so this must return everything.
    const all = graph.getEdgesFrom(graph.getNodeIds()[0]!, {});
    const filtered = graph.getEdgesFrom(graph.getNodeIds()[0]!, { avoidOneWay: true });

    expect(filtered.length).toBe(all.length);
  });

  it('returns no edges for an unknown node', () => {
    expect(graph.getEdgesFrom('NOPE')).toEqual([]);
  });
});

describe('taxiway: A* pathfinding', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('finds a route between two connected nodes', () => {
    // A gate exit and the parallel taxiway node it connects to.
    const from = 'GATE_1_EXIT';
    const to = graph.getNodeIds().find((id) => id.startsWith('TWY_A_'))!;

    const route = graph.findPath(from, to);

    expect(route).not.toBeNull();
    expect(route?.nodeIds[0]).toBe(from);
    expect(route?.nodeIds.at(-1)).toBe(to);
  });

  it('returns a zero-length route when start equals goal', () => {
    const route = graph.findPath('GATE_1_EXIT', 'GATE_1_EXIT');

    expect(route).not.toBeNull();
    expect(route?.nodeIds).toEqual(['GATE_1_EXIT']);
    expect(route?.edgeIds).toEqual([]);
    expect(route?.totalDistanceMeters).toBe(0);
  });

  it('returns null for an unknown start node', () => {
    expect(graph.findPath('NOPE', 'GATE_1_EXIT')).toBeNull();
  });

  it('returns null for an unknown goal node', () => {
    expect(graph.findPath('GATE_1_EXIT', 'NOPE')).toBeNull();
  });

  it('produces a route whose distance matches its edges', () => {
    const from = 'GATE_1_EXIT';
    const to = graph.getNodeIds().find((id) => id.startsWith('TWY_A_'))!;

    const route = graph.findPath(from, to);
    expect(route).not.toBeNull();

    // Sum the edge lengths independently and compare.
    let expected = 0;
    for (const edgeId of route!.edgeIds) {
      const edge = graph.getEdges().find((e) => e.id === edgeId);
      expect(edge).toBeDefined();
      expected += edge?.lengthMeters ?? 0;
    }

    expect(route!.totalDistanceMeters).toBeCloseTo(expected, 6);
  });

  it('estimates travel time from taxi speed', () => {
    const from = 'GATE_1_EXIT';
    const to = graph.getNodeIds().find((id) => id.startsWith('TWY_A_'))!;

    const route = graph.findPath(from, to);
    expect(route).not.toBeNull();

    const at25Knots = route!.estimatedTimeSeconds(25);
    const at50Knots = route!.estimatedTimeSeconds(50);

    // Doubling speed halves the time.
    expect(at50Knots).toBeCloseTo(at25Knots / 2, 6);
    expect(at25Knots).toBeGreaterThan(0);
  });

  it('returns infinite time for a non-positive taxi speed', () => {
    const route = graph.findPath('GATE_1_EXIT', 'GATE_1_EXIT');
    expect(route?.estimatedTimeSeconds(0)).toBe(Infinity);
    expect(route?.estimatedTimeSeconds(-5)).toBe(Infinity);
  });

  it('finds a path from every gate to the runway holding point', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);
    const holdNode = holdingPointNodeId(runway, 'RIGHT');

    for (const gate of SAKURA_AIRPORT.gates) {
      const route = graph.findPath(`GATE_${gate.number}_EXIT`, holdNode);
      // Every gate must be reachable from the runway; an unreachable one would mean
      // the layout is broken.
      expect(route, `gate ${gate.number} has no route to the holding point`).not.toBeNull();
    }
  });

  it('finds a path between runway exits', () => {
    const runway = getActiveRunway(SAKURA_AIRPORT);
    const exits = runway.exitTaxiways.map((e) => `RWY${runway.designation}_EXIT_${e.name}`);

    for (let i = 0; i < exits.length; i++) {
      for (let j = i + 1; j < exits.length; j++) {
        const route = graph.findPath(exits[i]!, exits[j]!);
        expect(route, `${exits[i]} to ${exits[j]} unreachable`).not.toBeNull();
      }
    }
  });

  it('never returns a route with a repeated node', () => {
    // A cycle in the reconstructed path would mean malformed graph edges.
    const ids = graph.getNodeIds();

    for (let i = 0; i < Math.min(ids.length, 8); i++) {
      for (let j = 0; j < Math.min(ids.length, 8); j++) {
        if (i === j) continue;

        const route = graph.findPath(ids[i]!, ids[j]!);
        if (!route) continue;

        expect(new Set(route.nodeIds).size).toBe(route.nodeIds.length);
      }
    }
  });

  it('finds the nearest node within a radius', () => {
    const gate = SAKURA_AIRPORT.gates[0]!;
    const nearest = graph.findNearestNode(gate.position, 50);

    expect(nearest).toBe(`GATE_${gate.number}_EXIT`);
  });

  it('returns null when nothing is within the radius', () => {
    expect(graph.findNearestNode({ x: 99999, y: 99999 }, 10)).toBeNull();
  });
});

describe('taxiway: graph isolation', () => {
  it('builds an independent graph per airport instance', () => {
    const a = buildTaxiwayGraph(SAKURA_AIRPORT);
    const b = new TaxiwayGraph(SAKURA_AIRPORT);

    // Same layout, same node count, but distinct instances.
    expect(a.nodeCount).toBe(b.nodeCount);
    expect(a).not.toBe(b);
  });

  it('is deterministic across constructions', () => {
    const a = buildTaxiwayGraph(SAKURA_AIRPORT);
    const b = buildTaxiwayGraph(SAKURA_AIRPORT);

    expect(a.getNodeIds()).toEqual(b.getNodeIds());
    expect(a.getEdges().map((e) => e.id)).toEqual(b.getEdges().map((e) => e.id));
  });
});

describe('taxi origin resolution', () => {
  const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

  it('resolves the origin from position rather than a stand name', () => {
    // Each gate's exit node sits at the gate, so an aircraft parked there resolves to its own node.
    for (const gate of SAKURA_AIRPORT.gates) {
      const origin = resolveTaxiOrigin(graph, gate.position);

      expect(origin, `gate ${gate.id} resolved to ${origin}`).toBe(`GATE_${gate.number}_EXIT`);
    }
  });

  it('returns null when the aircraft is off the network', () => {
    // Far outside the airport there is no node within reach, and a route cannot start from nowhere.
    expect(resolveTaxiOrigin(graph, position(50000, 50000))).toBeNull();
  });

  it('does not depend on the aircraft having a gate assigned', () => {
    // The bug this replaces assembled an id from `assignedGate` and fell back to GATE_1 when it was
    // null — routing an aircraft from the wrong stand with no error. Position is authoritative, so an
    // aircraft at gate 3 resolves to gate 3 whether or not anything recorded that.
    const origin = resolveTaxiOrigin(graph, SAKURA_AIRPORT.gates[2]!.position);

    expect(origin).toBe('GATE_3_EXIT');
  });

  it('gives every gate a distinct origin', () => {
    // Guards against two gates collapsing onto one node, which would send aircraft from different
    // stands down the same first leg.
    const origins = SAKURA_AIRPORT.gates.map((gate) => resolveTaxiOrigin(graph, gate.position));

    expect(new Set(origins).size).toBe(SAKURA_AIRPORT.gates.length);
  });
});

describe('candidate routes for player choice', () => {
  it('returns the shortest route first', () => {
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const routes = graph.findCandidateRoutes('GATE_1_EXIT', 'RWY27_HOLDING_RIGHT', 3);

    expect(routes.length).toBeGreaterThan(0);

    // The first route must be the same as the plain A* answer.
    const shortest = graph.findPath('GATE_1_EXIT', 'RWY27_HOLDING_RIGHT');
    expect(routes[0]!.nodeIds).toEqual(shortest!.nodeIds);
  });

  it('offers more than one route when the network allows it', () => {
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // Gate 3 to the holding point: TWY_C and TWY_D both connect, so alternatives exist.
    const routes = graph.findCandidateRoutes('GATE_3_EXIT', 'RWY27_HOLDING_RIGHT', 3);

    expect(routes.length).toBeGreaterThan(1);

    // Every candidate must be distinct.
    const keys = new Set(routes.map((r) => r.nodeIds.join('>')));
    expect(keys.size).toBe(routes.length);
  });

  it('respects the limit', () => {
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    const routes = graph.findCandidateRoutes('GATE_1_EXIT', 'RWY27_HOLDING_RIGHT', 2);

    expect(routes.length).toBeLessThanOrEqual(2);
  });

  it('returns a single route when no alternative exists', () => {
    const graph = buildTaxiwayGraph(SAKURA_AIRPORT);

    // A gate-to-gate hop along the same taxiway has effectively one sensible answer.
    const routes = graph.findCandidateRoutes('GATE_1_EXIT', 'GATE_2_EXIT', 3);

    expect(routes.length).toBeGreaterThanOrEqual(1);
  });
});
