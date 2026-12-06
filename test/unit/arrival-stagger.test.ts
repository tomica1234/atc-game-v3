import { describe, it, expect } from 'vitest';
import { ScenarioManager } from '../../src/core/scenario/scenario-manager';
import { SAKURA_AIRPORT } from '../../src/core/airport/airport-data';
import type { AircraftScheduleEntry } from '../../src/core/scenario/scenario-schema';

function arrival(id: string, scheduledArrival: number): AircraftScheduleEntry {
  return {
    aircraftId: id,
    callsign: id,
    airline: 'JL',
    type: 'A320',
    operation: 'ARRIVAL',
    scheduledArrival,
    priority: 'NORMAL',
    fuelState: 'NORMAL',
  } as AircraftScheduleEntry;
}

describe('arrival placement stagger', () => {
  it('gives arrivals with different scheduled times different entry positions', () => {
    const manager = new ScenarioManager(
      {
        id: 'test',
        name: 'test',
        nameJa: 'test',
        description: 'test',
        briefingText: [],
        airportId: 'FAKE',
        activeRunways: ['RWY27'],
        startTime: 0,
        endTime: 3600,
        estimatedDurationMinutes: 60,
        difficulty: 'easy',
        weather: {
          visibility: 9999,
          windDirection: 270,
          windSpeed: 5,
          temperature: 15,
          conditions: 'CLEAR',
        },
        aircraftSchedule: [arrival('A1', 300), arrival('A2', 600)],
        objectives: [],
        successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 0 },
        tags: [],
      },
      { airport: SAKURA_AIRPORT },
    );

    const p1 = manager.placementFor(arrival('A1', 300));
    const p2 = manager.placementFor(arrival('A2', 600));

    // Different scheduled times must produce different spawn positions, otherwise
    // arrivals in the same window stack on one point and report zero separation.
    expect(p1.position.x === p2.position.x && p1.position.y === p2.position.y).toBe(false);
  });

  it('gives arrivals with identical scheduled times the same position', () => {
    const manager = new ScenarioManager(
      {
        id: 'test',
        name: 'test',
        nameJa: 'test',
        description: 'test',
        briefingText: [],
        airportId: 'FAKE',
        activeRunways: ['RWY27'],
        startTime: 0,
        endTime: 3600,
        estimatedDurationMinutes: 60,
        difficulty: 'easy',
        weather: {
          visibility: 9999,
          windDirection: 270,
          windSpeed: 5,
          temperature: 15,
          conditions: 'CLEAR',
        },
        aircraftSchedule: [arrival('A1', 300), arrival('A2', 300)],
        objectives: [],
        successCriteria: { minimumAircraftCompleted: 0, maximumSeparationViolations: 0 },
        tags: [],
      },
      { airport: SAKURA_AIRPORT },
    );

    const p1 = manager.placementFor(arrival('A1', 300));
    const p2 = manager.placementFor(arrival('A2', 300));

    expect(p1.position.x).toBe(p2.position.x);
    expect(p1.position.y).toBe(p2.position.y);
  });
});
