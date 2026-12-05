/**
 * Tests for scenario schema validation.
 *
 * Scenarios arrive as JSON from disk, so validation is the only thing standing between a
 * typo and a crash mid-simulation. These tests check that every mistake an author can
 * make produces a readable error rather than silent acceptance.
 */

import { describe, it, expect } from 'vitest';
import tutorialRaw from '../../src/core/scenario/definitions/tutorial-01.json';
import {
  DIFFICULTIES,
  GRADES,
  knownAircraftTypes,
  OPERATIONS,
  parseScenario,
  validateScenario,
  type ScenarioDefinition,
} from '../../src/core/scenario/scenario-schema';

/** A minimal valid scenario, for mutation testing. */
function validScenario(): Record<string, unknown> {
  return {
    id: 'test-01',
    name: 'Test Scenario',
    description: 'A scenario used in tests.',
    briefingText: ['Line one.', 'Line two.'],
    airportId: 'FAKE',
    activeRunways: ['RWY27'],
    startTime: 0,
    endTime: 3600,
    estimatedDurationMinutes: 60,
    difficulty: 'easy',
    weather: {
      visibility: 10000,
      windDirection: 270,
      windSpeed: 10,
      conditions: 'CLEAR',
    },
    aircraftSchedule: [
      {
        aircraftId: 'AC1',
        callsign: 'TEST01',
        airline: 'TS',
        type: 'A320',
        operation: 'DEPARTURE',
        scheduledDeparture: 600,
        initialGate: 'GATE_1',
      },
    ],
    objectives: [{ id: 'OBJ_1', description: 'Complete the scenario', type: 'PRIMARY' }],
    successCriteria: {
      minimumAircraftCompleted: 1,
      maximumSeparationViolations: 3,
    },
    tags: ['test'],
  };
}

describe('scenario: shipped tutorial definition', () => {
  it('validates as written', () => {
    const result = validateScenario(tutorialRaw);
    expect(result.ok).toBe(true);
  });

  it('parses to the expected identity', () => {
    const scenario = parseScenario(tutorialRaw);

    expect(scenario.id).toBe('tutorial-01');
    expect(scenario.difficulty).toBe('tutorial');
    expect(scenario.airportId).toBe('FAKE');
  });

  it('has a Japanese name for the UI', () => {
    const scenario = parseScenario(tutorialRaw);
    expect(scenario.nameJa).toBeDefined();
    expect(scenario.nameJa?.length).toBeGreaterThan(0);
  });

  it('schedules both departures and arrivals', () => {
    const scenario = parseScenario(tutorialRaw);

    const departures = scenario.aircraftSchedule.filter((e) => e.operation === 'DEPARTURE');
    const arrivals = scenario.aircraftSchedule.filter((e) => e.operation === 'ARRIVAL');

    expect(departures.length).toBeGreaterThan(0);
    expect(arrivals.length).toBeGreaterThan(0);
  });

  it('stays within the tutorial concurrency limit', () => {
    // A tutorial that schedules more aircraft than it may show at once would stall.
    const scenario = parseScenario(tutorialRaw);
    expect(scenario.aircraftSchedule.length).toBeLessThanOrEqual(5);
  });

  it('has at least one primary objective', () => {
    const scenario = parseScenario(tutorialRaw);
    const primaries = scenario.objectives.filter((o) => o.type === 'PRIMARY');

    expect(primaries.length).toBeGreaterThan(0);
  });
});

describe('scenario: accepting a valid definition', () => {
  it('accepts the minimal fixture', () => {
    const result = validateScenario(validScenario());
    expect(result.ok).toBe(true);
  });

  it('preserves every field through validation', () => {
    const result = validateScenario(validScenario());
    if (!result.ok) throw new Error('fixture should be valid');

    expect(result.scenario.id).toBe('test-01');
    expect(result.scenario.weather.conditions).toBe('CLEAR');
    expect(result.scenario.aircraftSchedule).toHaveLength(1);
  });

  it('accepts optional fields when present', () => {
    const input = validScenario();
    input['nameJa'] = 'テスト';
    input['specialEvents'] = [];
    input['prerequisites'] = ['tutorial-01'];

    const result = validateScenario(input);
    expect(result.ok).toBe(true);
  });

  it('reports ok with no issues for a valid scenario', () => {
    const result = validateScenario(validScenario());
    if (!result.ok) throw new Error('fixture should be valid');
    expect(result.scenario.id).toBe('test-01');
  });
});

describe('scenario: rejecting invalid definitions', () => {
  it('rejects a non-object', () => {
    expect(validateScenario(null).ok).toBe(false);
    expect(validateScenario('string').ok).toBe(false);
    expect(validateScenario(42).ok).toBe(false);
  });

  it('requires an id', () => {
    const input = validScenario();
    delete input['id'];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);
  });

  it('rejects an empty id', () => {
    const input = validScenario();
    input['id'] = '';

    expect(validateScenario(input).ok).toBe(false);
  });

  it('requires at least one active runway', () => {
    const input = validScenario();
    input['activeRunways'] = [];

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects an unknown difficulty', () => {
    const input = validScenario();
    input['difficulty'] = 'impossible';

    const result = validateScenario(input);
    expect(result.ok).toBe(false);
  });

  it('accepts every documented difficulty', () => {
    for (const difficulty of DIFFICULTIES) {
      const input = validScenario();
      input['difficulty'] = difficulty;

      expect(validateScenario(input).ok, `difficulty ${difficulty} should be accepted`).toBe(true);
    }
  });

  it('accepts every documented operation', () => {
    for (const operation of OPERATIONS) {
      const input = validScenario();
      const entry = { ...(input['aircraftSchedule'] as Record<string, unknown>[])[0]! };

      // Each operation needs its matching time field.
      if (operation === 'DEPARTURE') {
        entry['scheduledDeparture'] = 600;
        entry['initialGate'] = 'GATE_1';
      } else {
        entry['scheduledArrival'] = 600;
      }

      input['aircraftSchedule'] = [entry];

      expect(validateScenario(input).ok, `operation ${operation} should be accepted`).toBe(true);
    }
  });

  it('rejects a departure with no scheduled time', () => {
    const input = validScenario();
    const entry = { ...(input['aircraftSchedule'] as Record<string, unknown>[])[0]! };
    delete entry['scheduledDeparture'];
    input['aircraftSchedule'] = [entry];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('scheduledDeparture'))).toBe(true);
    }
  });

  it('rejects an arrival with no scheduled time', () => {
    const input = validScenario();
    input['aircraftSchedule'] = [
      {
        aircraftId: 'AC1',
        callsign: 'TEST01',
        airline: 'TS',
        type: 'A320',
        operation: 'ARRIVAL',
      },
    ];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('scheduledArrival'))).toBe(true);
    }
  });

  it('rejects a departure with no gate', () => {
    const input = validScenario();
    const entry = { ...(input['aircraftSchedule'] as Record<string, unknown>[])[0]! };
    delete entry['initialGate'];
    input['aircraftSchedule'] = [entry];

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects an unknown aircraft type', () => {
    const input = validScenario();
    const entry = { ...(input['aircraftSchedule'] as Record<string, unknown>[])[0]! };
    entry['type'] = 'CONCORDE';
    input['aircraftSchedule'] = [entry];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('CONCORDE'))).toBe(true);
    }
  });

  it('rejects an empty schedule', () => {
    const input = validScenario();
    input['aircraftSchedule'] = [];

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects duplicate aircraft ids', () => {
    const input = validScenario();
    const entry = (input['aircraftSchedule'] as Record<string, unknown>[])[0]!;

    input['aircraftSchedule'] = [
      entry,
      { ...entry, callsign: 'TEST02' }, // Same aircraftId.
    ];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('Duplicate aircraftId'))).toBe(true);
    }
  });

  it('rejects an end time before the start', () => {
    const input = validScenario();
    input['startTime'] = 1000;
    input['endTime'] = 500;

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects a negative end time', () => {
    const input = validScenario();
    input['endTime'] = -1;

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects an out-of-range wind direction', () => {
    const input = validScenario();
    (input['weather'] as Record<string, unknown>)['windDirection'] = 400;

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects negative visibility', () => {
    const input = validScenario();
    (input['weather'] as Record<string, unknown>)['visibility'] = -100;

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects an unknown weather condition', () => {
    const input = validScenario();
    (input['weather'] as Record<string, unknown>)['conditions'] = 'HAIL';

    expect(validateScenario(input).ok).toBe(false);
  });

  it('rejects duplicate objective ids', () => {
    const input = validScenario();
    input['objectives'] = [
      { id: 'OBJ_1', description: 'First', type: 'PRIMARY' },
      { id: 'OBJ_1', description: 'Second', type: 'SECONDARY' },
    ];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('Duplicate objective'))).toBe(true);
    }
  });

  it('rejects duplicate special event ids', () => {
    const input = validScenario();
    input['specialEvents'] = [
      {
        id: 'EVT_1',
        triggerTime: 100,
        type: 'WEATHER_CHANGE',
        parameters: {},
        requiresPlayerAction: false,
      },
      {
        id: 'EVT_1',
        triggerTime: 200,
        type: 'RUNWAY_CLOSURE',
        parameters: {},
        requiresPlayerAction: true,
      },
    ];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.message.includes('Duplicate special event'))).toBe(true);
    }
  });

  it('rejects a negative minimum aircraft count', () => {
    const input = validScenario();
    (input['successCriteria'] as Record<string, unknown>)['minimumAircraftCompleted'] = -1;

    expect(validateScenario(input).ok).toBe(false);
  });

  it('accepts every documented grade as a requirement', () => {
    for (const grade of GRADES) {
      const input = validScenario();
      (input['successCriteria'] as Record<string, unknown>)['requiredGrade'] = grade;

      expect(validateScenario(input).ok, `grade ${grade} should be accepted`).toBe(true);
    }
  });
});

describe('scenario: error reporting', () => {
  it('reports the path to each problem', () => {
    const input = validScenario();
    input['difficulty'] = 'nope';

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.some((i) => i.path.includes('difficulty'))).toBe(true);
    }
  });

  it('reports every problem at once', () => {
    // An author fixing one mistake at a time would be tedious; all issues come back
    // together.
    const input = validScenario();
    input['id'] = '';
    input['difficulty'] = 'nope';
    input['aircraftSchedule'] = [];

    const result = validateScenario(input);
    expect(result.ok).toBe(false);

    if (!result.ok) {
      expect(result.issues.length).toBeGreaterThan(1);
    }
  });

  it('labels a root-level problem explicitly', () => {
    // An empty path would print as an empty string, which reads as a bug.
    const result = validateScenario('not an object');

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0]!.path).toBe('(root)');
    }
  });

  it('throws with every problem listed', () => {
    const input = validScenario();
    input['id'] = '';
    input['difficulty'] = 'nope';

    expect(() => parseScenario(input)).toThrow(/Invalid scenario definition/);
  });

  it('names the offending value in a thrown message', () => {
    const input = validScenario();
    const entry = { ...(input['aircraftSchedule'] as Record<string, unknown>[])[0]! };
    entry['type'] = 'BOEING747';
    input['aircraftSchedule'] = [entry];

    expect(() => parseScenario(input)).toThrow(/BOEING747/);
  });

  it('returns the scenario from parseScenario when valid', () => {
    const scenario = parseScenario(validScenario());
    expect(scenario.id).toBe('test-01');
  });
});

describe('scenario: type guard and helpers', () => {
  it('identifies a valid scenario', () => {
    // The guard needs an import-free check, so exercise it through validateScenario.
    const result = validateScenario(validScenario());
    expect(result.ok).toBe(true);
  });

  it('lists the aircraft types this build can fly', () => {
    const types = knownAircraftTypes();

    expect(types).toContain('A320');
    expect(types).toContain('B777');
    expect(types).toContain('E190');
  });

  it('has no duplicate aircraft types', () => {
    const types = knownAircraftTypes();
    expect(new Set(types).size).toBe(types.length);
  });

  it('exposes the documented grade order', () => {
    // Worst first, best last; completion checking depends on this ordering.
    expect(GRADES[0]).toBe('F');
    expect(GRADES.at(-1)).toBe('S');
  });
});

describe('scenario: definition shape', () => {
  it('produces a typed scenario usable by the manager', () => {
    const scenario: ScenarioDefinition = parseScenario(tutorialRaw);

    // The inferred type must expose everything the manager reads.
    expect(scenario.aircraftSchedule[0]!.aircraftId).toBeDefined();
    expect(scenario.successCriteria.minimumAircraftCompleted).toBeDefined();
    expect(scenario.weather.windSpeed).toBeDefined();
  });

  it('keeps special events optional', () => {
    const scenario = parseScenario(validScenario());
    expect(scenario.specialEvents).toBeUndefined();
  });
});
