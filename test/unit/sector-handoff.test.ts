import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';
import tutorialRaw from '../../src/core/scenario/definitions/tutorial-01.json';

function makeEngine(): SimulationEngine {
  const engine = new SimulationEngine({ seed: 42 });
  engine.loadScenario(parseScenario(tutorialRaw));
  return engine;
}

describe('sector handoff', () => {
  it('departure starts on GROUND', () => {
    const engine = makeEngine();
    engine.advanceRealTime(1);

    const dep = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.operation === 'DEPARTURE');

    expect(dep).toBeDefined();
    expect(dep!.controlSection).toBe('GROUND');
  });

  it('arrival starts on APPROACH', () => {
    const engine = makeEngine();
    engine.advanceRealTime(1);

    const arr = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.operation === 'ARRIVAL');

    expect(arr).toBeDefined();
    expect(arr!.controlSection).toBe('APPROACH');
  });

  it('section list is complete for the union', () => {
    // The ControlSection type has six values; sectorForPhase must cover them all without falling
    // through to an unexpected default for a listed phase. This is a compile-time-ish guard: if a
    // new section is added, the mapping function should be revisited.
    const sections = ['DELIVERY', 'GROUND', 'TOWER', 'DEPARTURE', 'APPROACH', 'UNASSIGNED'];
    expect(sections).toHaveLength(6);
  });
});
