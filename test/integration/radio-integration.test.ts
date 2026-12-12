/**
 * Integration tests for the radio system through the SimulationEngine.
 *
 * These verify the radio layer is wired into the tick pipeline and that its behaviour
 * is deterministic — a radio system whose traffic varied between identical runs would
 * make replays unverifiable.
 */

import { describe, it, expect } from 'vitest';
import { SimulationEngine, type SimulationEvent } from '../../src/core/engine/simulation-engine';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Build an aircraft for engine tests. */
/** Ticks needed to cover `seconds` of simulation time at the engine's 60 Hz rate. */
function ticksFor(seconds: number): number {
  return Math.ceil(seconds * 60);
}

function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'JAL123',
    type: 'A320',
    position: position(-1000, 400),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(90),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'AT_GATE',
    controlSection: 'GROUND',
    clearance: null,
    assignedRunway: 'RWY27',
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    operation: 'DEPARTURE',
    approachCleared: false,
    stabilisedOnFinal: false,
    assignedGate: null,
    departureAirport: 'FAKE',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(3600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

/** Collect every event an engine emits. */
function collectEvents(engine: SimulationEngine): SimulationEvent[] {
  const events: SimulationEvent[] = [];
  engine.subscribe((event) => events.push(event));
  return events;
}

describe('radio integration: engine wiring', () => {
  it('exposes a radio system', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getRadioSystem()).toBeDefined();
  });

  it('starts with an empty message log', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getRadioSystem().messageLog).toEqual([]);
  });

  it('uses the published station names for position callsigns', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const positions = engine.getRadioSystem().positionCallsigns;

    expect(positions.tower).toBe(SAKURA_AIRPORT.frequencies.tower.name);
    expect(positions.ground).toBe(SAKURA_AIRPORT.frequencies.ground.name);
  });
});

describe('radio integration: request generation during ticks', () => {
  it('generates a pushback request for an aircraft at the gate', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    const requests = events.filter((e) => e.type === 'PILOT_REQUEST');
    expect(requests.length).toBeGreaterThan(0);

    const first = requests[0];
    if (first && first.type === 'PILOT_REQUEST') {
      expect(first.request.kind).toBe('PUSHBACK');
      expect(first.request.message.text).toContain('request pushback');
    }
  });

  it('emits a matching RADIO_MESSAGE for each request', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const events = collectEvents(engine);

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    const messages = events.filter((e) => e.type === 'RADIO_MESSAGE');
    expect(messages.length).toBeGreaterThan(0);

    // Every radio message must carry text a player can read.
    for (const event of messages) {
      if (event.type !== 'RADIO_MESSAGE') continue;
      expect(event.message.text.length).toBeGreaterThan(0);
      expect(event.message.from.length).toBeGreaterThan(0);
      expect(event.message.to.length).toBeGreaterThan(0);
    }
  });

  it('does not repeat the same request every tick', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(60 * 10); // Ten seconds of simulation.

    // The retry window suppresses repeats, so a parked aircraft asks once per window
    // rather than sixty times per second.
    const log = engine.getRadioSystem().messageLog;
    const pushbackRequests = log.filter((entry) => entry.message.text.includes('pushback'));

    expect(pushbackRequests.length).toBeLessThan(10);
  });

  it('generates requests for several aircraft independently', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ id: 'AC1', callsign: 'JAL123', phase: 'AT_GATE' }));
    engine.spawn(
      makeAircraft({
        id: 'AC2',
        callsign: 'ANA456',
        phase: 'WAITING_BEFORE_RUNWAY',
        position: position(-1400, 0),
      }),
    );

    engine.runTicks(10);

    const requests = engine.getRadioSystem().pendingRequestsList;
    const callsigns = new Set(requests.map((r) => r.callsign));

    // Both aircraft should have something to say.
    expect(callsigns.size).toBeGreaterThan(1);
  });

  it('makes no request for an airborne aircraft', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(
      makeAircraft({
        phase: 'EN_ROUTE_DEPARTURE',
        position: position(0, 20000),
        altitude: altitudeMSL(5000),
        speed: knots(250),
      }),
    );

    engine.runTicks(60);

    const requests = engine.getRadioSystem().pendingRequestsList;
    expect(requests).toEqual([]);
  });
});

describe('radio integration: determinism', () => {
  it('produces identical radio traffic for the same seed', () => {
    const runOnce = (): string[] => {
      const engine = new SimulationEngine({ seed: 555 });

      engine.spawn(makeAircraft({ id: 'AC1', phase: 'AT_GATE' }));
      engine.spawn(
        makeAircraft({
          id: 'AC2',
          callsign: 'ANA456',
          phase: 'WAITING_BEFORE_RUNWAY',
          position: position(-1400, 0),
        }),
      );

      engine.runTicks(300);

      return engine.getRadioSystem().messageLog.map((entry) => entry.message.text);
    };

    expect(runOnce()).toEqual(runOnce());
  });

  it('produces identical readback timing for the same seed', () => {
    const runOnce = (): number[] => {
      const engine = new SimulationEngine({ seed: 888 });

      // An aircraft lined up on the runway will request takeoff clearance.
      engine.spawn(
        makeAircraft({
          phase: 'WAITING_BEFORE_RUNWAY',
          position: position(-1400, 0),
          speed: knots(0),
        }),
      );

      engine.runTicks(600);

      // Collect the times at which messages were logged.
      return engine.getRadioSystem().messageLog.map((entry) => entry.message.atSeconds);
    };

    expect(runOnce()).toEqual(runOnce());
  });

  it('produces identical request timestamps regardless of seed', () => {
    // Request generation is driven by aircraft state and the fixed retry window, not
    // by the RNG. Two seeds therefore produce the same request schedule — which is what
    // makes a scenario reproducible when only the traffic mix changes.
    const collect = (seed: number): string[] => {
      const engine = new SimulationEngine({ seed });

      engine.spawn(makeAircraft({ id: 'AC1', phase: 'AT_GATE' }));
      engine.runTicks(60 * 200);

      return engine.getRadioSystem().messageLog.map((entry) => entry.message.atSeconds.toString());
    };

    expect(collect(1)).toEqual(collect(2));
  });
});

describe('radio integration: readback through the engine', () => {
  it('exposes the readback simulator', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const sim = engine.getRadioSystem().getReadbackSimulator();

    expect(sim).toBeDefined();
    expect(sim.pendingCount).toBe(0);
  });

  it('registers a readback expectation when a takeoff clearance is issued', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const radio = engine.getRadioSystem();

    engine.spawn(makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY', position: position(-1400, 0) }));

    // Issue the clearance directly through the radio system.
    radio.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      engine.getRunwayController().runway('RWY27'),
      seconds(0),
    );

    expect(radio.getReadbackSimulator().isAwaitingReadback('AC1')).toBe(true);
  });

  it('accepts a correct readback', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const radio = engine.getRadioSystem();

    radio.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      engine.getRunwayController().runway('RWY27'),
      seconds(0),
    );

    const result = radio.processReadback('AC1', 'cleared for takeoff runway two seven', seconds(2));

    expect(result.correct).toBe(true);
  });

  it('clears readback state on reset', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const radio = engine.getRadioSystem();

    radio.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      engine.getRunwayController().runway('RWY27'),
      seconds(0),
    );

    engine.reset();

    expect(radio.getReadbackSimulator().pendingCount).toBe(0);
    expect(radio.messageLog).toEqual([]);
  });
});

describe('radio integration: seeded variation', () => {
  it('varies readback delay with the seed', () => {
    // Readback timing is the one part of radio traffic drawn from the RNG, so this is
    // where a seed change must be visible.
    const collectDelay = (seed: number): number => {
      const engine = new SimulationEngine({ seed });
      const radio = engine.getRadioSystem();

      const pending = radio.expectReadback(
        'AC1',
        'JAL123',
        { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        engine.getRunwayController().runway('RWY27'),
        seconds(0),
      );

      return pending?.responseDueAtSeconds ?? -1;
    };

    const delays = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      delays.add(collectDelay(seed));
    }

    // Thirty draws from a one-to-three second window must not all coincide.
    expect(delays.size).toBeGreaterThan(1);
  });

  it('keeps every seeded delay inside the documented window', () => {
    const collectDelay = (seed: number): number => {
      const engine = new SimulationEngine({ seed });

      const pending = engine
        .getRadioSystem()
        .expectReadback(
          'AC1',
          'JAL123',
          { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
          engine.getRunwayController().runway('RWY27'),
          seconds(0),
        );

      return pending?.responseDueAtSeconds ?? -1;
    };

    for (let seed = 1; seed <= 30; seed++) {
      const delay = collectDelay(seed);
      expect(delay).toBeGreaterThanOrEqual(1);
      expect(delay).toBeLessThanOrEqual(3);
    }
  });
});

describe('radio integration: message log', () => {
  it('records messages in order', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(30);

    const log = engine.getRadioSystem().messageLog;
    expect(log.length).toBeGreaterThan(0);

    // Timestamps must be non-decreasing.
    for (let i = 1; i < log.length; i++) {
      expect(log[i]!.message.atSeconds >= log[i - 1]!.message.atSeconds).toBe(true);
    }
  });

  it('gives every logged message a unique id', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ id: 'AC1', phase: 'AT_GATE' }));
    engine.spawn(
      makeAircraft({
        id: 'AC2',
        callsign: 'ANA456',
        phase: 'WAITING_BEFORE_RUNWAY',
        position: position(-1400, 0),
      }),
    );

    engine.runTicks(120);

    const ids = engine.getRadioSystem().messageLog.map((entry) => entry.message.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('marks messages unacknowledged by default', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    const log = engine.getRadioSystem().messageLog;
    expect(log.every((entry) => !entry.acknowledged)).toBe(true);
  });

  it('acknowledges a message by id', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    const log = engine.getRadioSystem().messageLog;
    const target = log[0]!;

    expect(engine.getRadioSystem().acknowledge(target.message.id)).toBe(true);
    expect(
      engine.getRadioSystem().unacknowledged.some((e) => e.message.id === target.message.id),
    ).toBe(false);
  });

  it('returns false for an unknown message id', () => {
    const engine = new SimulationEngine({ seed: 1 });
    expect(engine.getRadioSystem().acknowledge('NOPE')).toBe(false);
  });

  it('pairs a vector with its pilot readback on the same frequency', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.spawn(
      makeAircraft({ phase: 'EN_ROUTE_ARRIVAL', operation: 'ARRIVAL', controlSection: 'APPROACH' }),
    );
    const result = engine.issueCommand({
      type: 'CHANGE_SPEED',
      aircraftId: 'AC1',
      speed: knots(180),
    });
    expect(result.accepted).toBe(true);
    engine.step();
    const messages = engine.getRadioSystem().messageLog.map(({ message }) => message);
    expect(messages).toMatchObject([
      { from: 'Sakura Approach', to: 'JAL123', text: 'JAL123, maintain one eight zero knots.' },
      { from: 'JAL123', to: 'Sakura Approach', text: 'maintain one eight zero knots, JAL123.' },
    ]);
  });

  it('drains the pending queue into the log', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    // After a tick everything queued should have been delivered.
    expect(engine.getRadioSystem().pendingCount).toBe(0);
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThan(0);
  });
});

describe('radio instructions while a decision is pending', () => {
  it('continues the approach and reports a go-around at the threshold without a landing clearance', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.spawn(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        controlSection: 'APPROACH',
        operation: 'ARRIVAL',
        approachCleared: true,
        stabilisedOnFinal: true,
        clearance: { type: 'APPROACH', issuedAt: seconds(0) },
        position: position(1800, 0),
        heading: normalizeHeading(270),
        speed: knots(140),
        altitude: altitudeMSL(180),
      }),
    );
    engine.step();
    expect(engine.issueCommand({ type: 'CONTINUE_APPROACH', aircraftId: 'AC1' }).accepted).toBe(
      true,
    );
    engine.step();
    expect(engine.getAircraftManager().get('AC1')).toMatchObject({
      phase: 'FINAL_APPROACH',
      clearance: { type: 'APPROACH' },
      awaitingLandingClearance: true,
      hasPendingRequest: true,
    });
    expect(
      engine
        .getRadioSystem()
        .messageLog.slice(-2)
        .map(({ message }) => message),
    ).toMatchObject([
      { from: 'Sakura Tower', text: 'JAL123, continue approach.' },
      { to: 'Sakura Tower', text: 'continue approach, JAL123.' },
    ]);
    engine.runTicks(ticksFor(5));
    expect(engine.getAircraftManager().get('AC1')).toMatchObject({
      phase: 'GO_AROUND',
      awaitingLandingClearance: false,
      hasPendingRequest: false,
    });
    expect(engine.getRadioSystem().messageLog.at(-1)?.message).toMatchObject({
      type: 'PILOT_REPORT',
      text: 'Going around, JAL123.',
    });
  });

  it('replaces the wait with a confirmed landing clearance in time', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.spawn(
      makeAircraft({
        phase: 'FINAL_APPROACH',
        operation: 'ARRIVAL',
        approachCleared: true,
        stabilisedOnFinal: true,
        clearance: { type: 'APPROACH', issuedAt: seconds(0) },
        position: position(5000, 0),
        heading: normalizeHeading(270),
        speed: knots(140),
        altitude: altitudeMSL(800),
      }),
    );
    expect(engine.issueCommand({ type: 'CONTINUE_APPROACH', aircraftId: 'AC1' }).accepted).toBe(
      true,
    );
    engine.step();
    expect(
      engine.issueCommand({ type: 'CLEAR_TO_LAND', aircraftId: 'AC1', runway: 'RWY27' }).accepted,
    ).toBe(true);
    engine.runTicks(ticksFor(4));
    expect(engine.getAircraftManager().get('AC1')).toMatchObject({
      phase: 'FINAL_APPROACH',
      clearance: { type: 'LANDING' },
      awaitingLandingClearance: false,
    });
  });

  it('keeps the ground request open but delays a second call when told to stand by', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.spawn(makeAircraft());
    engine.runTicks(ticksFor(20));
    const request = engine.getRadioSystem().pendingRequestsList[0]!;
    expect(engine.issueCommand({ type: 'STAND_BY', aircraftId: 'AC1' }).accepted).toBe(true);
    engine.runTicks(ticksFor(15));
    expect(engine.getRadioSystem().pendingRequestsList[0]?.id).toBe(request.id);
    expect(engine.getRadioSystem().messageLog.at(-1)?.message.text).toBe('JAL123, stand by.');
    expect(engine.getAircraftManager().get('AC1')?.phase).toBe('AT_GATE');
    engine.runTicks(ticksFor(17));
    expect(engine.getRadioSystem().pendingRequestsList[0]?.id).not.toBe(request.id);
  });

  it('asks for the latest pilot transmission again and leaves its request open', () => {
    const engine = new SimulationEngine({ seed: 1 });
    engine.spawn(makeAircraft());
    engine.step();
    const request = engine.getRadioSystem().pendingRequestsList[0]!;
    expect(engine.requestRadioRepeat('AC1', request.id)).toBe(true);
    engine.step();
    expect(
      engine
        .getRadioSystem()
        .messageLog.slice(-2)
        .map(({ message }) => message),
    ).toMatchObject([
      { type: 'CONTROLLER_INSTRUCTION', text: 'JAL123, say again.' },
      { type: 'PILOT_REQUEST', text: request.message.text },
    ]);
    expect(engine.requestRadioRepeat('AC1', request.id)).toBe(false);
    expect(engine.getRadioSystem().pendingRequestsList[0]?.id).toBe(request.id);
  });
});

describe('radio integration: speech output', () => {
  it('records what would be spoken', () => {
    const engine = new SimulationEngine({ seed: 1 });
    const speech = engine.getRadioSystem().getSpeechOutput();

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(10);

    // The default output is silent, so transmissions are recorded rather than spoken.
    expect('records' in speech).toBe(true);
  });

  it('does not require a browser to function', () => {
    // Core must stay headless: constructing and ticking an engine with radio enabled
    // cannot depend on window or speechSynthesis.
    const engine = new SimulationEngine({ seed: 1 });

    expect(() => {
      engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
      engine.runTicks(60);
    }).not.toThrow();
  });
});

describe('radio integration: coexistence with other systems', () => {
  it('does not interfere with scoring', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(60);

    // Radio traffic alone must not change the score.
    expect(engine.getScore().overall).toBe(100);
  });

  it('does not interfere with safety checks', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(60);

    expect(engine.getSafetyChecker().findings).toEqual([]);
  });

  it('keeps running after an aircraft completes its journey', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(makeAircraft({ phase: 'AT_GATE' }));
    engine.runTicks(60 * 60);

    // The engine must still be tickable and the radio system intact.
    expect(() => engine.runTicks(60)).not.toThrow();
    expect(engine.getRadioSystem().messageLog.length).toBeGreaterThan(0);
  });
});

describe('radio integration: takeoff clearance readback release', () => {
  /**
   * A takeoff clearance must actually release once the pilot reads it back.
   *
   * The expectation was registered against the runway stored on the aircraft, which is still null at
   * the moment the instruction is transmitted because the clearance has not been applied yet. With no
   * runway there was no expected readback text, so nothing was ever confirmed and departures sat at
   * the holding point for the rest of the shift.
   */
  it('releases a takeoff clearance issued to an aircraft with no assigned runway yet', () => {
    const engine = new SimulationEngine({ seed: 1 });

    // The aircraft has no runway of its own: the clearance is what names it. This is the state a
    // departing aircraft is in when the instruction goes out, because the clearance has not been
    // applied yet at that point.
    engine.spawn(
      makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        position: position(-1400, 0),
        assignedRunway: null,
        // The validator refuses a takeoff clearance from an aircraft that was never cleared to taxi.
        clearance: {
          type: 'TAXI',
          destination: 'A1',
          routeNodeIds: ['GATE_1_EXIT'],
          issuedAt: seconds(0),
        },
      }),
    );

    const result = engine.issueCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC1',
      runway: 'RWY27',
    });

    // Report the rejection so a failure here says which guard turned it away.
    if (!result.accepted) {
      console.log(`REJECTED: ${result.rejection?.code} ${JSON.stringify(result.rejection)}`);
    }

    expect(result.accepted).toBe(true);
    // The expectation must exist even though the aircraft has no runway of its own yet.
    expect(engine.getRadioSystem().getReadbackSimulator().isAwaitingReadback('AC1')).toBe(true);

    // Run past the readback delay so the pilot's response comes due.
    engine.runTicks(ticksFor(5));

    // The clearance has been confirmed and applied.
    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('TAKEOFF');
  });

  it('applies the clearance and clears the readback queue after confirmation', () => {
    const engine = new SimulationEngine({ seed: 1 });

    engine.spawn(
      makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        position: position(-1400, 0),
        assignedRunway: null,
        clearance: {
          type: 'TAXI',
          destination: 'A1',
          routeNodeIds: ['GATE_1_EXIT'],
          issuedAt: seconds(0),
        },
      }),
    );
    engine.issueCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC1', runway: 'RWY27' });

    // The readback delay is randomised between one and three seconds, so run well past the maximum
    // before expecting the transition to have been evaluated.
    engine.runTicks(ticksFor(10));

    // The clearance is applied, which is what unlocks the transition. Whether the aircraft then moves
    // depends on the runway guard, and this fixture parks it off the centreline; the scenario-level
    // test covers the full progression to the takeoff roll.
    expect(engine.getAircraftManager().get('AC1')?.clearance?.type).toBe('TAKEOFF');
    expect(engine.getAwaitingReadbackCount()).toBe(0);
  });
});
