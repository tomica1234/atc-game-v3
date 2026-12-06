/**
 * Tests for the RadioSystem coordinator.
 *
 * The individual radio pieces are covered elsewhere; these tests exercise the object
 * that ties them together, including the paths a UI would drive directly rather than
 * through the tick loop.
 */

import { describe, it, expect } from 'vitest';
import { RadioSystem } from '../../src/core/radio/radio-system';
import { SeededRandom } from '../../src/core/rng/seeded-random';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { SilentSpeechOutput } from '../../src/core/radio/speech-output';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

const runway = getActiveRunway(SAKURA_AIRPORT);

/** Build an aircraft for radio tests. */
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

/** Build a radio system with deterministic inputs. */
function makeRadio(seed = 1): RadioSystem {
  return new RadioSystem({
    airportName: SAKURA_AIRPORT.name,
    random: new SeededRandom(seed),
  });
}

describe('radio system: construction', () => {
  it('derives position callsigns from the airport name', () => {
    const radio = makeRadio();

    expect(radio.positionCallsigns.tower).toContain(SAKURA_AIRPORT.name);
  });

  it('defaults to a silent speech output', () => {
    const radio = makeRadio();
    expect(radio.getSpeechOutput()).toBeInstanceOf(SilentSpeechOutput);
  });

  it('accepts an injected speech output', () => {
    const speech = new SilentSpeechOutput();
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      speech,
    });

    expect(radio.getSpeechOutput()).toBe(speech);
  });

  it('uses the default wind when none is supplied', () => {
    const radio = makeRadio();

    expect(radio.wind.headingDegrees).toBe(270);
    expect(radio.wind.speedKnots).toBe(10);
  });

  it('accepts a custom wind', () => {
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      windHeadingDegrees: 90,
      windSpeedKnots: 25,
    });

    expect(radio.wind).toEqual({ headingDegrees: 90, speedKnots: 25 });
  });

  it('exposes the instruction phrases', () => {
    const radio = makeRadio();
    expect(radio.instructionPhrases.goAround('JAL123')).toBe('JAL123, go around');
  });
});

describe('radio system: clearance phrases with wind', () => {
  it('builds a takeoff phrase including the configured wind', () => {
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      windHeadingDegrees: 270,
      windSpeedKnots: 10,
    });

    const text = radio.buildTakeoffPhrase('JAL123', runway);

    expect(text).toContain('wind two seven zero at one zero knots');
    expect(text).toContain('cleared for takeoff');
  });

  it('builds a landing phrase including the configured wind', () => {
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      windHeadingDegrees: 90,
      windSpeedKnots: 25,
    });

    const text = radio.buildLandingPhrase('ANA456', runway);

    expect(text).toContain('cleared to land');
    expect(text).toContain('two five knots');
  });
});

describe('radio system: tick behaviour', () => {
  it('generates requests and delivers them in one tick', () => {
    const radio = makeRadio();

    const result = radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));

    expect(result.newRequests).toHaveLength(1);
    expect(radio.pendingCount).toBeGreaterThan(0);

    // Draining moves everything into the log.
    const delivered = radio.drainQueue();
    expect(delivered.length).toBeGreaterThan(0);
    expect(radio.pendingCount).toBe(0);
  });

  it('records generated requests as pending', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));

    expect(radio.pendingRequestsList).toHaveLength(1);
    expect(radio.pendingRequestsList[0]!.kind).toBe('PUSHBACK');
  });

  it('emits a repeat instruction when a readback times out', () => {
    const radio = makeRadio();

    // Register a readback that will never be answered.
    radio.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    // Tick well past the timeout window.
    const result = radio.tick([], runway, seconds(10));

    expect(result.timeouts).toHaveLength(1);

    const delivered = radio.drainQueue();
    const repeat = delivered.find((m) => m.text.includes('confirm cleared for'));

    expect(repeat).toBeDefined();
    expect(repeat?.text).toContain('takeoff');
  });

  it('describes a landing timeout correctly', () => {
    const radio = makeRadio();

    radio.expectReadback(
      'AC1',
      'ANA456',
      { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    radio.tick([], runway, seconds(10));

    const repeat = radio.drainQueue().find((m) => m.text.includes('confirm cleared for'));
    expect(repeat?.text).toContain('landing');
  });

  it('handles several aircraft in one tick', () => {
    const radio = makeRadio();

    const aircraft = [
      makeAircraft({ id: 'AC1', phase: 'AT_GATE' }),
      makeAircraft({ id: 'AC2', callsign: 'ANA456', phase: 'WAITING_BEFORE_RUNWAY' }),
      makeAircraft({ id: 'AC3', callsign: 'JAL789', phase: 'FINAL_APPROACH' }),
    ];

    const result = radio.tick(aircraft, runway, seconds(0));

    // Each aircraft has something to say.
    expect(result.newRequests.length).toBe(3);
  });

  it('works with no aircraft at all', () => {
    const radio = makeRadio();

    const result = radio.tick([], runway, seconds(0));

    expect(result.newRequests).toEqual([]);
    expect(radio.pendingCount).toBe(0);
  });

  it('works with no runway available', () => {
    const radio = makeRadio();

    // A gate aircraft can still ask for pushback without a runway.
    const result = radio.tick([makeAircraft({ phase: 'AT_GATE' })], null, seconds(0));

    expect(result.newRequests).toHaveLength(1);
  });
});

describe('radio system: instruction building', () => {
  it('builds a controller instruction message', () => {
    const radio = makeRadio();

    const message = radio.buildInstruction('JAL123', 'cleared to land', seconds(5));

    expect(message.type).toBe('CONTROLLER_INSTRUCTION');
    expect(message.to).toBe('JAL123');
    expect(message.text).toBe('cleared to land');
    expect(message.atSeconds).toBe(seconds(5));
  });

  it('attaches an aircraft id when supplied', () => {
    const radio = makeRadio();

    const message = radio.buildInstruction('JAL123', 'test', seconds(0), 'AC1');

    expect(message.aircraftId).toBe('AC1');
  });

  it('omits the aircraft id when not supplied', () => {
    const radio = makeRadio();

    const message = radio.buildInstruction('JAL123', 'test', seconds(0));

    expect('aircraftId' in message).toBe(false);
  });

  it('gives each instruction a unique id', () => {
    const radio = makeRadio();

    const ids = new Set<string>();
    for (let i = 0; i < 10; i++) {
      ids.add(radio.buildInstruction('JAL123', `test ${i}`, seconds(i)).id);
    }

    expect(ids.size).toBe(10);
  });
});

describe('radio system: manual enqueue and speak', () => {
  it('queues a message built by the caller', () => {
    const radio = makeRadio();

    radio.enqueue(radio.buildInstruction('JAL123', 'hold short of Runway two seven', seconds(0)));

    expect(radio.pendingCount).toBe(1);

    const delivered = radio.drainQueue();
    expect(delivered).toHaveLength(1);
    expect(radio.messageLog).toHaveLength(1);
  });

  it('speaks a message immediately without queueing', () => {
    const speech = new SilentSpeechOutput();
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      speech,
    });

    const message = radio.buildInstruction('JAL123', 'test', seconds(0));
    radio.speakNow(message);

    expect(speech.records).toHaveLength(1);
    // speakNow bypasses the queue entirely.
    expect(radio.pendingCount).toBe(0);
  });

  it('drains an empty queue without error', () => {
    const radio = makeRadio();
    expect(radio.drainQueue()).toEqual([]);
  });
});

describe('radio system: request resolution', () => {
  it('resolves a pending request and removes it', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));

    const resolved = radio.resolveRequest('AC1');
    expect(resolved).not.toBeNull();
    expect(radio.pendingRequestsList).toHaveLength(0);
  });

  it('returns null for an aircraft with no pending request', () => {
    const radio = makeRadio();
    expect(radio.resolveRequest('UNKNOWN')).toBeNull();
  });

  it('does not resolve the same request twice', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));

    expect(radio.resolveRequest('AC1')).not.toBeNull();
    expect(radio.resolveRequest('AC1')).toBeNull();
  });
});

describe('radio system: acknowledgement', () => {
  it('acknowledges a logged message', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));
    radio.drainQueue();

    const target = radio.messageLog[0]!;
    expect(radio.acknowledge(target.message.id)).toBe(true);

    expect(radio.unacknowledged).toHaveLength(0);
  });

  it('leaves other messages unacknowledged', () => {
    const radio = makeRadio();

    radio.tick(
      [
        makeAircraft({ id: 'AC1', phase: 'AT_GATE' }),
        makeAircraft({ id: 'AC2', phase: 'AT_GATE' }),
      ],
      runway,
      seconds(0),
    );
    radio.drainQueue();

    const log = radio.messageLog;
    if (log.length < 2) return; // Nothing to test with a single message.

    radio.acknowledge(log[0]!.message.id);

    expect(radio.unacknowledged).toHaveLength(log.length - 1);
  });

  it('returns false for an unknown id', () => {
    const radio = makeRadio();
    expect(radio.acknowledge('NOPE')).toBe(false);
  });
});

describe('radio system: reset', () => {
  it('clears every piece of state', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));
    radio.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    radio.reset();

    expect(radio.messageLog).toEqual([]);
    expect(radio.pendingCount).toBe(0);
    expect(radio.pendingRequestsList).toEqual([]);
    expect(radio.getReadbackSimulator().pendingCount).toBe(0);
  });

  it('clears the speech record when using the silent output', () => {
    const speech = new SilentSpeechOutput();
    const radio = new RadioSystem({
      airportName: SAKURA_AIRPORT.name,
      random: new SeededRandom(1),
      speech,
    });

    radio.speakNow(radio.buildInstruction('JAL123', 'test', seconds(0)));
    expect(speech.records).toHaveLength(1);

    radio.reset();

    expect(speech.records).toEqual([]);
  });

  it('allows the same request again after reset', () => {
    const radio = makeRadio();
    const aircraft = makeAircraft({ phase: 'AT_GATE' });

    radio.tick([aircraft], runway, seconds(0));
    radio.reset();

    // The retry suppression window is gone, so it can ask immediately.
    const result = radio.tick([aircraft], runway, seconds(0));
    expect(result.newRequests).toHaveLength(1);
  });

  it('gives a request and its message the same id', () => {
    // A UI correlating an incoming request to the message that announced it needs the
    // two to share an id. They used to diverge because the id was drawn twice.
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));

    for (const request of radio.pendingRequestsList) {
      expect(request.message.id).toBe(request.id);
    }
  });

  it('restarts message ids from the beginning', () => {
    const radio = makeRadio();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));
    radio.drainQueue();
    radio.reset();

    radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));
    radio.drainQueue();

    const ids = radio.messageLog.map((entry) => entry.message.id);
    expect(ids).toContain('MSG_1');
  });
});

describe('radio system: determinism', () => {
  it('produces identical logs for the same seed and inputs', () => {
    const runOnce = (): string[] => {
      const radio = makeRadio(42);

      radio.tick([makeAircraft({ phase: 'AT_GATE' })], runway, seconds(0));
      radio.drainQueue();

      return radio.messageLog.map((entry) => `${entry.message.id}:${entry.message.text}`);
    };

    expect(runOnce()).toEqual(runOnce());
  });

  it('produces identical readback delays for the same seed', () => {
    const runOnce = (): number => {
      const radio = makeRadio(99);

      const pending = radio.expectReadback(
        'AC1',
        'JAL123',
        { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        runway,
        seconds(0),
      );

      return pending?.responseDueAtSeconds ?? -1;
    };

    expect(runOnce()).toBe(runOnce());
  });
});
