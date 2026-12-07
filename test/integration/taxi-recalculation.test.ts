/**
 * Phase B: Ground path recalculation on takeoff clearance.
 *
 * When a departure at the holding point of one runway is cleared for takeoff on a
 * different runway, the engine must get the aircraft onto the newly cleared runway:
 * either by recalculating a taxi route (when a route is still active) or, when the
 * route is already exhausted at the hold, by the A.5 centreline projection at
 * TAKEOFF_ROLL entry. Both paths must end with the aircraft rolling and climbing on
 * the cleared runway's heading, never the old one.
 */

import { describe, it, expect } from 'vitest';
import { findStage } from '../../src/core/scenario/catalogue';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import type { TaxiwayGraph } from '../../src/core/airport/taxiway-graph';

/** Find the graph node nearest to a position. */
function findNearestNode(graph: TaxiwayGraph, pos: { x: number; y: number }): string | null {
  let best: { id: string; d: number } | null = null;
  for (const nodeId of graph.getNodeIds()) {
    const node = graph.getNode(nodeId);
    if (!node) continue;
    const dx = node.position.x - pos.x;
    const dy = node.position.y - pos.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (best === null || d < best.d) best = { id: nodeId, d };
  }
  return best?.id ?? null;
}

/** Drive one aircraft from spawn through pushback and taxi until it reaches WAITING_BEFORE_RUNWAY. */
function driveToHoldingPoint(engine: SimulationEngine, aircraftId: string): boolean {
  const graph = engine.getTaxiwayGraph();
  let pushed = false;
  let taxied = false;

  for (let tick = 0; tick < 60 * 60 * 20; tick++) {
    engine.runTicks(1);
    const ac = engine.getAircraftManager().get(aircraftId);
    if (ac === undefined) return false;

    if (!pushed && ac.phase === 'AT_GATE') {
      const r = engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId, direction: 'RIGHT' });
      if (r.accepted) pushed = true;
      continue;
    }

    if (pushed && !taxied && ac.phase === 'TAXI_OUT') {
      const rwyId = ac.assignedRunway ?? 'RWY32L';
      const dest = `${rwyId}_HOLDING_RIGHT`;
      const nearest = findNearestNode(graph, ac.position);
      if (nearest) {
        const route = graph.findPath(nearest, dest);
        if (route) {
          const r = engine.issueCommand({
            type: 'TAXI_CLEARANCE',
            aircraftId,
            routeNodeIds: route.nodeIds,
            destination: dest,
          });
          if (r.accepted) taxied = true;
        }
      }
      continue;
    }

    if (taxied && ac.phase === 'WAITING_BEFORE_RUNWAY') return true;
  }
  return false;
}

describe('runway change at the holding point (Phase B)', () => {
  it('clearing a different runway from WAITING_BEFORE_RUNWAY results in takeoff on the new runway', () => {
    const stage = findStage('itami-intro-01')!;
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(stage.scenario);

    // Wait for a departure to spawn.
    let departureId: string | null = null;
    for (let tick = 0; tick < 60 * 60 * 10; tick++) {
      engine.runTicks(1);
      const dep = engine.snapshot().aircraft.find((ac) => ac.operation === 'DEPARTURE');
      if (dep) {
        departureId = dep.id;
        break;
      }
    }
    expect(departureId).not.toBeNull();

    const reachedHold = driveToHoldingPoint(engine, departureId!);
    expect(reachedHold).toBe(true);

    const atHold = engine.getAircraftManager().get(departureId!)!;
    const originalRwy = atHold.assignedRunway ?? 'RWY32L';
    const otherRwy = originalRwy === 'RWY32L' ? 'RWY32R' : 'RWY32L';

    // Clear for takeoff on the OTHER runway.
    let accepted = false;
    for (let tick = 0; tick < 60 * 60 * 5 && !accepted; tick++) {
      engine.runTicks(1);
      const ac = engine.getAircraftManager().get(departureId!);
      if (ac === undefined) break;
      const result = engine.issueCommand({
        type: 'CLEAR_TAKEOFF',
        aircraftId: departureId!,
        runway: otherRwy,
      });
      if (result.accepted) accepted = true;
    }
    expect(accepted).toBe(true);

    // CLEAR_TAKEOFF requires a pilot readback (1–3 s simulated delay). Wait for the
    // readback to confirm and the pending change to apply before asserting.
    let applied = false;
    for (let tick = 0; tick < 60 * 10 && !applied; tick++) {
      engine.runTicks(1);
      if (engine.getAwaitingReadbackCount() === 0) {
        const ac = engine.getAircraftManager().get(departureId!);
        if (ac !== undefined && ac.assignedRunway === otherRwy) applied = true;
      }
    }
    expect(applied).toBe(true);

    const afterClearance = engine.getAircraftManager().get(departureId!);
    expect(afterClearance).toBeDefined();
    expect(afterClearance!.assignedRunway).toBe(otherRwy);

    // Run until the aircraft is airborne or times out.
    let finalPhase = '';
    for (let tick = 0; tick < 60 * 60 * 10; tick++) {
      engine.runTicks(1);
      const ac = engine.getAircraftManager().get(departureId!);
      if (ac === undefined) break;
      finalPhase = ac.phase;
      if (
        ac.phase === 'INITIAL_CLIMB' ||
        ac.phase === 'EN_ROUTE_DEPARTURE' ||
        ac.phase === 'EXITED_AIRSPACE'
      ) {
        // On the new runway: heading must match the new runway's physical heading (±10°).
        const newRunway = engine.getAirport().runways.find((r) => r.id === otherRwy)!;
        const headingDiff = Math.abs(
          ((ac.heading - newRunway.physicalHeadingTrue + 540) % 360) - 180,
        );
        expect(headingDiff).toBeLessThan(15);

        // And it must NOT be on the old runway's heading if they differ significantly.
        const oldRunway = engine.getAirport().runways.find((r) => r.id === originalRwy)!;
        if (Math.abs(oldRunway.physicalHeadingTrue - newRunway.physicalHeadingTrue) > 20) {
          const oldDiff = Math.abs(
            ((ac.heading - oldRunway.physicalHeadingTrue + 540) % 360) - 180,
          );
          expect(oldDiff).toBeGreaterThanOrEqual(headingDiff);
        }
        return; // Success.
      }
    }

    // If we get here the aircraft never left the ground within the window.
    expect(['INITIAL_CLIMB', 'EN_ROUTE_DEPARTURE', 'EXITED_AIRSPACE']).toContain(finalPhase);
  });

  it('clearing the SAME runway from WAITING_BEFORE_RUNWAY takes off normally', () => {
    const stage = findStage('itami-intro-01')!;
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(stage.scenario);

    let departureId: string | null = null;
    for (let tick = 0; tick < 60 * 60 * 10; tick++) {
      engine.runTicks(1);
      const dep = engine.snapshot().aircraft.find((ac) => ac.operation === 'DEPARTURE');
      if (dep) {
        departureId = dep.id;
        break;
      }
    }
    expect(departureId).not.toBeNull();

    const reachedHold = driveToHoldingPoint(engine, departureId!);
    expect(reachedHold).toBe(true);

    const atHold = engine.getAircraftManager().get(departureId!)!;
    const sameRwy = atHold.assignedRunway ?? 'RWY32L';

    let accepted = false;
    for (let tick = 0; tick < 60 * 60 * 5 && !accepted; tick++) {
      engine.runTicks(1);
      const ac = engine.getAircraftManager().get(departureId!);
      if (ac === undefined) break;
      const result = engine.issueCommand({
        type: 'CLEAR_TAKEOFF',
        aircraftId: departureId!,
        runway: sameRwy,
      });
      if (result.accepted) accepted = true;
    }
    expect(accepted).toBe(true);

    // Wait for the readback to confirm so the clearance actually applies.
    for (let tick = 0; tick < 60 * 10; tick++) {
      engine.runTicks(1);
      if (engine.getAwaitingReadbackCount() === 0) break;
    }

    // Should reach INITIAL_CLIMB or beyond on the same runway heading.
    for (let tick = 0; tick < 60 * 60 * 10; tick++) {
      engine.runTicks(1);
      const ac = engine.getAircraftManager().get(departureId!);
      if (ac === undefined) break;
      if (ac.phase === 'INITIAL_CLIMB' || ac.phase === 'EN_ROUTE_DEPARTURE') {
        const runway = engine.getAirport().runways.find((r) => r.id === sameRwy)!;
        const headingDiff = Math.abs(((ac.heading - runway.physicalHeadingTrue + 540) % 360) - 180);
        expect(headingDiff).toBeLessThan(15);
        return;
      }
    }
    expect(true).toBe(false); // Should not reach here.
  });
});
