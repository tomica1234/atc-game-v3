/**
 * Integration tests for the wiring between the engine, radio system and aircraft state.
 *
 * These cover three defects that unit tests could not see because each layer worked in isolation: a
 * flag that was declared but never set, a pending request that was never resolved, and phraseology
 * that leaked an internal node identifier into spoken text.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine } from '../../src/core/engine/simulation-engine';
import { parseScenario } from '../../src/core/scenario/scenario-schema';
import tutorialRaw from '../../src/core/scenario/definitions/tutorial-01.json';
import { FIXED_DT, MAX_FRAME_TIME, TICKS_PER_SECOND } from '../../src/core/clock/constants';
import { altitudeMSL } from '../../src/core/units/altitude';
import type { AircraftState } from '../../src/core/domain/aircraft-types';

const ticksFor = (seconds: number): number => Math.round(seconds * TICKS_PER_SECOND);

function makeEngine(): SimulationEngine {
  const engine = new SimulationEngine({ seed: 42 });
  engine.loadScenario(parseScenario(tutorialRaw));
  return engine;
}

describe('pending request flag', () => {
  it('is false before any pilot has asked for anything', () => {
    const engine = makeEngine();
    engine.runTicks(ticksFor(320));

    const jal = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.callsign === 'JAL123');
    expect(jal).toBeDefined();

    // JAL123 spawns at t=300 and sits at the gate. Once it has asked, the flag must be true; before
    // that tick it is false. The field existed on AircraftState but was hardcoded false forever, so no
    // UI could ever show that a pilot was waiting.
    const radio = engine.getRadioSystem();
    const waiting = radio.pendingRequestsList.length > 0;

    expect(jal?.hasPendingRequest).toBe(waiting);
  });

  it('becomes true once the aircraft is waiting on a decision', () => {
    const engine = makeEngine();

    // Run until JAL123 has spawned and asked for pushback.
    let found = false;
    for (let i = 0; i < ticksFor(400) && !found; i++) {
      engine.step();
      const jal = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'JAL123');

      if (jal !== undefined && jal.hasPendingRequest) found = true;
    }

    expect(found).toBe(true);
  });

  it('clears once the controller answers', () => {
    const engine = makeEngine();

    // Wait for the request.
    for (let i = 0; i < ticksFor(400); i++) {
      engine.step();
      const jal = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'JAL123');
      if (jal?.hasPendingRequest) break;
    }

    const jal = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.callsign === 'JAL123');
    expect(jal).toBeDefined();

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: jal!.id, direction: 'RIGHT' });

    // Let the change land.
    engine.runTicks(ticksFor(5));

    const after = engine.getAircraftManager().get(jal!.id);
    expect(after?.hasPendingRequest).toBe(false);

    // The radio system must also have dropped it, or the pilot asks again on the next retry window.
    expect(engine.getRadioSystem().pendingRequestsList.map((r) => r.aircraftId)).not.toContain(
      jal!.id,
    );
  });
});

describe('pilot requests do not repeat indefinitely', () => {
  it('stops re-asking for pushback after the request is answered', () => {
    const engine = makeEngine();

    // Wait for the first request.
    let firstRequestAt = -1;
    for (let i = 0; i < ticksFor(400); i++) {
      engine.step();

      if (firstRequestAt < 0 && engine.getRadioSystem().pendingRequestsList.length > 0) {
        firstRequestAt = Number(engine.getCurrentTime());
      }
    }

    const jal = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.callsign === 'JAL123');
    expect(jal).toBeDefined();
    expect(firstRequestAt).toBeGreaterThanOrEqual(0);

    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: jal!.id, direction: 'RIGHT' });
    engine.runTicks(ticksFor(5));

    // Run well past the retry window. An unanswered request repeats every REQUEST_RETRY_SECONDS; an
    // answered one must not repeat at all.
    const before = countPushbackRequests(engine);
    engine.runTicks(ticksFor(200));
    const after = countPushbackRequests(engine);

    expect(after).toBe(before);
  });
});

/** Count pushback requests currently outstanding, for the repeat check above. */
function countPushbackRequests(engine: SimulationEngine): number {
  return engine
    .getRadioSystem()
    .pendingRequestsList.filter((request) => request.kind === 'PUSHBACK').length;
}

describe('taxi phraseology', () => {
  it('names the holding point without leaking a node identifier', () => {
    const engine = makeEngine();

    // Push the aircraft out and taxi it, then read the phrase that went on the air.
    for (let i = 0; i < ticksFor(400); i++) {
      engine.step();
      const jal = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'JAL123');
      if (jal?.hasPendingRequest) break;
    }

    const jal = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.callsign === 'JAL123')!;
    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: jal.id, direction: 'RIGHT' });
    engine.runTicks(ticksFor(60));

    const taxiing = engine.getAircraftManager().get(jal.id);
    expect(taxiing).toBeDefined();

    // Issue a taxi clearance and inspect the phrase.
    const graph = engine.getTaxiwayGraph();
    const origin = graph.findNearestNode(taxiing!.position);
    expect(origin).not.toBeNull();

    // The route must come from the graph. A hand-assembled list of plausible-looking node ids is not
    // necessarily connected, and the validator rejects it — which would leave nothing to assert on and
    // make this test pass without testing anything.
    const route = graph.findPath(origin!, 'RWY27_HOLDING_RIGHT');
    expect(route).not.toBeNull();

    const before = engine.getRadioSystem().messageLog.length;

    const result = engine.issueCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: jal.id,
      routeNodeIds: [...route!.nodeIds],
      destination: 'RWY27_HOLDING_RIGHT',
    });

    expect(result.accepted).toBe(true);

    engine.runTicks(ticksFor(5));

    const log = engine.getRadioSystem().messageLog;
    const newMessages = log.slice(before).map((entry) => entry.message.text);

    // Guard against a vacuous pass: if nothing was said, the assertions below prove nothing.
    expect(newMessages.length).toBeGreaterThan(0);

    // The raw node id must never reach the air: it is an internal identifier, not something a pilot
    // would hear, and its presence means the lookup that should have named it failed.
    for (const text of newMessages) {
      expect(text).not.toContain('_HOLDING');
      expect(text).not.toContain('RWY27_');
      expect(text).toContain('two seven');
    }
  });

  it('does not tell a departing aircraft to taxi via its own stand', () => {
    const engine = makeEngine();

    for (let i = 0; i < ticksFor(400); i++) {
      engine.step();
      const jal = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'JAL123');
      if (jal?.hasPendingRequest) break;
    }

    const jal = engine
      .getAircraftManager()
      .getAll()
      .find((a) => a.callsign === 'JAL123')!;
    engine.issueCommand({ type: 'PUSHBACK_APPROVED', aircraftId: jal.id, direction: 'RIGHT' });
    engine.runTicks(ticksFor(60));

    const taxiing = engine.getAircraftManager().get(jal.id)!;
    const graph = engine.getTaxiwayGraph();
    const origin = graph.findNearestNode(taxiing.position)!;

    const route = graph.findPath(origin, 'RWY27_HOLDING_RIGHT');
    expect(route).not.toBeNull();
    expect(route!.nodeIds.length).toBeGreaterThan(2);

    const before = engine.getRadioSystem().messageLog.length;

    const result = engine.issueCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: jal.id,
      routeNodeIds: [...route!.nodeIds],
      destination: 'RWY27_HOLDING_RIGHT',
    });

    expect(result.accepted).toBe(true);
    engine.runTicks(ticksFor(5));

    const newMessages = engine
      .getRadioSystem()
      .messageLog.slice(before)
      .map((entry) => entry.message.text);

    // Guard against a vacuous pass.
    expect(newMessages.length).toBeGreaterThan(0);

    for (const text of newMessages) {
      // The first node is the stand the aircraft is leaving; naming it inside "via" reads as an
      // instruction to go back there.
      expect(text).not.toMatch(/via gate/i);
    }
  });
});

describe('fixed timestep under real-time driving', () => {
  it('rejects a negative frame delta rather than running backwards', () => {
    const engine = makeEngine();

    // The UI once seeded its frame clock from performance.now() while requestAnimationFrame supplies a
    // timestamp from navigation start, making the first delta negative. The loop threw and the game
    // died on frame one with nothing ever spawning.
    expect(() => engine.advanceRealTime(-0.002)).toThrow(RangeError);
  });

  it('clamps an over-long frame rather than fast-forwarding the simulation', () => {
    const engine = makeEngine();

    // A backgrounded tab can hand back many seconds at once. The loop clamps to MAX_FRAME_TIME so the
    // simulation cannot jump ahead by a huge amount in a single frame; asking for one second therefore
    // yields the clamped count, not 60 ticks.
    const schedule = engine.advanceRealTime(1.0);

    expect(schedule.tickCount).toBe(Math.round(MAX_FRAME_TIME / FIXED_DT));
    expect(schedule.tickCount).toBeLessThan(Math.round(1 / FIXED_DT));
  });
});

describe('arrival lands end to end', () => {
  it('takes an arrival from en route to its gate with the clearances in order', () => {
    const engine = makeEngine();

    const phases: string[] = [];
    let lastPhase = '';
    let altitudeIssued = false;
    let landingIssued = false;

    // Run up to 45 simulated minutes. The arrival spawns at t=600 and needs roughly 17 more minutes
    // to descend, land and taxi in.
    for (let i = 0; i < 45 * 60 * TICKS_PER_SECOND; i++) {
      engine.step();

      const ana = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'ANA456');

      if (!ana) continue;

      if (ana.phase !== lastPhase) {
        phases.push(ana.phase);
        lastPhase = ana.phase;
      }

      // The order matters and is the thing under test: an arrival cannot be cleared to land until it
      // is in DESCENT, and it only enters DESCENT once an altitude has been assigned.
      if (!altitudeIssued && ana.phase === 'EN_ROUTE_ARRIVAL') {
        const result = engine.issueCommand({
          type: 'CHANGE_ALTITUDE',
          aircraftId: ana.id,
          altitude: altitudeMSL(3000),
        });

        expect(result.accepted).toBe(true);
        altitudeIssued = true;
      }

      // Issue approach clearance first (separate from landing clearance per spec).
      if (!landingIssued && ana.phase === 'DESCENT') {
        const approachResult = engine.issueCommand({
          type: 'CLEAR_APPROACH',
          aircraftId: ana.id,
        });
        expect(approachResult.accepted).toBe(true);
      }

      // Then issue landing clearance once in APPROACH or later.
      if (!landingIssued && (ana.phase === 'APPROACH' || ana.phase === 'FINAL_APPROACH')) {
        const result = engine.issueCommand({
          type: 'CLEAR_TO_LAND',
          aircraftId: ana.id,
          runway: 'RWY27',
        });

        expect(result.accepted).toBe(true);
        landingIssued = true;
      }

      if (ana.phase === 'AT_GATE_COMPLETED' || ana.phase === 'CRASHED') break;
    }

    // Every phase of the arrival, in order. A missing entry means the aircraft stalled somewhere.
    expect(phases).toEqual([
      'EN_ROUTE_ARRIVAL',
      'DESCENT',
      'APPROACH',
      'FINAL_APPROACH',
      'TOUCHDOWN',
      'LANDING_ROLL',
      'TAXI_IN',
      'AT_GATE_COMPLETED',
    ]);
  }, 300_000);

  it('rejects a landing clearance issued before descent begins', () => {
    const engine = makeEngine();

    // Wait for the arrival to spawn.
    let ana: AircraftState | undefined;
    for (let i = 0; i < 700 * TICKS_PER_SECOND; i++) {
      engine.step();
      ana = engine
        .getAircraftManager()
        .getAll()
        .find((a) => a.callsign === 'ANA456');
      if (ana) break;
    }

    expect(ana).toBeDefined();
    expect(ana?.phase).toBe('EN_ROUTE_ARRIVAL');

    // This is the rejection the UI used to walk the player into by offering the button too early.
    const result = engine.issueCommand({
      type: 'CLEAR_TO_LAND',
      aircraftId: ana!.id,
      runway: 'RWY27',
    });

    expect(result.accepted).toBe(false);
  }, 300_000);
});
