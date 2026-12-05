# Scenario Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Scenario System Philosophy](#1-scenario-system-philosophy)
2. [Scenario Data Schema](#2-scenario-data-schema)
3. [Timetable Scheduling](#3-timetable-scheduling)
4. [Scenario Progression](#4-scenario-progression)
5. [Special Events](#5-special-events)
6. [Scenario Editor (Future)](#6-scenario-editor-future)
7. [Example Scenarios](#7-example-scenarios)

---

## 1. Scenario System Philosophy

### 1.1 Core Principles

| Principle | Description | Rationale |
|-----------|-------------|-----------|
| **Stage-Based Structure** | Fixed timetables with defined start/end conditions | Predictable, learnable progression |
| **Progressive Difficulty** | Gradually introduce complexity across scenarios | Skill building without overwhelming |
| **Replayability** | Same scenario can be played multiple times with same seed | Mastery through repetition |
| **Clear Objectives** | Each scenario has explicit success criteria | Players know what to aim for |

### 1.2 What We Simulate vs Abstract

| Aspect | Simulated Level | Abstraction |
|--------|----------------|-------------|
| **Traffic generation** | Fixed timetable (deterministic) | No random arrivals/departures in MVP |
| **Weather** | Constant conditions per scenario | Dynamic weather changes deferred to Phase 7+ |
| **Special events** | Scripted triggers at specific times | Random emergencies deferred to Phase 7+ |
| **Aircraft variety** | Limited types per scenario | Full fleet diversity in later phases |

---

## 2. Scenario Data Schema

### 2.1 Complete Scenario Definition

```typescript
interface ScenarioDefinition {
  // Identity
  id: string;                          // Unique identifier (e.g., "tutorial-01")
  name: string;                        // Display name
  nameJa?: string;                     // Japanese name
  
  // Description
  description: string;                 // Brief overview
  briefingText: string[];              // Multi-line briefing before scenario starts
  
  // Airport configuration
  airportId: string;                   // Reference to airport data file
  activeRunways: RunwayId[];           // Which runways are operational
  
  // Timing
  startTime: number;                   // Simulation time when scenario begins (seconds)
  endTime: number;                     // Simulation time when scenario ends (seconds)
  estimatedDurationMinutes: number;    // Expected playtime for UI display
  
  // Difficulty
  difficulty: 'tutorial' | 'easy' | 'medium' | 'hard' | 'expert';
  
  // Weather (constant for MVP)
  weather: WeatherState;
  
  // Aircraft schedule
  aircraftSchedule: AircraftScheduleEntry[];
  
  // Special events
  specialEvents?: SpecialEvent[];
  
  // Objectives
  objectives: ScenarioObjective[];
  
  // Success criteria
  successCriteria: SuccessCriteria;
  
  // Metadata
  tags: string[];                      // Categories (e.g., ["single-runway", "morning-ops"])
  prerequisites?: string[];            // IDs of scenarios that must be completed first
}

interface AircraftScheduleEntry {
  aircraftId: string;                  // Unique ID within scenario
  callsign: string;                    // Display callsign (e.g., "JAL123")
  airline: string;                     // Airline code (e.g., "JL")
  type: AircraftType;                  // 'A320', 'B777', 'E190', etc.
  
  // Operation type
  operation: 'DEPARTURE' | 'ARRIVAL';
  
  // Timing
  scheduledDeparture?: number;         // For departures: when should leave gate
  scheduledArrival?: number;           // For arrivals: when should arrive at runway
  
  // Initial state (for departures)
  initialGate?: GateId;                // Starting gate position
  
  // Route information (for future SID/STAR implementation)
  departureRoute?: string;             // SID name or custom route
  arrivalRoute?: string;               // STAR name or custom route
  
  // Special flags
  priority?: 'NORMAL' | 'HIGH' | 'EMERGENCY';
  fuelState?: 'FULL' | 'NORMAL' | 'LOW' | 'EMERGENCY';
}

interface WeatherState {
  visibility: number;                  // Meters (10000 = CAVOK)
  ceiling?: number;                    // Feet AGL (cloud base)
  windDirection: HeadingDegrees;       // Where wind is coming FROM
  windSpeed: SpeedKnots;
  temperature?: number;                // Celsius (affects performance slightly)
  conditions: 'CLEAR' | 'CLOUDY' | 'RAIN' | 'FOG' | 'SNOW';
}

interface ScenarioObjective {
  id: string;
  description: string;                 // What player must accomplish
  type: 'PRIMARY' | 'SECONDARY' | 'BONUS';
  completed: boolean;                  // Updated during gameplay
}

interface SuccessCriteria {
  minimumAircraftCompleted: number;    // Must complete at least N aircraft
  maximumSeparationViolations: number; // Can have at most N violations
  maximumDelayMinutes?: number;        // Optional: average delay limit
  requiredGrade?: 'S' | 'A' | 'B' | 'C'; // Optional: minimum grade required
}
```

### 2.2 Example Scenario Definition (Tutorial)

```json
{
  "id": "tutorial-01",
  "name": "First Shift",
  "nameJa": "初勤務",
  "description": "Learn basic ground and tower operations with three aircraft.",
  "briefingText": [
    "Welcome to your first shift at Sakura International Airport!",
    "You will manage three aircraft: two departures and one arrival.",
    "Follow the on-screen hints to complete each step.",
    "There is no time pressure—take as long as you need."
  ],
  
  "airportId": "sakura-international",
  "activeRunways": ["RWY34R"],
  
  "startTime": 0,
  "endTime": 1800,
  "estimatedDurationMinutes": 25,
  
  "difficulty": "tutorial",
  
  "weather": {
    "visibility": 10000,
    "windDirection": 270,
    "windSpeed": 10,
    "conditions": "CLEAR"
  },
  
  "aircraftSchedule": [
    {
      "aircraftId": "AC001",
      "callsign": "JAL123",
      "airline": "JL",
      "type": "A320",
      "operation": "DEPARTURE",
      "scheduledDeparture": 60,
      "initialGate": "GATE_5"
    },
    {
      "aircraftId": "AC002",
      "callsign": "ANA456",
      "airline": "NH",
      "type": "A320",
      "operation": "ARRIVAL",
      "scheduledArrival": 300
    },
    {
      "aircraftId": "AC003",
      "callsign": "JAL789",
      "airline": "JL",
      "type": "E190",
      "operation": "DEPARTURE",
      "scheduledDeparture": 600,
      "initialGate": "GATE_3"
    }
  ],
  
  "objectives": [
    {
      "id": "OBJ001",
      "description": "Complete pushback and taxi for JAL123",
      "type": "PRIMARY",
      "completed": false
    },
    {
      "id": "OBJ002",
      "description": "Issue takeoff clearance to JAL123",
      "type": "PRIMARY",
      "completed": false
    },
    {
      "id": "OBJ003",
      "description": "Land ANA456 safely on Runway 34R",
      "type": "PRIMARY",
      "completed": false
    },
    {
      "id": "OBJ004",
      "description": "Complete all three aircraft operations",
      "type": "PRIMARY",
      "completed": false
    }
  ],
  
  "successCriteria": {
    "minimumAircraftCompleted": 3,
    "maximumSeparationViolations": 0,
    "requiredGrade": "C"
  },
  
  "tags": ["tutorial", "single-runway", "beginner"],
  "prerequisites": []
}
```

---

## 3. Timetable Scheduling

### 3.1 Aircraft Spawning Logic

Aircraft are spawned according to their scheduled times:

```typescript
class ScenarioManager {
  private schedule: AircraftScheduleEntry[];
  private spawnedAircraft: Set<string> = new Set();
  
  update(currentTime: number): void {
    for (const entry of this.schedule) {
      // Skip if already spawned
      if (this.spawnedAircraft.has(entry.aircraftId)) continue;
      
      // Check if it's time to spawn this aircraft
      const shouldSpawn = this.shouldSpawnAircraft(entry, currentTime);
      
      if (shouldSpawn) {
        this.spawnAircraft(entry);
        this.spawnedAircraft.add(entry.aircraftId);
      }
    }
  }
  
  private shouldSpawnAircraft(entry: AircraftScheduleEntry, currentTime: number): boolean {
    if (entry.operation === 'DEPARTURE') {
      // Spawn departure aircraft slightly before scheduled departure time
      // (gives player time to prepare)
      const spawnTime = entry.scheduledDeparture! - 300; // 5 minutes early
      return currentTime >= spawnTime;
    } else {
      // Spawn arrival aircraft when entering controlled airspace
      // Estimate based on typical approach time (~15-20 minutes before landing)
      const spawnTime = entry.scheduledArrival! - 1200; // 20 minutes early
      return currentTime >= spawnTime;
    }
  }
  
  private spawnAircraft(entry: AircraftScheduleEntry): void {
    if (entry.operation === 'DEPARTURE') {
      this.simulationEngine.spawnAircraft({
        id: entry.aircraftId,
        callsign: entry.callsign,
        type: entry.type,
        phase: 'AT_GATE',
        gate: entry.initialGate,
      });
    } else {
      // Arrivals spawn at edge of controlled airspace
      const spawnPosition = this.calculateArrivalSpawnPosition(entry);
      
      this.simulationEngine.spawnAircraft({
        id: entry.aircraftId,
        callsign: entry.callsign,
        type: entry.type,
        phase: 'EN_ROUTE_ARRIVAL',
        position: spawnPosition,
        altitude: altitudeMSL(10000), // Typical arrival altitude
        speed: knots(280),            // Typical en-route speed
      });
    }
    
    this.eventBus.emit({
      type: 'AIRCRAFT_SPAWNED',
      aircraftId: entry.aircraftId,
      scheduledTime: entry.operation === 'DEPARTURE' 
        ? entry.scheduledDeparture 
        : entry.scheduledArrival,
    });
  }
}
```

### 3.2 Traffic Density Management

Control how many aircraft are active simultaneously:

```typescript
function calculateMaxConcurrentAircraft(scenario: ScenarioDefinition): number {
  // Base limit based on difficulty
  const baseLimits = {
    tutorial: 5,
    easy: 10,
    medium: 15,
    hard: 20,
    expert: 30,
  };
  
  return baseLimits[scenario.difficulty];
}

function checkSpawnCapacity(
  scenario: ScenarioDefinition,
  currentActiveAircraft: number
): boolean {
  const maxConcurrent = calculateMaxConcurrentAircraft(scenario);
  return currentActiveAircraft < maxConcurrent;
}
```

If spawning would exceed capacity, delay spawn until capacity frees up.

---

## 4. Scenario Progression

### 4.1 Completion Detection

Determine when scenario is complete:

```typescript
class ScenarioProgressTracker {
  checkCompletion(state: SimulationState): ScenarioCompletionStatus {
    const completedAircraft = state.aircraft.filter(ac => 
      ['EXITED_AIRSPACE', 'AT_GATE_COMPLETED'].includes(ac.phase)
    ).length;
    
    const criteria = state.scenario.successCriteria;
    
    // Check minimum aircraft requirement
    if (completedAircraft < criteria.minimumAircraftCompleted) {
      return {
        complete: false,
        reason: `Only ${completedAircraft}/${criteria.minimumAircraftCompleted} aircraft completed`,
      };
    }
    
    // Check separation violation limit
    const violations = state.safetyEvents.filter(e => e.type === 'SEPARATION_VIOLATION').length;
    if (violations > criteria.maximumSeparationViolations) {
      return {
        complete: false,
        reason: `Too many separation violations (${violations}/${criteria.maximumSeparationViolations})`,
      };
    }
    
    // Check time limit
    if (state.currentTime >= state.scenario.endTime) {
      // Time's up — evaluate final state
      return this.evaluateFinalState(state);
    }
    
    // All objectives met?
    const allObjectivesMet = state.scenario.objectives.every(obj => obj.completed);
    if (allObjectivesMet && completedAircraft === state.totalAircraftSpawned) {
      return { complete: true, reason: 'All objectives completed' };
    }
    
    return { complete: false, reason: null };
  }
  
  private evaluateFinalState(state: SimulationState): ScenarioCompletionStatus {
    const score = this.calculateScore(state);
    const grade = calculateGrade(score.overall);
    
    const requiredGrade = state.scenario.successCriteria.requiredGrade;
    if (requiredGrade && !gradeMeetsOrExceeds(grade, requiredGrade)) {
      return {
        complete: false,
        reason: `Final grade ${grade} below required ${requiredGrade}`,
      };
    }
    
    return { complete: true, reason: 'Scenario completed successfully' };
  }
}

function gradeMeetsOrExceeds(actual: Grade, required: Grade): boolean {
  const gradeOrder = ['F', 'D', 'C', 'B', 'A', 'S'];
  return gradeOrder.indexOf(actual) >= gradeOrder.indexOf(required);
}
```

### 4.2 Scenario End Conditions

Scenarios can end in multiple ways:

| Condition | Trigger | Outcome |
|-----------|---------|---------|
| **Success** | All objectives met, criteria satisfied | Show completion screen with score |
| **Failure** | Criteria not met (too many violations, incomplete) | Show failure screen with improvement suggestions |
| **Time expired** | `endTime` reached | Evaluate final state, determine pass/fail |
| **Player quit** | Player exits to menu | Save progress option (future feature) |

---

## 5. Special Events

### 5.1 Event Types

```typescript
interface SpecialEvent {
  id: string;
  triggerTime: number;                 // When event occurs (simulation seconds)
  
  type: 
    | 'WEATHER_CHANGE'                // Weather conditions change
    | 'RUNWAY_CLOSURE'                // Runway becomes unavailable temporarily
    | 'EMERGENCY_DECLARATION'         // Aircraft declares emergency
    | 'VIP_MOVEMENT'                  // Important passenger/aircraft
    | 'EQUIPMENT_FAILURE'             // Radio/nav failure (future)
    | 'RADIO_INTERFERENCE';           // Communication degradation (future)
  
  parameters: Record<string, any>;     // Event-specific data
  
  message?: string;                    // Radio announcement text
  requiresPlayerAction: boolean;       // Does player need to respond?
}
```

### 5.2 Example Special Events

#### Weather Change
```json
{
  "id": "EVT001",
  "triggerTime": 900,
  "type": "WEATHER_CHANGE",
  "parameters": {
    "newConditions": "RAIN",
    "visibilityReduction": 5000,
    "windIncrease": 15
  },
  "message": "Sakura Tower, weather update: rain, visibility 5km, wind 270 at 25 knots",
  "requiresPlayerAction": false
}
```

#### Runway Closure
```json
{
  "id": "EVT002",
  "triggerTime": 1200,
  "type": "RUNWAY_CLOSURE",
  "parameters": {
    "runwayId": "RWY34R",
    "closureReason": "Bird activity",
    "durationMinutes": 10
  },
  "message": "Sakura Tower, Runway 34R closed due to bird activity, estimated 10 minutes",
  "requiresPlayerAction": true
}
```

#### Emergency Declaration
```json
{
  "id": "EVT003",
  "triggerTime": 1500,
  "type": "EMERGENCY_DECLARATION",
  "parameters": {
    "aircraftId": "AC002",
    "emergencyType": "ENGINE_FAILURE",
    "passengers": 142,
    "fuelRemaining": 45
  },
  "message": "Mayday Mayday Mayday, ANA456 engine failure, requesting immediate landing",
  "requiresPlayerAction": true
}
```

### 5.3 Event Execution

```typescript
class SpecialEventManager {
  processEvents(currentTime: number): void {
    for (const event of this.scenario.specialEvents || []) {
      if (event.triggerTime <= currentTime && !event.executed) {
        this.executeEvent(event);
        event.executed = true;
      }
    }
  }
  
  private executeEvent(event: SpecialEvent): void {
    switch (event.type) {
      case 'WEATHER_CHANGE':
        this.applyWeatherChange(event.parameters);
        break;
        
      case 'RUNWAY_CLOSURE':
        this.closeRunway(event.parameters.runwayId, event.parameters.durationMinutes);
        break;
        
      case 'EMERGENCY_DECLARATION':
        this.handleEmergency(event.parameters);
        break;
    }
    
    // Broadcast event to UI and audio systems
    this.eventBus.emit({
      type: 'SPECIAL_EVENT_TRIGGERED',
      event,
    });
  }
}
```

---

## 6. Scenario Editor (Future)

### 6.1 Planned Features (Phase 8+)

| Feature | Description | Complexity |
|---------|-------------|------------|
| **Visual timeline editor** | Drag-and-drop aircraft placement on timeline | High |
| **Route designer** | Draw custom taxi routes, SID/STAR paths | Very High |
| **Weather simulator** | Configure dynamic weather patterns | Medium |
| **Event scripting** | Create custom special events with triggers | High |
| **Scenario sharing** | Export/import scenario files, community library | Medium |

### 6.2 Data Format for User-Created Scenarios

User scenarios use same JSON schema as built-in scenarios:

```typescript
// Validation ensures user-created scenarios are compatible
function validateUserScenario(data: unknown): ScenarioDefinition {
  return ScenarioDefinitionSchema.parse(data); // Zod validation
}

// Export format includes metadata
interface SharedScenario extends ScenarioDefinition {
  author: string;
  createdDate: string;
  version: string;
  downloadCount?: number;
  rating?: number;
}
```

---

## 7. Example Scenarios

### 7.1 Tutorial: "First Shift"
- **Difficulty:** Tutorial
- **Aircraft:** 3 (2 departures, 1 arrival)
- **Focus:** Learning basic commands and workflow
- **Special features:** On-screen hints, generous time margins

### 7.2 Easy: "Morning Operations"
- **Difficulty:** Easy  
- **Aircraft:** 6 (3 departures, 3 arrivals)
- **Focus:** Managing moderate traffic flow
- **Challenge:** Basic sequencing decisions

### 7.3 Medium: "Rush Hour"
- **Difficulty:** Medium
- **Aircraft:** 12 (6 departures, 6 arrivals)
- **Focus:** Peak traffic management
- **Challenge:** Tighter schedules, congestion avoidance

### 7.4 Hard: "Windy Day"
- **Difficulty:** Hard
- **Aircraft:** 15 (mixed operations)
- **Focus:** Weather effects on operations
- **Challenge:** Crosswind limitations, go-around decisions

### 7.5 Expert: "Emergency Response"
- **Difficulty:** Expert
- **Aircraft:** 20+ (high density)
- **Focus:** Handling multiple emergencies simultaneously
- **Challenge:** Engine failure, medical emergency, weather deterioration all at once

---

## Appendix A: Scenario Testing Strategy

### Unit Tests for Schedule Processing

```typescript
describe('Scenario timetable', () => {
  it('spawns aircraft at correct scheduled times', () => {
    const scenario = loadTestScenario('tutorial-01');
    const manager = new ScenarioManager(scenario);
    
    // Advance to just before first departure spawn time
    manager.update(59); // 59 seconds
    
    expect(manager.getSpawnedAircraftCount()).toBe(0);
    
    // Advance past spawn threshold
    manager.update(61); // 61 seconds
    
    expect(manager.getSpawnedAircraftCount()).toBe(1);
  });
});
```

### Integration Tests for Scenario Completion

```typescript
describe('Scenario completion detection', () => {
  it('marks scenario complete when all objectives met', () => {
    const engine = createSimulationEngine({ scenario: 'tutorial-01' });
    
    // Execute perfect gameplay sequence
    executePerfectTutorialSequence(engine);
    
    const status = engine.getScenarioProgressTracker().checkCompletion(engine.getState());
    
    expect(status.complete).toBe(true);
    expect(status.reason).toContain('All objectives completed');
  });
});
```

---

## Appendix B: Scenario Metadata for UI

Display scenario information in selection screen:

```
┌─────────────────────────────────────────┐
│ TUTORIAL SCENARIOS                      │
├─────────────────────────────────────────┤
│ ★ First Shift                           │
│   Learn basic ground and tower ops      │
│   Duration: ~25 min | Aircraft: 3       │
│   Difficulty: Beginner                  │
│   [START]                               │
├─────────────────────────────────────────┤
│ ☆ Morning Operations (Locked)           │
│   Complete First Shift to unlock        │
└─────────────────────────────────────────┘
```

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement scenario system in Phase 5, create tutorial and challenge scenarios, validate through playtesting