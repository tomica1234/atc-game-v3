import { describe, it, expect } from 'vitest';
import { findStage, STAGE_CATALOGUE } from '../../src/core/scenario/catalogue';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';

describe('Itami introduction stage', () => {
  it('is present in the catalogue with the right airport', () => {
    const stage = findStage('itami-intro-01');
    expect(stage).toBeDefined();
    expect(stage!.scenario.airportId).toBe('RJOO');
    expect(stage!.scenario.activeRunways).toEqual(['RWY32L', 'RWY32R']);
  });

  it('the departure rush stage is present with the right shape', () => {
    const stage = findStage('itami-departure-rush-01');
    expect(stage).toBeDefined();
    expect(stage!.scenario.airportId).toBe('RJOO');

    const departures = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'DEPARTURE',
    );
    const arrivals = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'ARRIVAL',
    );

    expect(departures.length).toBeGreaterThanOrEqual(6);
    expect(arrivals.length).toBeGreaterThanOrEqual(2);
  });

  it('the arrival rush stage is present with the right shape', () => {
    const stage = findStage('itami-arrival-rush-01');
    expect(stage).toBeDefined();
    expect(stage!.scenario.airportId).toBe('RJOO');

    const arrivals = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'ARRIVAL',
    );
    const departures = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'DEPARTURE',
    );

    expect(arrivals.length).toBeGreaterThanOrEqual(5);
    expect(departures.length).toBeGreaterThanOrEqual(3);
  });

  it('the integrated stage is present with the right shape', () => {
    const stage = findStage('itami-integrated-01');
    expect(stage).toBeDefined();
    expect(stage!.scenario.airportId).toBe('RJOO');

    const arrivals = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'ARRIVAL',
    );
    const departures = stage!.scenario.aircraftSchedule.filter(
      (entry) => entry.operation === 'DEPARTURE',
    );

    expect(arrivals.length).toBeGreaterThanOrEqual(4);
    expect(departures.length).toBeGreaterThanOrEqual(4);
  });

  it('every catalogue stage parses and names a registered airport', () => {
    for (const stage of STAGE_CATALOGUE) {
      expect(stage.scenario.id).toBe(stage.id);
      // The registry falls back for unknown ids; assert the id is actually known.
      expect(['FAKE', 'RJOO']).toContain(stage.scenario.airportId);
    }
  });

  it('runs an engine end-to-end at Itami without crashing', () => {
    const stage = findStage('itami-intro-01')!;
    const engine = new SimulationEngine({ seed: 11 });
    engine.loadScenario(stage.scenario);

    expect(engine.getAirport().icaoCode).toBe('RJOO');

    // Run the whole scenario window at high speed.
    for (let i = 0; i < 400; i += 1) {
      engine.advanceRealTime(1);
    }

    const aircraft = engine.getAircraftManager().getAll();
    expect(aircraft.length).toBeGreaterThan(0);

    // No aircraft should have vanished or produced NaN coordinates.
    for (const a of aircraft) {
      expect(Number.isFinite(a.position.x)).toBe(true);
      expect(Number.isFinite(a.position.y)).toBe(true);
    }
  });
});
