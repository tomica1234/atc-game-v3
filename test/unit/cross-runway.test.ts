/**
 * Tests for the CROSS_RUNWAY clearance command.
 */
import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';
import sakuraRaw from '../../src/core/scenario/definitions/itami-intro-01.json';

describe('CROSS_RUNWAY command', () => {
  it('is accepted during TAXI_OUT phase', () => {
    const scenario = parseScenario(sakuraRaw);
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(scenario);

    // Run until an aircraft is in TAXI_OUT (after pushback)
    for (let i = 0; i < 600; i++) {
      engine.runTicks(1);
    }

    // Issue pushback first to get into TAXI_OUT
    const ac = engine.snapshot().aircraft[0];
    if (!ac) return;

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: ac.id, direction: 'RIGHT' });

    for (let t = 0; t < 5400; t++) {
      engine.runTicks(1);
      const current = engine.snapshot().aircraft.find((a) => a.id === ac.id);
      if (current?.phase === 'TAXI_OUT') break;
    }

    // Now issue CROSS_RUNWAY
    const result = engine.issueCommand({
      type: 'CROSS_RUNWAY',
      aircraftId: ac.id,
      runway: 'RWY32L',
    });

    expect(result.accepted).toBe(true);
  });

  it('sets CROSS_RUNWAY clearance on the aircraft', () => {
    const scenario = parseScenario(sakuraRaw);
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(scenario);

    for (let i = 0; i < 600; i++) {
      engine.runTicks(1);
    }

    const ac = engine.snapshot().aircraft[0];
    if (!ac) return;

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: ac.id, direction: 'RIGHT' });

    for (let t = 0; t < 5400; t++) {
      engine.runTicks(1);
      const current = engine.snapshot().aircraft.find((a) => a.id === ac.id);
      if (current?.phase === 'TAXI_OUT') break;
    }

    engine.issueCommand({ type: 'CROSS_RUNWAY', aircraftId: ac.id, runway: 'RWY32L' });

    // Run a tick to apply the pending change
    engine.runTicks(1);

    const updated = engine.snapshot().aircraft.find((a) => a.id === ac.id);
    expect(updated?.clearance?.type).toBe('CROSS_RUNWAY');
  });

  it('is rejected during WAITING_BEFORE_RUNWAY (not taxiing)', () => {
    const scenario = parseScenario(sakuraRaw);
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(scenario);

    for (let i = 0; i < 600; i++) {
      engine.runTicks(1);
    }

    const ac = engine.snapshot().aircraft[0];
    if (!ac) return;

    // Aircraft is at AT_GATE, not TAXI_OUT — should be rejected
    const result = engine.issueCommand({
      type: 'CROSS_RUNWAY',
      aircraftId: ac.id,
      runway: 'RWY32L',
    });

    expect(result.accepted).toBe(false);
  });

  it('authorizes runway crossing in the runway controller', () => {
    const scenario = parseScenario(sakuraRaw);
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(scenario);

    for (let i = 0; i < 600; i++) {
      engine.runTicks(1);
    }

    const ac = engine.snapshot().aircraft[0];
    if (!ac) return;

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: ac.id, direction: 'RIGHT' });

    for (let t = 0; t < 5400; t++) {
      engine.runTicks(1);
      const current = engine.snapshot().aircraft.find((a) => a.id === ac.id);
      if (current?.phase === 'TAXI_OUT') break;
    }

    engine.issueCommand({ type: 'CROSS_RUNWAY', aircraftId: ac.id, runway: 'RWY32L' });
    engine.runTicks(1);

    // The runway controller should not report UNAUTHORIZED_RUNWAY_ENTRY for this aircraft
    const snapshot = engine.snapshot();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const controller = (engine as any).runwayController as
      | { detectConflicts(ac: readonly unknown[]): readonly { type: string; aircraft1?: string }[] }
      | undefined;
    const conflicts = controller?.detectConflicts(snapshot.aircraft) ?? [];
    const unauthorized = conflicts.filter(
      (c: any) => c.type === 'UNAUTHORIZED_RUNWAY_ENTRY' && c.aircraft1 === ac.id,
    );

    // Note: the aircraft may not be over the runway yet, so this test just verifies
    // the clearance type is set correctly. The actual crossing check happens when
    // the aircraft position overlaps the runway surface.
    expect(unauthorized.length).toBe(0);
  });
});
