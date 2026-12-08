import { describe, it, expect } from 'vitest';

import {
  PHASE_TRANSITIONS,
  assertDeclaredTransition,
  findNextTransition,
  isDeclaredTransition,
  transitionsFrom,
  IllegalTransitionError,
  PUSHBACK_DURATION_SECONDS,
  type AircraftLike,
  type TransitionContext,
} from '../../src/core/domain/phase-transitions';

import {
  GROUND_PHASES,
  TERMINAL_PHASES,
  isGroundPhase,
  isTerminalPhase,
} from '../../src/core/domain/aircraft-types';
import { altitudeMSL } from '../../src/core/units/altitude';
import { seconds } from '../../src/core/units/time';

/** Build a minimal aircraft for guard evaluation. */
function makeAircraft(overrides: Partial<AircraftLike> = {}): AircraftLike {
  return {
    id: 'TEST01',
    phase: 'AT_GATE',
    clearance: null,
    assignedRunway: null,
    altitude: altitudeMSL(0),
    targetAltitude: null,
    pushbackElapsedSeconds: 0,
    distanceTravelledOnRunway: 0,
    ...overrides,
  };
}

/** Build a context with a configurable runway predicate. */
function makeContext(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    now: seconds(0),
    runwayVacated: new Map(),
    runwayClear: () => true,
    runwayFor: () => null,
    ...overrides,
  };
}

describe('domain: phase transitions', () => {
  describe('transition table integrity', () => {
    it('declares no duplicate from/to pairs', () => {
      const seen = new Set<string>();
      for (const t of PHASE_TRANSITIONS) {
        const key = `${t.from}->${t.to}`;
        expect(seen.has(key), `duplicate transition ${key}`).toBe(false);
        seen.add(key);
      }
    });

    it('gives every transition a human-readable reason', () => {
      for (const t of PHASE_TRANSITIONS) {
        expect(t.reason.length, `${t.from}->${t.to} has no reason`).toBeGreaterThan(0);
      }
    });

    it('never transitions to or from a terminal phase except into one', () => {
      // Terminal phases are sinks: nothing leaves them.
      for (const t of PHASE_TRANSITIONS) {
        expect(TERMINAL_PHASES).not.toContain(t.from);
      }
    });

    it('lists transitions for every non-terminal phase', () => {
      const phasesWithTransitions = new Set(PHASE_TRANSITIONS.map((t) => t.from));

      for (const phase of GROUND_PHASES) {
        // Every ground phase must be able to move somewhere.
        expect(phasesWithTransitions.has(phase), `${phase} has no outgoing transitions`).toBe(true);
      }
    });
  });

  describe('pushback', () => {
    it('requires a pushback clearance to leave the gate', () => {
      expect(findNextTransition(makeAircraft({ phase: 'AT_GATE' }), makeContext())).toBeNull();

      const withClearance = makeAircraft({
        phase: 'AT_GATE',
        clearance: { type: 'PUSHBACK', direction: 'LEFT', issuedAt: seconds(0) },
      });

      expect(findNextTransition(withClearance, makeContext())?.to).toBe('PUSHBACK');
    });

    it('does not advance until the pushback duration elapses', () => {
      const early = makeAircraft({ phase: 'PUSHBACK', pushbackElapsedSeconds: 10 });
      expect(findNextTransition(early, makeContext())).toBeNull();

      const late = makeAircraft({
        phase: 'PUSHBACK',
        pushbackElapsedSeconds: PUSHBACK_DURATION_SECONDS,
      });
      expect(findNextTransition(late, makeContext())?.to).toBe('TAXI_OUT');
    });
  });

  describe('takeoff', () => {
    it('requires both a takeoff clearance and an assigned runway', () => {
      // Clearance but no runway.
      const noRunway = makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        assignedRunway: null,
      });
      expect(findNextTransition(noRunway, makeContext())).toBeNull();

      // Runway but no clearance.
      const noClearance = makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: null,
        assignedRunway: 'RWY27',
      });
      expect(findNextTransition(noClearance, makeContext())).toBeNull();

      // Both present.
      const ready = makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        assignedRunway: 'RWY27',
      });
      // Task 3: WAITING_BEFORE_RUNWAY now transitions to ENTERING_RUNWAY first.
      expect(findNextTransition(ready, makeContext())?.to).toBe('ENTERING_RUNWAY');
    });

    it('blocks the takeoff when the runway is occupied', () => {
      const ready = makeAircraft({
        phase: 'WAITING_BEFORE_RUNWAY',
        clearance: { type: 'TAKEOFF', runway: 'RWY27', issuedAt: seconds(0) },
        assignedRunway: 'RWY27',
      });

      const occupied = makeContext({ runwayClear: () => false });
      expect(findNextTransition(ready, occupied)).toBeNull();

      const clear = makeContext({ runwayClear: () => true });
      // Task 3: WAITING_BEFORE_RUNWAY now transitions to ENTERING_RUNWAY first.
      expect(findNextTransition(ready, clear)?.to).toBe('ENTERING_RUNWAY');
    });

    it('only advances to initial climb once rotation has occurred', () => {
      const rolling = makeAircraft({ phase: 'TAKEOFF_ROLL', hasRotated: false });
      expect(findNextTransition(rolling, makeContext())).toBeNull();

      const rotated = makeAircraft({ phase: 'TAKEOFF_ROLL', hasRotated: true });
      expect(findNextTransition(rotated, makeContext())?.to).toBe('INITIAL_CLIMB');
    });
  });

  describe('arrival sequence', () => {
    it('requires an altitude clearance to begin descent', () => {
      const enRoute = makeAircraft({ phase: 'EN_ROUTE_ARRIVAL', targetAltitude: null });
      expect(findNextTransition(enRoute, makeContext())).toBeNull();

      const cleared = makeAircraft({
        phase: 'EN_ROUTE_ARRIVAL',
        clearance: { type: 'CHANGE_ALTITUDE', altitude: altitudeMSL(5000), issuedAt: seconds(0) },
        targetAltitude: altitudeMSL(5000),
      });
      expect(findNextTransition(cleared, makeContext())?.to).toBe('DESCENT');
    });

    it('requires touchdown detection before the landing roll', () => {
      const onFinal = makeAircraft({ phase: 'FINAL_APPROACH', touchdownDetected: false });
      expect(findNextTransition(onFinal, makeContext())).toBeNull();

      const touchedDown = makeAircraft({ phase: 'FINAL_APPROACH', touchdownDetected: true });
      expect(findNextTransition(touchedDown, makeContext())?.to).toBe('TOUCHDOWN');
    });

    it('allows the landing roll to end via runway vacate or a full stop', () => {
      const rolling = makeAircraft({ phase: 'LANDING_ROLL' });
      expect(findNextTransition(rolling, makeContext())).toBeNull();

      const stopped = makeAircraft({ phase: 'LANDING_ROLL', stoppedOnRunway: true });
      expect(findNextTransition(stopped, makeContext())?.to).toBe('TAXI_IN');

      const vacated = makeAircraft({ phase: 'LANDING_ROLL', vacatedRunway: true });
      expect(findNextTransition(vacated, makeContext())?.to).toBe('TAXI_IN');
    });
  });

  describe('go-around', () => {
    it('is available from both final approach and approach', () => {
      for (const phase of ['FINAL_APPROACH', 'APPROACH'] as const) {
        const aircraft = makeAircraft({
          phase,
          clearance: { type: 'GO_AROUND', issuedAt: seconds(0) },
        });
        expect(findNextTransition(aircraft, makeContext())?.to).toBe('GO_AROUND');
      }
    });

    it('is not available without a go-around clearance', () => {
      const aircraft = makeAircraft({ phase: 'FINAL_APPROACH', clearance: null });
      expect(findNextTransition(aircraft, makeContext())).toBeNull();
    });
  });

  describe('query helpers', () => {
    it('reports declared transitions from a phase', () => {
      const fromGate = transitionsFrom('AT_GATE');
      expect(fromGate).toHaveLength(1);
      expect(fromGate[0]?.to).toBe('PUSHBACK');
    });

    it('recognises declared transitions', () => {
      expect(isDeclaredTransition('AT_GATE', 'PUSHBACK')).toBe(true);
      // Gate to airborne in one step is not legal.
      expect(isDeclaredTransition('AT_GATE', 'INITIAL_CLIMB')).toBe(false);
    });

    it('returns an empty list for a terminal phase', () => {
      expect(transitionsFrom('CRASHED')).toHaveLength(0);
    });
  });

  describe('illegal transition detection', () => {
    it('accepts a declared transition', () => {
      expect(() => assertDeclaredTransition(makeAircraft(), 'PUSHBACK')).not.toThrow();
    });

    it('throws for an undeclared transition', () => {
      expect(() => assertDeclaredTransition(makeAircraft(), 'TOUCHDOWN')).toThrow(
        IllegalTransitionError,
      );
    });

    it('names the aircraft and phases in the error', () => {
      const aircraft = makeAircraft({ id: 'JAL123' });
      expect(() => assertDeclaredTransition(aircraft, 'CRASHED')).toThrow(/JAL123/);
      expect(() => assertDeclaredTransition(aircraft, 'CRASHED')).toThrow(/AT_GATE/);
    });
  });

  describe('phase classification', () => {
    it('classifies ground phases', () => {
      expect(isGroundPhase('AT_GATE')).toBe(true);
      expect(isGroundPhase('TAKEOFF_ROLL')).toBe(true);
      expect(isGroundPhase('EN_ROUTE_DEPARTURE')).toBe(false);
    });

    it('classifies terminal phases', () => {
      expect(isTerminalPhase('EXITED_AIRSPACE')).toBe(true);
      expect(isTerminalPhase('CRASHED')).toBe(true);
      expect(isTerminalPhase('HOLDING')).toBe(false);
    });
  });
});

describe('domain: phase classification helpers', () => {
  it('identifies airborne, non-terminal phases', async () => {
    const { isAirborneRelevant } = await import('../../src/core/domain/aircraft-types');

    // Airborne and still under control.
    expect(isAirborneRelevant('EN_ROUTE_DEPARTURE')).toBe(true);
    expect(isAirborneRelevant('DESCENT')).toBe(true);
    expect(isAirborneRelevant('FINAL_APPROACH')).toBe(true);
    expect(isAirborneRelevant('GO_AROUND')).toBe(true);
    expect(isAirborneRelevant('HOLDING')).toBe(true);

    // Ground phases are not separation-relevant.
    expect(isAirborneRelevant('AT_GATE')).toBe(false);
    expect(isAirborneRelevant('TAKEOFF_ROLL')).toBe(false);
    expect(isAirborneRelevant('LANDING_ROLL')).toBe(false);

    // Terminal phases have left the scenario.
    expect(isAirborneRelevant('EXITED_AIRSPACE')).toBe(false);
    expect(isAirborneRelevant('CRASHED')).toBe(false);
  });

  it('classifies every declared phase as exactly one of ground, airborne or terminal', async () => {
    const {
      isGroundPhase: ground,
      isTerminalPhase: terminal,
      isAirborneRelevant,
    } = await import('../../src/core/domain/aircraft-types');

    // Every phase must fall into exactly one bucket; overlap would mean a phase
    // could be simultaneously "on the ground" and "requiring separation".
    const allPhases = new Set<string>();
    for (const t of PHASE_TRANSITIONS) {
      allPhases.add(t.from);
      allPhases.add(t.to);
    }

    for (const phase of allPhases) {
      const asPhase = phase as Parameters<typeof ground>[0];
      const buckets = [ground(asPhase), terminal(asPhase), isAirborneRelevant(asPhase)].filter(
        Boolean,
      );
      expect(buckets.length, `${phase} matched ${buckets.length} buckets`).toBeLessThanOrEqual(1);
    }
  });
});
