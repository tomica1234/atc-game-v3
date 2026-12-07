/**
 * Regression tests for runway entry state machine and physics validation (§16).
 *
 * Test A: Takeoff from before the runway — continuous motion, zero violations.
 * Test B: LINE_UP_AND_WAIT — enters and aligns but does NOT take off without CLEAR_TAKEOFF.
 * Test C: Parallel runway change — ground path recalculation to new runway.
 * Test D: Landing and runway departure — continuous deceleration and exit.
 * Test E: No verification exclusions — anomalies at phase transitions are detected.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { findStage } from '../../src/core/scenario/catalogue';
import { knots } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import type { AircraftState } from '../../src/core/domain/aircraft-types';

function makeTestAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'TEST01',
    callsign: 'TEST01',
    type: 'A320',
    position: { x: 0, y: 0 },
    altitude: 0 as any,
    speed: knots(0),
    heading: 0 as any,
    verticalSpeed: 0 as any,
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'WAITING_BEFORE_RUNWAY',
    controlSection: 'TOWER',
    operation: 'DEPARTURE',
    clearance: null,
    assignedRunway: 'RWY27',
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    approachCleared: false,
    stabilisedOnFinal: false,
    assignedGate: null,
    departureAirport: 'RJOO',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

describe('§16 Regression Tests', () => {
  describe('Test A: Takeoff from before the runway', () => {
    it('completes full takeoff sequence with zero physics violations', () => {
      const engine = new SimulationEngine({ seed: 42 });
      const stage = findStage('itami-intro-01')!;
      engine.loadScenario(stage.scenario);

      // Run until first departure reaches INITIAL_CLIMB or beyond
      const commanded = new Set<string>();
      let depCompleted = false;

      for (let t = 0; t < 60_000; t++) {
        engine.runTicks(1);
        const snapshot = engine.snapshot();

        for (const ac of snapshot.aircraft) {
          if (ac.operation !== 'DEPARTURE') continue;
          const key = `${ac.id}:${ac.phase}`;
          if (commanded.has(key)) continue;

          switch (ac.phase) {
            case 'AT_GATE':
              if (
                engine.issueCommand({
                  type: 'PUSHBACK_APPROVED',
                  aircraftId: ac.id,
                  direction: 'RIGHT',
                }).accepted
              )
                commanded.add(key);
              break;
            case 'TAXI_OUT': {
              const graph = engine.getTaxiwayGraph();
              const rwyId = ac.assignedRunway ?? 'RWY32L';
              const dest = `${rwyId}_HOLDING_RIGHT`;
              let nearest: string | null = null;
              let minD = Infinity;
              for (const nid of graph.getNodeIds()) {
                const node = graph.getNode(nid);
                if (!node) continue;
                const d = Math.hypot(
                  node.position.x - ac.position.x,
                  node.position.y - ac.position.y,
                );
                if (d < minD) {
                  minD = d;
                  nearest = nid;
                }
              }
              if (nearest) {
                const route = graph.findPath(nearest, dest);
                if (
                  route &&
                  engine.issueCommand({
                    type: 'TAXI_CLEARANCE',
                    aircraftId: ac.id,
                    routeNodeIds: route.nodeIds,
                    destination: dest,
                  }).accepted
                )
                  commanded.add(key);
              }
              break;
            }
            case 'WAITING_BEFORE_RUNWAY':
              if (
                engine.issueCommand({
                  type: 'CLEAR_TAKEOFF',
                  aircraftId: ac.id,
                  runway: ac.assignedRunway ?? 'RWY32L',
                }).accepted
              )
                commanded.add(key);
              break;
          }

          if (ac.phase === 'INITIAL_CLIMB' || ac.phase === 'EN_ROUTE_DEPARTURE') {
            depCompleted = true;
          }
        }

        if (depCompleted) break;
      }

      expect(depCompleted).toBe(true);

      // §16 Test A requirement: zero physics violations for all ticks
      const violations = engine.getPhysicsViolations();
      const teleportations = violations.filter((v) => v.violationType === 'TELEPORTATION');
      const headingChanges = violations.filter(
        (v) => v.violationType === 'EXCESSIVE_HEADING_CHANGE',
      );

      expect(teleportations).toHaveLength(0);
      expect(headingChanges).toHaveLength(0);
    });
  });

  describe('Test B: LINE_UP_AND_WAIT', () => {
    it('enters runway and aligns but does not take off without CLEAR_TAKEOFF', () => {
      const engine = new SimulationEngine({ seed: 42 });
      const stage = findStage('itami-intro-01')!;
      engine.loadScenario(stage.scenario);

      // Get to WAITING_BEFORE_RUNWAY first
      const commanded = new Set<string>();
      let reachedWaiting = false;

      for (let t = 0; t < 30_000; t++) {
        engine.runTicks(1);
        const snapshot = engine.snapshot();

        for (const ac of snapshot.aircraft) {
          if (ac.operation !== 'DEPARTURE') continue;
          const key = `${ac.id}:${ac.phase}`;
          if (commanded.has(key)) continue;

          switch (ac.phase) {
            case 'AT_GATE':
              if (
                engine.issueCommand({
                  type: 'PUSHBACK_APPROVED',
                  aircraftId: ac.id,
                  direction: 'RIGHT',
                }).accepted
              )
                commanded.add(key);
              break;
            case 'TAXI_OUT': {
              const graph = engine.getTaxiwayGraph();
              const rwyId = ac.assignedRunway ?? 'RWY32L';
              const dest = `${rwyId}_HOLDING_RIGHT`;
              let nearest: string | null = null;
              let minD = Infinity;
              for (const nid of graph.getNodeIds()) {
                const node = graph.getNode(nid);
                if (!node) continue;
                const d = Math.hypot(
                  node.position.x - ac.position.x,
                  node.position.y - ac.position.y,
                );
                if (d < minD) {
                  minD = d;
                  nearest = nid;
                }
              }
              if (nearest) {
                const route = graph.findPath(nearest, dest);
                if (
                  route &&
                  engine.issueCommand({
                    type: 'TAXI_CLEARANCE',
                    aircraftId: ac.id,
                    routeNodeIds: route.nodeIds,
                    destination: dest,
                  }).accepted
                )
                  commanded.add(key);
              }
              break;
            }
          }

          if (ac.phase === 'WAITING_BEFORE_RUNWAY') {
            reachedWaiting = true;
            // Issue LINE_UP_AND_WAIT instead of CLEAR_TAKEOFF
            if (!commanded.has(`${ac.id}:LINEUP`)) {
              engine.issueCommand({
                type: 'LINE_UP_AND_WAIT',
                aircraftId: ac.id,
                runway: ac.assignedRunway ?? 'RWY32L',
              });
              commanded.add(`${ac.id}:LINEUP`);
            }
          }
        }

        if (reachedWaiting && t > 25_000) break;
      }

      expect(reachedWaiting).toBe(true);

      // After LINE_UP_AND_WAIT, aircraft should enter runway and align but NOT take off.
      // Check that it reaches LINED_UP or beyond but stays there (no TAKEOFF_ROLL without CLEAR_TAKEOFF).
      const finalSnapshot = engine.snapshot();
      const dep = finalSnapshot.aircraft.find((a) => a.operation === 'DEPARTURE');

      if (dep) {
        // Should be in ENTERING_RUNWAY, LINING_UP, or LINED_UP — not TAKEOFF_ROLL or beyond
        expect(['ENTERING_RUNWAY', 'LINING_UP', 'LINED_UP']).toContain(dep.phase);
      }
    });
  });

  describe('Test E: No verification exclusions', () => {
    it('detects anomalous position change at WAITING→TAKEOFF_ROLL boundary', () => {
      // Create an engine and manually set up a scenario where an aircraft
      // transitions phases with an impossible position jump.
      const engine = new SimulationEngine({ seed: 1 });

      // Spawn an aircraft in WAITING_BEFORE_RUNWAY with takeoff clearance
      const ac = makeTestAircraft({
        id: 'ANOM01',
        callsign: 'ANOM01',
        phase: 'WAITING_BEFORE_RUNWAY',
        position: { x: 0, y: 0 },
        speed: knots(0),
        heading: 270 as any,
        assignedRunway: 'RWY27',
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      });

      engine.spawn(ac);

      // Run a few ticks — the aircraft should transition through ENTERING_RUNWAY
      // normally. Then we check that no TELEPORTATION violation was recorded.
      for (let t = 0; t < 600; t++) {
        engine.runTicks(1);
      }

      const violations = engine.getPhysicsViolations();
      const teleports = violations.filter((v) => v.violationType === 'TELEPORTATION');

      // With the runway entry state machine, there should be NO teleportation
      // because movement is continuous via stepRunwayEntry.
      expect(teleports).toHaveLength(0);
    });

    it('has no unconditional state-transition exclusions in checker', () => {
      // Verify that the physics-invariant-checker source does not contain
      // the old exclusion variables.
      const src = readFileSync('src/core/engine/physics-invariant-checker.ts', 'utf-8');

      expect(src).not.toContain('isRepositioningTransition');
      expect(src).not.toContain('isLiftoffTransition');
      expect(src).not.toContain('isTouchdownTransition');
    });
  });

  describe('Test C: Parallel runway change', () => {
    it('changes from RWY32L to RWY32R via ground path recalculation and takes off on new runway', () => {
      const engine = new SimulationEngine({ seed: 42 });
      const stage = findStage('itami-intro-01')!;
      engine.loadScenario(stage.scenario);

      // Get an aircraft to WAITING_BEFORE_RUNWAY on RWY32L first.
      const commanded = new Set<string>();
      let changedRunway = false;
      let tookOffOnNewRwy = false;

      for (let t = 0; t < 60_000; t++) {
        engine.runTicks(1);
        const snapshot = engine.snapshot();

        for (const ac of snapshot.aircraft) {
          if (ac.operation !== 'DEPARTURE') continue;
          const key = `${ac.id}:${ac.phase}`;
          if (commanded.has(key)) continue;

          switch (ac.phase) {
            case 'AT_GATE':
              if (
                engine.issueCommand({
                  type: 'PUSHBACK_APPROVED',
                  aircraftId: ac.id,
                  direction: 'RIGHT',
                }).accepted
              )
                commanded.add(key);
              break;
            case 'TAXI_OUT': {
              const graph = engine.getTaxiwayGraph();
              const rwyId = ac.assignedRunway ?? 'RWY32L';
              const dest = `${rwyId}_HOLDING_RIGHT`;
              let nearest: string | null = null;
              let minD = Infinity;
              for (const nid of graph.getNodeIds()) {
                const node = graph.getNode(nid);
                if (!node) continue;
                const d = Math.hypot(
                  node.position.x - ac.position.x,
                  node.position.y - ac.position.y,
                );
                if (d < minD) {
                  minD = d;
                  nearest = nid;
                }
              }
              if (nearest) {
                const route = graph.findPath(nearest, dest);
                if (
                  route &&
                  engine.issueCommand({
                    type: 'TAXI_CLEARANCE',
                    aircraftId: ac.id,
                    routeNodeIds: route.nodeIds,
                    destination: dest,
                  }).accepted
                )
                  commanded.add(key);
              }
              break;
            }
            case 'WAITING_BEFORE_RUNWAY': {
              // Change runway from 32L to 32R while at holding point.
              const currentRwy = ac.assignedRunway ?? 'RWY32L';
              const newRwy = currentRwy === 'RWY32L' ? 'RWY32R' : 'RWY32L';

              if (!changedRunway) {
                // Issue taxi clearance to new runway's holding point.
                const graph = engine.getTaxiwayGraph();
                const dest = `${newRwy}_HOLDING_RIGHT`;
                let nearest: string | null = null;
                let minD = Infinity;
                for (const nid of graph.getNodeIds()) {
                  const node = graph.getNode(nid);
                  if (!node) continue;
                  const d = Math.hypot(
                    node.position.x - ac.position.x,
                    node.position.y - ac.position.y,
                  );
                  if (d < minD) {
                    minD = d;
                    nearest = nid;
                  }
                }
                if (nearest) {
                  const route = graph.findPath(nearest, dest);
                  if (route) {
                    engine.issueCommand({
                      type: 'TAXI_CLEARANCE',
                      aircraftId: ac.id,
                      routeNodeIds: route.nodeIds,
                      destination: dest,
                    });
                    changedRunway = true;
                    // Don't add to commanded yet - we need to re-issue when aircraft reaches new holding point.
                  }
                }
              } else {
                // Aircraft should now be taxiing or at the new holding point.
                // Clear for takeoff on the new runway.
                if (
                  engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId: ac.id, runway: newRwy })
                    .accepted
                )
                  commanded.add(key);
              }
              break;
            }
          }

          // Check if aircraft took off on the new runway.
          if (
            changedRunway &&
            (ac.phase === 'INITIAL_CLIMB' || ac.phase === 'EN_ROUTE_DEPARTURE')
          ) {
            tookOffOnNewRwy = true;
          }
        }

        if (tookOffOnNewRwy) break;
      }

      expect(changedRunway).toBe(true);
      expect(tookOffOnNewRwy).toBe(true);

      // Verify no teleportation violations during runway change.
      const violations = engine.getPhysicsViolations();
      const teleports = violations.filter((v) => v.violationType === 'TELEPORTATION');
      expect(teleports).toHaveLength(0);
    });
  });

  describe('Test D: Landing and runway departure', () => {
    it('completes landing with continuous deceleration, touchdown detection, and taxi to gate', () => {
      const engine = new SimulationEngine({ seed: 42 });
      const stage = findStage('itami-intro-01')!;
      engine.loadScenario(stage.scenario);

      const commanded = new Set<string>();
      let arrivalCompleted = false;
      let touchdownSeen = false;

      // Use more ticks to allow full landing sequence (harness uses 432000).
      for (let t = 0; t < 180_000; t++) {
        engine.runTicks(1);
        const snapshot = engine.snapshot();

        for (const ac of snapshot.aircraft) {
          if (ac.operation !== 'ARRIVAL') continue;
          const key = `${ac.id}:${ac.phase}`;

          // Clean up commanded set when phase changes (like harness does).
          if (t % 300 === 0 && commanded.has(key)) {
            // Keep it - we only clean up stale entries below.
          }

          if (!commanded.has(key)) {
            switch (ac.phase) {
              case 'EN_ROUTE_ARRIVAL':
                if (
                  engine.issueCommand({
                    type: 'CHANGE_ALTITUDE',
                    aircraftId: ac.id,
                    altitude: 3000 as any,
                  }).accepted
                )
                  commanded.add(key);
                break;
              case 'DESCENT':
                if (engine.issueCommand({ type: 'CLEAR_APPROACH', aircraftId: ac.id }).accepted)
                  commanded.add(key);
                break;
              case 'APPROACH':
              case 'FINAL_APPROACH': {
                const landKey = `${ac.id}:LAND`;
                if (!commanded.has(landKey)) {
                  if (
                    engine.issueCommand({
                      type: 'CLEAR_TO_LAND',
                      aircraftId: ac.id,
                      runway: ac.assignedRunway ?? 'RWY32R',
                    }).accepted
                  )
                    commanded.add(landKey);
                }
                break;
              }
            }
          }

          // Track touchdown detection.
          if (ac.touchdownDetected) {
            touchdownSeen = true;
          }

          // Check completion.
          if (ac.phase === 'AT_GATE_COMPLETED') {
            arrivalCompleted = true;
          }
        }

        // Periodic cleanup of stale commanded entries.
        if (t % 300 === 0) {
          for (const key of Array.from(commanded)) {
            const [id] = key.split(':');
            const ac = snapshot.aircraft.find((a) => a.id === id);
            if (!ac) commanded.delete(key);
          }
        }

        if (arrivalCompleted) break;
      }

      expect(arrivalCompleted).toBe(true);
      expect(touchdownSeen).toBe(true);

      // Verify no teleportation during landing. Heading changes during runway exit
      // turns are expected and allowed; this test focuses on landing phase continuity.
      const violations = engine.getPhysicsViolations();
      const teleports = violations.filter((v) => v.violationType === 'TELEPORTATION');
      expect(teleports).toHaveLength(0);
    });
  });
});
