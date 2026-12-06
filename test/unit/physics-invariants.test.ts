/**
 * Physics invariant tests: verify that each simulation step respects physical limits.
 *
 * These tests run the simulation for a bounded number of ticks and check after every
 * tick that no aircraft violates fundamental physics constraints. Any violation is
 * a bug in the flight model, approach guidance, or phase transition logic.
 */
import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';
import itamiIntroRaw from '../../src/core/scenario/definitions/itami-intro-01.json';

/** Maximum allowed position change per tick in metres (generous: 10m at ~360kt). */
const MAX_POSITION_CHANGE_M = 12;

/** Maximum allowed altitude change per tick in feet (generous: 3000fpm / 60 = 50ft). */
const MAX_ALTITUDE_CHANGE_FT = 60;

/** Maximum allowed heading change per tick in degrees (standard rate = 3°/s, so 3°/tick at 60Hz is generous). */
const MAX_HEADING_CHANGE_DEG = 5;

/** Maximum allowed speed change per tick in knots (generous: 20kt/s acceleration). */
const MAX_SPEED_CHANGE_KT = 1;

describe('physics invariants', () => {
  it('no aircraft teleports, exceeds speed/alt/heading limits over 3000 ticks', () => {
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(parseScenario(itamiIntroRaw));

    // Run enough ticks to spawn and fly several aircraft.
    const maxTicks = 180_000; // 3000 seconds
    const prevStates = new Map<
      string,
      { x: number; y: number; alt: number; hdg: number; spd: number }
    >();

    for (let t = 0; t < maxTicks; t++) {
      engine.runTicks(1);

      const snapshot = engine.snapshot();
      for (const ac of snapshot.aircraft) {
        const prev = prevStates.get(ac.id);
        if (prev !== undefined) {
          // Position change check (no teleportation)
          const posChange = Math.hypot(ac.position.x - prev.x, ac.position.y - prev.y);
          expect(
            posChange,
            `Aircraft ${ac.id} moved ${posChange.toFixed(1)}m in one tick at T+${t}`,
          ).toBeLessThan(MAX_POSITION_CHANGE_M);

          // Altitude change check
          const altChange = Math.abs(ac.altitude - prev.alt);
          expect(
            altChange,
            `Aircraft ${ac.id} altitude changed ${altChange.toFixed(0)}ft in one tick at T+${t}`,
          ).toBeLessThanOrEqual(MAX_ALTITUDE_CHANGE_FT);

          // Heading change check (handle wrap-around)
          let hdgDiff = Math.abs(ac.heading - prev.hdg);
          if (hdgDiff > 180) hdgDiff = 360 - hdgDiff;
          expect(
            hdgDiff,
            `Aircraft ${ac.id} heading changed ${hdgDiff.toFixed(1)}° in one tick at T+${t}`,
          ).toBeLessThanOrEqual(MAX_HEADING_CHANGE_DEG);

          // Speed change check
          const spdChange = Math.abs(ac.speed - prev.spd);
          expect(
            spdChange,
            `Aircraft ${ac.id} speed changed ${spdChange.toFixed(1)}kt in one tick at T+${t}`,
          ).toBeLessThanOrEqual(MAX_SPEED_CHANGE_KT);
        }

        // NaN / Infinity checks
        expect(Number.isFinite(ac.position.x), `${ac.id} position.x is not finite`).toBe(true);
        expect(Number.isFinite(ac.position.y), `${ac.id} position.y is not finite`).toBe(true);
        expect(Number.isFinite(ac.altitude), `${ac.id} altitude is not finite`).toBe(true);
        expect(Number.isFinite(ac.heading), `${ac.id} heading is not finite`).toBe(true);
        expect(Number.isFinite(ac.speed), `${ac.id} speed is not finite`).toBe(true);

        prevStates.set(ac.id, {
          x: ac.position.x,
          y: ac.position.y,
          alt: ac.altitude,
          hdg: ac.heading,
          spd: ac.speed,
        });
      }

      // Early exit if all aircraft are done
      const active = snapshot.aircraft.filter(
        (a) => a.phase !== 'AT_GATE_COMPLETED' && a.phase !== 'EXITED_AIRSPACE',
      );
      if (active.length === 0 && t > 3600) break;
    }
  });

  it('ground aircraft do not rise above field elevation', () => {
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(parseScenario(itamiIntroRaw));

    for (let t = 0; t < 60_000; t++) {
      engine.runTicks(1);

      const snapshot = engine.snapshot();
      for (const ac of snapshot.aircraft) {
        if (
          ac.phase === 'AT_GATE' ||
          ac.phase === 'PUSHBACK' ||
          ac.phase === 'TAXI_OUT' ||
          ac.phase === 'WAITING_BEFORE_RUNWAY' ||
          ac.phase === 'LANDING_ROLL' ||
          ac.phase === 'TAXI_IN' ||
          ac.phase === 'AT_GATE_COMPLETED'
        ) {
          // Ground phases: altitude should be at or near field elevation (~50ft MSL for Itami)
          expect(
            ac.altitude,
            `Ground aircraft ${ac.id} at ${Math.round(ac.altitude)}ft in phase ${ac.phase}`,
          ).toBeLessThan(200);
        }
      }
    }
  });

  it('aircraft do not stop unnaturally in mid-air', () => {
    const engine = new SimulationEngine({ seed: 42 });
    engine.loadScenario(parseScenario(itamiIntroRaw));

    for (let t = 0; t < 60_000; t++) {
      engine.runTicks(1);

      const snapshot = engine.snapshot();
      for (const ac of snapshot.aircraft) {
        // In flight phases, speed should never be zero (unless just touched down)
        if (
          ac.phase === 'INITIAL_CLIMB' ||
          ac.phase === 'EN_ROUTE_DEPARTURE' ||
          ac.phase === 'EN_ROUTE_ARRIVAL' ||
          ac.phase === 'DESCENT' ||
          ac.phase === 'APPROACH' ||
          ac.phase === 'FINAL_APPROACH'
        ) {
          expect(
            ac.speed,
            `In-flight aircraft ${ac.id} has speed ${ac.speed}kt in phase ${ac.phase}`,
          ).toBeGreaterThan(0);
        }
      }
    }
  });
});
