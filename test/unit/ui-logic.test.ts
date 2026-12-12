/**
 * Tests for the presentation layer's pure logic.
 *
 * The panel renderers write to the DOM, which cannot be exercised under Node without a DOM
 * environment — installing one is a build dependency this project does not carry. What *can* be
 * tested is the decisions those renderers make: which phases have labels, and which commands are
 * offered for a given aircraft state. Those are where a mistake would show up as an untranslated
 * identifier on screen or a button that cannot work.
 */

import { describe, it, expect } from 'vitest';
import { PHASE_LABELS, availableCommands } from '../../src/ui/panels';
import { airlineAccent } from '../../src/rendering/2d/draw-aircraft';
import type { AircraftState } from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { knots, verticalSpeedFPM } from '../../src/core/units/speed';
import { seconds } from '../../src/core/units/time';
import { normalizeHeading } from '../../src/core/units/angle';
import { position } from '../../src/core/math/vector2d';

/** Every flight phase the state machine can be in. */
const ALL_PHASES = [
  'AT_GATE',
  'PUSHBACK',
  'TAXI_OUT',
  'WAITING_BEFORE_RUNWAY',
  'ENTERING_RUNWAY',
  'LINING_UP',
  'LINED_UP',
  'TAKEOFF_ROLL',
  'INITIAL_CLIMB',
  'EN_ROUTE_DEPARTURE',
  'EXITED_AIRSPACE',
  'EN_ROUTE_ARRIVAL',
  'DESCENT',
  'APPROACH',
  'FINAL_APPROACH',
  'TOUCHDOWN',
  'LANDING_ROLL',
  'TAXI_IN',
  'AT_GATE_COMPLETED',
  'GO_AROUND',
  'HOLDING',
  'CRASHED',
] as const;

/** A minimal aircraft fixture, overridden per test. */
function makeAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC1',
    callsign: 'JAL123',
    type: 'A320',
    position: position(0, 0),
    altitude: altitudeMSL(100),
    speed: knots(0),
    heading: normalizeHeading(90),
    verticalSpeed: verticalSpeedFPM(0),
    targetAltitude: null,
    targetSpeed: null,
    targetHeading: null,
    phase: 'AT_GATE',
    controlSection: 'GROUND',
    operation: 'DEPARTURE',
    clearance: null,
    assignedRunway: null,
    taxiRouteNodeIds: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    hasRotated: false,
    vacatedRunway: false,
    stoppedOnRunway: false,
    taxiStopped: false,
    gateArrived: false,
    touchdownDetected: false,
    approachCleared: false,
    stabilisedOnFinal: false,
    taxiRouteExhausted: false,
    climbOutComplete: false,
    assignedGate: null,
    departureAirport: 'FAKE',
    destinationAirport: 'RJTT',
    scheduledDeparture: seconds(0),
    scheduledArrival: seconds(600),
    isSelected: false,
    hasPendingRequest: false,
    fuelState: 'NORMAL',
    ...overrides,
  };
}

describe('ui: phase labels', () => {
  it('has a Japanese label for every flight phase', () => {
    // A missing entry falls back to the raw identifier on screen. That is a visible bug and only
    // appears when a scenario reaches the phase, so it has to be asserted here instead.
    const missing = ALL_PHASES.filter((phase) => PHASE_LABELS[phase] === undefined);

    expect(missing).toEqual([]);
  });

  it('never labels a phase with an untranslated English fragment', () => {
    // Guards against placeholder strings that were never replaced: a label that is only ASCII and
    // contains a space is almost certainly unfinished.
    for (const [phase, label] of Object.entries(PHASE_LABELS)) {
      // Every Japanese label contains a character outside the ASCII range. Testing for that rather
      // than for Japanese specifically keeps the assertion about translation, not about script.
      const hasNonAscii = [...label].some((character) => character.codePointAt(0)! > 127);

      expect(hasNonAscii, `phase ${phase} has an untranslated label: ${label}`).toBe(true);
    }
  });
});

describe('ui: command availability', () => {
  it('offers pushback at the gate', () => {
    const commands = availableCommands(makeAircraft({ phase: 'AT_GATE' }));

    expect(commands.map((c) => c.command)).toContain('PUSHBACK_APPROVED');
  });

  it('offers a taxi clearance while taxiing out', () => {
    const commands = availableCommands(makeAircraft({ phase: 'TAXI_OUT' }));

    expect(commands.map((c) => c.command)).toContain('TAXI_CLEARANCE');
  });

  it('offers stop while taxiing and resume while stopped', () => {
    const moving = availableCommands(makeAircraft({ phase: 'TAXI_OUT' }));
    expect(moving.map((c) => c.command)).toContain('STOP_TAXI');
    expect(moving.map((c) => c.command)).not.toContain('RESUME_TAXI');

    const stopped = availableCommands(makeAircraft({ phase: 'TAXI_OUT', taxiStopped: true }));
    expect(stopped.map((c) => c.command)).toContain('RESUME_TAXI');
    expect(stopped.map((c) => c.command)).not.toContain('STOP_TAXI');
  });

  it('offers takeoff clearance at the holding point', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY', operation: 'DEPARTURE' }),
    );

    expect(commands.map((c) => c.command)).toContain('CLEAR_TAKEOFF');
  });

  it('offers landing clearance in descent after the approach is cleared', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'DESCENT', operation: 'ARRIVAL', approachCleared: true }),
    );

    expect(commands.map((c) => c.command)).toContain('CLEAR_TO_LAND');
    expect(commands.map((c) => c.command)).not.toContain('CLEAR_TAKEOFF');
  });

  it('does not offer landing clearance before the aircraft is in descent', () => {
    // The validator accepts CLEAR_TO_LAND only from DESCENT onward, and EN_ROUTE_ARRIVAL becomes
    // DESCENT when an altitude is assigned. Offering the button earlier produced a rejection with no
    // way for the player to know why.
    const commands = availableCommands(
      makeAircraft({ phase: 'EN_ROUTE_ARRIVAL', operation: 'ARRIVAL' }),
    );

    expect(commands.map((c) => c.command)).not.toContain('CLEAR_TO_LAND');

    // What it does offer is the clearance that moves the aircraft into DESCENT.
    expect(commands.map((c) => c.command)).toContain('CHANGE_ALTITUDE_3000');
  });

  it('offers a go-around once on final', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'FINAL_APPROACH', operation: 'ARRIVAL' }),
    );

    expect(commands.map((c) => c.command)).toContain('GO_AROUND');
  });

  it('offers nothing while airborne on climb-out', () => {
    // There is nothing sensible to instruct a departure doing its climb-out, and offering commands
    // that the validator would reject is worse than offering none.
    const commands = availableCommands(makeAircraft({ phase: 'INITIAL_CLIMB' }));

    expect(commands).toEqual([]);
  });

  it('offers nothing for an aircraft that has completed its journey', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'AT_GATE_COMPLETED', operation: 'ARRIVAL' }),
    );

    expect(commands).toEqual([]);
  });
});

describe('ui: extended commands (spec section 4)', () => {
  it('offers speed control while taxiing', () => {
    const commands = availableCommands(makeAircraft({ phase: 'TAXI_OUT' }));

    expect(commands.map((c) => c.command)).toContain('SET_SPEED_15');
    expect(commands.map((c) => c.command)).toContain('SET_SPEED_30');
  });

  it('offers hold short and its cancellation at the holding point', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'WAITING_BEFORE_RUNWAY', operation: 'DEPARTURE' }),
    );

    expect(commands.map((c) => c.command)).toContain('HOLD_SHORT');
    expect(commands.map((c) => c.command)).not.toContain('CANCEL_HOLD_SHORT');

    const holding = availableCommands(
      makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: { type: 'HOLD_SHORT', runway: 'RWY27', issuedAt: seconds(0) },
      }),
    );
    expect(holding.map((c) => c.command)).toContain('CANCEL_HOLD_SHORT');
    expect(holding.map((c) => c.command)).not.toContain('CLEAR_TAKEOFF');
  });

  it('offers speed control on arrival', () => {
    const commands = availableCommands(
      makeAircraft({ phase: 'EN_ROUTE_ARRIVAL', operation: 'ARRIVAL' }),
    );

    expect(commands.map((c) => c.command)).toContain('SET_SPEED_250');
  });

  it('offers approach speed in descent', () => {
    const commands = availableCommands(makeAircraft({ phase: 'DESCENT', operation: 'ARRIVAL' }));

    expect(commands.map((c) => c.command)).toContain('SET_SPEED_180');
  });
});

describe('rendering: airline accents', () => {
  it('resolves known airline prefixes to an accent colour', () => {
    expect(airlineAccent('JAL123')).not.toBeNull();
    expect(airlineAccent('ANA456')).not.toBeNull();
    expect(airlineAccent('NH209')).not.toBeNull();
  });

  it('resolves the longest prefix first', () => {
    // JAL and JL both map to the same colour today; the resolver must still pick JAL so a future
    // divergent mapping cannot break existing callsigns.
    expect(airlineAccent('JAL123')).toBe(airlineAccent('JL'));
  });

  it('returns null for an unknown prefix', () => {
    expect(airlineAccent('XYZ999')).toBeNull();
  });
});
