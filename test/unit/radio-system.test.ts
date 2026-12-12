/**
 * Tests for readback simulation, pilot requests and speech output.
 *
 * The central concern is determinism: readback delays come from the seeded RNG and
 * timeouts are evaluated against simulation time, never wall-clock timers. A radio
 * system that behaved differently at 5x speed would make replays unverifiable.
 */

import { describe, it, expect } from 'vitest';
import {
  fuzzyMatch,
  ReadbackSimulator,
  READBACK_DELAY_MAX_SECONDS,
  READBACK_DELAY_MIN_SECONDS,
  READBACK_TIMEOUT_SECONDS,
} from '../../src/core/radio/readback-simulator';
import {
  RequestGenerator,
  clearanceForRequest,
  isGroundRequest,
  isGroundStopped,
  REQUEST_RETRY_SECONDS,
  type PilotRequest,
} from '../../src/core/radio/request-generator';
import {
  DEFAULT_SPEECH_OPTIONS,
  InjectedSpeechOutput,
  resolveSpeechOutput,
  SilentSpeechOutput,
} from '../../src/core/radio/speech-output';
import { MessageIdGenerator, buildMessage } from '../../src/core/radio/radio-message';
import {
  createPositionCallsigns,
  createReadbackPhrases,
  createRequestPhrases,
} from '../../src/core/radio/phraseology';
import { SeededRandom } from '../../src/core/rng/seeded-random';
import { SAKURA_AIRPORT, getActiveRunway } from '../../src/core/airport/airport-data';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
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

describe('radio: fuzzy readback matching', () => {
  it('accepts an exact match', () => {
    expect(fuzzyMatch('cleared for takeoff two seven', 'cleared for takeoff two seven')).toBe(true);
  });

  it('is case insensitive', () => {
    expect(fuzzyMatch('CLEARED FOR TAKEOFF', 'cleared for takeoff')).toBe(true);
  });

  it('ignores punctuation differences', () => {
    expect(fuzzyMatch('cleared for takeoff, runway 34!', 'cleared for takeoff runway 34')).toBe(
      true,
    );
  });

  it('accepts a paraphrase that keeps the key words', () => {
    // A pilot who says "roger, cleared to land two seven" has read back correctly.
    expect(fuzzyMatch('roger cleared to land two seven', 'cleared to land two seven')).toBe(true);
  });

  it('rejects a response missing most keywords', () => {
    expect(fuzzyMatch('roger', 'cleared for takeoff runway two seven')).toBe(false);
  });

  it('rejects an empty response', () => {
    expect(fuzzyMatch('', 'cleared for takeoff')).toBe(false);
    expect(fuzzyMatch('   ', 'cleared for takeoff')).toBe(false);
  });

  it('accepts any non-empty response when nothing meaningful is expected', () => {
    // Words of four characters or fewer are not worth requiring, so an expectation
    // built only from them has no keywords to compare and any reply counts.
    expect(fuzzyMatch('ok', 'to at by up')).toBe(true);

    // A word of five characters is still meaningful, so this case does compare.
    expect(fuzzyMatch('negative', 'roger')).toBe(false);
  });

  it('requires roughly seventy percent of keywords', () => {
    // Four long keywords; three present is exactly 75%, above the threshold.
    expect(fuzzyMatch('cleared takeoff runway three', 'cleared for takeoff runway two seven')).toBe(
      true,
    );

    // Two of four is 50%, below it.
    expect(fuzzyMatch('cleared takeoff', 'cleared for takeoff runway two seven')).toBe(false);
  });
});

describe('radio: readback simulator', () => {
  const makeSimulator = (seed = 1): ReadbackSimulator =>
    new ReadbackSimulator({
      phrases: createReadbackPhrases(),
      random: new SeededRandom(seed),
    });

  // A simulator with a fixed seed, for tests that do not care about the delay.
  const fixedSimulator = (): ReadbackSimulator => makeSimulator(1);

  it('registers an expectation for a takeoff clearance', () => {
    const sim = makeSimulator();

    const pending = sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    expect(pending).not.toBeNull();
    expect(pending?.expectedText).toContain('cleared for takeoff');
    expect(sim.isAwaitingReadback('AC1')).toBe(true);
  });

  it('registers an expectation for a landing clearance', () => {
    const sim = makeSimulator();

    const pending = sim.expectReadback(
      'AC1',
      'ANA456',
      { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    expect(pending?.expectedText).toContain('cleared to land');
  });

  it('does not expect a readback for a taxi clearance', () => {
    const sim = makeSimulator();

    const pending = sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAXI', destination: 'holding point', routeNodeIds: [], issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    expect(pending).toBeNull();
    expect(sim.isAwaitingReadback('AC1')).toBe(false);
  });

  it('schedules the response within the documented delay window', () => {
    const sim = fixedSimulator();

    const pending = sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(10),
    );

    expect(pending).not.toBeNull();
    const delay = pending!.responseDueAtSeconds - pending!.issuedAtSeconds;

    expect(delay).toBeGreaterThanOrEqual(READBACK_DELAY_MIN_SECONDS);
    expect(delay).toBeLessThanOrEqual(READBACK_DELAY_MAX_SECONDS);
  });

  it('produces the same delay for the same seed', () => {
    const issue = (): number => {
      const sim = makeSimulator(777);
      const pending = sim.expectReadback(
        'AC1',
        'JAL123',
        { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        runway,
        seconds(0),
      );
      return pending!.responseDueAtSeconds;
    };

    expect(issue()).toBe(issue());
  });

  it('produces different delays for different seeds', () => {
    const issue = (seed: number): number => {
      const sim = makeSimulator(seed);
      const pending = sim.expectReadback(
        'AC1',
        'JAL123',
        { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        runway,
        seconds(0),
      );
      return pending!.responseDueAtSeconds;
    };

    // Not a guarantee for every pair of seeds, but overwhelmingly likely here.
    const delays = new Set<number>();
    for (let seed = 1; seed <= 20; seed++) delays.add(issue(seed));

    expect(delays.size).toBeGreaterThan(1);
  });

  it('accepts a correct readback and clears the expectation', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    const result = sim.processResponse('AC1', 'cleared for takeoff runway two seven', seconds(2));

    expect(result.correct).toBe(true);
    expect(sim.isAwaitingReadback('AC1')).toBe(false);
  });

  it('rejects an incorrect readback and keeps the expectation', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    const result = sim.processResponse('AC1', 'roger', seconds(2));

    expect(result.correct).toBe(false);
    // The pilot must still get it right, so the expectation stays.
    expect(sim.isAwaitingReadback('AC1')).toBe(true);
  });

  it('accepts any response when no readback was expected', () => {
    const sim = makeSimulator();

    const result = sim.processResponse('UNKNOWN', 'whatever', seconds(0));

    expect(result.correct).toBe(true);
    expect(result.note).toContain('No readback expected');
  });

  it('reports a timeout after the documented window', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    // Just inside the window: nothing yet.
    expect(sim.checkTimeouts(seconds(READBACK_TIMEOUT_SECONDS - 1))).toEqual([]);

    // Past it: the controller repeats itself.
    const expired = sim.checkTimeouts(seconds(READBACK_TIMEOUT_SECONDS + 1));

    expect(expired).toHaveLength(1);
    expect(expired[0]!.kind).toBe('TIMED_OUT');
    expect(sim.isAwaitingReadback('AC1')).toBe(false);
  });

  it('does not time out twice', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    sim.checkTimeouts(seconds(READBACK_TIMEOUT_SECONDS + 1));
    expect(sim.checkTimeouts(seconds(READBACK_TIMEOUT_SECONDS + 2))).toEqual([]);
  });

  it('reports which aircraft timed out', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC7',
      'ANA456',
      { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    const expired = sim.checkTimeouts(seconds(READBACK_TIMEOUT_SECONDS + 1));

    expect(expired[0]).toMatchObject({ kind: 'TIMED_OUT', aircraftId: 'AC7' });
  });

  it('replaces an outstanding readback when a new clearance is issued', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    // A landing clearance supersedes the earlier takeoff one.
    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'LANDING', runway: 'RWY27', issuedAt: seconds(1) },
      runway,
      seconds(1),
    );

    expect(sim.pendingCount).toBe(1);
    expect(sim.generateCorrectReadback('AC1')).toContain('cleared to land');
  });

  it('returns the expected readback text for an aircraft', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    expect(sim.generateCorrectReadback('AC1')).toContain('two seven');
    expect(sim.generateCorrectReadback('OTHER')).toBeNull();
  });

  it('reports whether a response is due', () => {
    const sim = makeSimulator();

    const pending = sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    expect(pending).not.toBeNull();
    // Before the due time nothing is expected; at or after it, something is.
    expect(sim.isResponseDue('AC1', seconds(0))).toBe(false);
    expect(sim.isResponseDue('AC1', seconds(pending!.responseDueAtSeconds))).toBe(true);
  });

  it('clears everything on reset', () => {
    const sim = makeSimulator();

    sim.expectReadback(
      'AC1',
      'JAL123',
      { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
      runway,
      seconds(0),
    );

    sim.reset();

    expect(sim.pendingCount).toBe(0);
    expect(sim.getAllPending()).toEqual([]);
  });
});

describe('radio: request generator', () => {
  // The request generator takes no seed: it derives requests purely from aircraft
  // state, so the same situation always produces the same request.
  const makeGenerator = (): RequestGenerator =>
    new RequestGenerator({
      phrases: createRequestPhrases(),
      positions: () => createPositionCallsigns('Sakura International Airport'),
      ids: new MessageIdGenerator(),
    });

  it('asks for pushback when parked at a gate', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(makeAircraft({ phase: 'AT_GATE' }), runway, seconds(0));

    expect(request).not.toBeNull();
    expect(request?.kind).toBe('PUSHBACK');
    expect(request?.message.text).toContain('request pushback');
  });

  it('asks for taxi after pushback completes', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(makeAircraft({ phase: 'PUSHBACK' }), runway, seconds(0));

    expect(request?.kind).toBe('TAXI');
    expect(request?.message.text).toContain('request taxi');
  });

  it('says it is ready when lined up on the runway', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(
      makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }),
      runway,
      seconds(0),
    );

    expect(request?.kind).toBe('TAKEOFF_READY');
    expect(request?.message.text).toContain('ready for departure');
  });

  it('asks for landing clearance on short final', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(
      makeAircraft({ phase: 'FINAL_APPROACH' }),
      runway,
      seconds(0),
    );

    expect(request?.kind).toBe('LANDING_CLEARANCE');
  });

  it('makes no request while airborne en route', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(
      makeAircraft({ phase: 'EN_ROUTE_DEPARTURE' }),
      runway,
      seconds(0),
    );

    expect(request).toBeNull();
  });

  it('makes no request when a clearance is already issued', () => {
    const gen = makeGenerator();

    // The aircraft is at the gate but already holds a pushback clearance.
    const request = gen.considerAircraft(
      makeAircraft({
        phase: 'AT_GATE',
        clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
      }),
      runway,
      seconds(0),
    );

    expect(request).toBeNull();
  });

  it('suppresses a repeat request inside the retry window', () => {
    const gen = makeGenerator();
    const aircraft = makeAircraft({ phase: 'AT_GATE' });

    const first = gen.considerAircraft(aircraft, runway, seconds(0));
    expect(first).not.toBeNull();

    // Asking again ten seconds later must not produce a second request.
    const second = gen.considerAircraft(aircraft, runway, seconds(10));
    expect(second).toBeNull();

    // After the window it may ask again.
    const third = gen.considerAircraft(aircraft, runway, seconds(REQUEST_RETRY_SECONDS + 1));
    expect(third).not.toBeNull();
  });

  it('makes at most one request per aircraft', () => {
    const gen = makeGenerator();

    // A single call can only produce one request; the priority order decides which.
    const request = gen.considerAircraft(makeAircraft({ phase: 'AT_GATE' }), runway, seconds(0));

    expect(request).not.toBeNull();
  });

  it('addresses ground requests to Ground', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(makeAircraft({ phase: 'AT_GATE' }), runway, seconds(0));

    expect(request?.targetPosition).toBe('GROUND');
    expect(request?.message.to).toContain('Ground');
  });

  it('addresses tower requests to Tower', () => {
    const gen = makeGenerator();

    const request = gen.considerAircraft(
      makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }),
      runway,
      seconds(0),
    );

    expect(request?.targetPosition).toBe('TOWER');
    expect(request?.message.to).toContain('Tower');
  });

  it('marks takeoff and landing requests urgent', () => {
    const gen = makeGenerator();

    const takeoff = gen.considerAircraft(
      makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }),
      runway,
      seconds(0),
    );
    expect(takeoff?.message.priority).toBe('URGENT');

    const landing = gen.considerAircraft(
      makeAircraft({ id: 'AC2', phase: 'FINAL_APPROACH' }),
      runway,
      seconds(0),
    );
    expect(landing?.message.priority).toBe('URGENT');
  });

  it('makes no request when the runway is unknown', () => {
    const gen = makeGenerator();

    // Without a runway the aircraft cannot be given one to request.
    expect(gen.considerAircraft(makeAircraft({ phase: 'PUSHBACK' }), null, seconds(0))).toBeNull();
    expect(
      gen.considerAircraft(makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY' }), null, seconds(0)),
    ).toBeNull();
  });

  it('builds a vacated-runway report', () => {
    const gen = makeGenerator();

    const message = gen.buildVacatedReport(makeAircraft(), runway, seconds(0));

    expect(message?.text).toContain('runway two seven vacated');
    expect(message?.type).toBe('PILOT_REPORT');
  });

  it('builds a short-final report', () => {
    const gen = makeGenerator();

    const message = gen.buildFinalReport(makeAircraft(), runway, seconds(0));

    expect(message?.text).toContain('final runway two seven');
  });

  it('returns null for reports when the runway is unknown', () => {
    const gen = makeGenerator();

    expect(gen.buildVacatedReport(makeAircraft(), null, seconds(0))).toBeNull();
    expect(gen.buildFinalReport(makeAircraft(), null, seconds(0))).toBeNull();
  });

  it('produces unique message ids', () => {
    const gen = makeGenerator();
    const ids = new Set<string>();

    for (let i = 0; i < 5; i++) {
      const request = gen.considerAircraft(
        makeAircraft({ id: `AC${i}`, phase: 'AT_GATE' }),
        runway,
        seconds(i * 100),
      );
      if (request) ids.add(request.message.id);
    }

    expect(ids.size).toBe(5);
  });

  it('clears history on reset', () => {
    const gen = makeGenerator();
    const aircraft = makeAircraft({ phase: 'AT_GATE' });

    gen.considerAircraft(aircraft, runway, seconds(0));
    gen.reset();

    // After reset the suppression window is gone, so it can ask again immediately.
    expect(gen.considerAircraft(aircraft, runway, seconds(0))).not.toBeNull();
  });
});

describe('radio: request helpers', () => {
  const makeRequest = (kind: PilotRequest['kind'], target: PilotRequest['targetPosition']) => ({
    id: 'R1',
    aircraftId: 'AC1',
    callsign: 'JAL123',
    kind,
    atSeconds: seconds(0),
    targetPosition: target,
    message: buildMessage('M1', {
      type: 'PILOT_REQUEST',
      from: 'JAL123',
      to: 'Tower',
      text: 'test',
      atSeconds: seconds(0),
    }),
  });

  it('maps a takeoff request to a takeoff clearance', () => {
    const clearance = clearanceForRequest(
      makeRequest('TAKEOFF_READY', 'TOWER'),
      'RWY27',
      seconds(5),
    );

    expect(clearance).toEqual({ type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(5) });
  });

  it('maps a landing request to a landing clearance', () => {
    const clearance = clearanceForRequest(
      makeRequest('LANDING_CLEARANCE', 'TOWER'),
      'RWY27',
      seconds(5),
    );

    expect(clearance).toEqual({ type: 'LANDING', runway: 'RWY27', issuedAt: seconds(5) });
  });

  it('returns null for requests answered by other means', () => {
    // Pushback and taxi are handled by command handlers, not a clearance record.
    expect(clearanceForRequest(makeRequest('PUSHBACK', 'GROUND'), 'RWY27', seconds(0))).toBeNull();
    expect(clearanceForRequest(makeRequest('TAXI', 'GROUND'), 'RWY27', seconds(0))).toBeNull();
  });

  it('classifies ground requests', () => {
    expect(isGroundRequest(makeRequest('PUSHBACK', 'GROUND'))).toBe(true);
    expect(isGroundRequest(makeRequest('TAKEOFF_READY', 'TOWER'))).toBe(false);
  });

  it('detects a stopped aircraft on the ground', () => {
    expect(isGroundStopped(makeAircraft({ speed: knots(0) }))).toBe(true);
    expect(isGroundStopped(makeAircraft({ speed: knots(3) }))).toBe(true);
    expect(isGroundStopped(makeAircraft({ speed: knots(25) }))).toBe(false);
  });
});

describe('radio: speech output', () => {
  const makeMessage = (
    type: 'CONTROLLER_INSTRUCTION' | 'PILOT_REQUEST',
  ): ReturnType<typeof buildMessage> =>
    buildMessage('M1', {
      type,
      from: 'Tower',
      to: 'JAL123',
      text: 'test transmission',
      atSeconds: seconds(0),
    });

  it('records transmissions instead of speaking', () => {
    const output = new SilentSpeechOutput();

    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));

    expect(output.records).toHaveLength(1);
    expect(output.records[0]!.text).toBe('test transmission');
    expect(output.isSpeaking).toBe(false);
  });

  it('suppresses controller speech when the option is off', () => {
    const output = new SilentSpeechOutput({ ...DEFAULT_SPEECH_OPTIONS, speakController: false });

    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));

    expect(output.records).toHaveLength(0);
  });

  it('suppresses pilot speech when the option is off', () => {
    const output = new SilentSpeechOutput({ ...DEFAULT_SPEECH_OPTIONS, speakPilots: false });

    output.speak(makeMessage('PILOT_REQUEST'));

    expect(output.records).toHaveLength(0);
  });

  it('records both when both options are on', () => {
    const output = new SilentSpeechOutput();

    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));
    output.speak(makeMessage('PILOT_REQUEST'));

    expect(output.records).toHaveLength(2);
  });

  it('clears its record', () => {
    const output = new SilentSpeechOutput();
    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));

    output.clear();

    expect(output.records).toEqual([]);
  });

  it('forwards to an injected synthesis implementation', () => {
    const spoken: unknown[] = [];
    const synthesis = {
      speak: (u: unknown) => spoken.push(u),
      cancel: () => {},
      speaking: false,
    };

    const output = new InjectedSpeechOutput(synthesis, (text) => ({ text }));
    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));

    expect(spoken).toHaveLength(1);
  });

  it('respects options through the injected implementation', () => {
    const spoken: unknown[] = [];
    const synthesis = {
      speak: (u: unknown) => spoken.push(u),
      cancel: () => {},
      speaking: false,
    };

    const output = new InjectedSpeechOutput(synthesis, (text) => ({ text }), {
      ...DEFAULT_SPEECH_OPTIONS,
      speakController: false,
    });

    output.speak(makeMessage('CONTROLLER_INSTRUCTION'));

    expect(spoken).toHaveLength(0);
  });

  it('reports speaking state from the synthesis object', () => {
    const synthesis = { speak: () => {}, cancel: () => {}, speaking: true };
    const output = new InjectedSpeechOutput(synthesis, (text) => ({ text }));

    expect(output.isSpeaking).toBe(true);
  });

  it('cancels through the injected implementation', () => {
    let cancelled = false;
    const synthesis = {
      speak: () => {},
      cancel: () => {
        cancelled = true;
      },
      speaking: false,
    };

    const output = new InjectedSpeechOutput(synthesis, (text) => ({ text }));
    output.cancel();

    expect(cancelled).toBe(true);
  });

  it('falls back to silent output when synthesis is missing', () => {
    // A browser without speech synthesis must still be playable.
    const output = resolveSpeechOutput(null, null);

    expect(output).toBeInstanceOf(SilentSpeechOutput);
  });

  it('falls back when only one dependency is supplied', () => {
    const synthesis = { speak: () => {}, cancel: () => {}, speaking: false };

    // A synthesis object with no utterance factory cannot build anything to speak.
    expect(resolveSpeechOutput(synthesis, null)).toBeInstanceOf(SilentSpeechOutput);
  });

  it('uses the injected implementation when both are supplied', () => {
    const synthesis = { speak: () => {}, cancel: () => {}, speaking: false };
    const output = resolveSpeechOutput(synthesis, (text) => ({ text }));

    expect(output).not.toBeInstanceOf(SilentSpeechOutput);
  });
});
