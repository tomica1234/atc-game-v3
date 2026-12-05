# Runway Operations Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Runway as Shared Resource](#1-runway-as-shared-resource)
2. [Runway Occupancy Tracking](#2-runway-occupancy-tracking)
3. [Sequencing Logic](#3-sequencing-logic)
4. [Takeoff Operations](#4-takeoff-operations)
5. [Landing Operations](#5-landing-operations)
6. [Mixed Mode Operations](#6-mixed-mode-operations)
7. [Runway Configuration Changes](#7-runway-configuration-changes)

---

## 1. Runway as Shared Resource

### 1.1 Core Concept

The runway is a **shared resource** that can only be used by one aircraft at a time for critical operations (takeoff roll, landing rollout). This creates the fundamental sequencing challenge in air traffic control.

| Operation | Runway Required? | Duration | Conflict Risk |
|-----------|-----------------|----------|---------------|
| **Taxi to holding point** | No | Variable | Low (ground separation rules apply) |
| **Hold short** | No | Variable | None (aircraft waiting) |
| **Line up and wait** | Yes (briefly) | 10-20 sec | Moderate |
| **Takeoff roll** | Yes | 30-45 sec | High |
| **Final approach** | Approaching yes | 2-3 min | High (spacing critical) |
| **Touchdown & rollout** | Yes | 40-60 sec | High |
| **Exit runway** | Briefly yes | 10-20 sec | Low |

### 1.2 Runway State Machine

```
AVAILABLE → OCCUPIED_BY_TAKEOFF → AVAILABLE
         ↘ OCCUPIED_BY_LANDING → AVAILABLE
         ↘ CLOSED (maintenance, weather, etc.)
```

```typescript
type RunwayState = 'AVAILABLE' | 'OCCUPIED' | 'CLOSED';

interface RunwayOccupancyState {
  runwayId: RunwayId;
  state: RunwayState;
  
  currentOccupant: AircraftId | null;
  occupancyStartTime: number | null;
  estimatedVacateTime: number | null;
  
  // Sequencing queues
  landingSequence: LandingQueueEntry[];   // Ordered list cleared to land
  departureQueue: DepartureQueueEntry[];  // Aircraft waiting for takeoff
  
  // Historical data
  lastVacatedTime: number | null;
  totalOccupancyMinutes: number;          // For efficiency metrics
}

interface LandingQueueEntry {
  aircraftId: AircraftId;
  clearedAt: number;                      // When landing clearance issued
  expectedTouchdownTime: number;          // Predicted touchdown
  spacingFromPredecessor: number;         // Seconds behind previous aircraft
}

interface DepartureQueueEntry {
  aircraftId: AircraftId;
  requestedAt: number;                    // When pilot requested departure
  readyForTakeoff: boolean;               // At holding point, engines running
}
```

---

## 2. Runway Occupancy Tracking

### 2.1 Occupancy Detection

Determine when an aircraft is "on the runway" based on position and phase:

```typescript
class RunwayController {
  updateOccupancy(aircraft: AircraftState): void {
    const runwayId = aircraft.assignedRunway;
    if (!runwayId) return;
    
    const state = this.getOrCreateState(runwayId);
    const isOnRunway = this.isAircraftOnRunway(aircraft, runwayId);
    
    // Transition: Not occupied → Occupied
    if (isOnRunway && !state.currentOccupant) {
      state.state = 'OCCUPIED';
      state.currentOccupant = aircraft.id;
      state.occupancyStartTime = this.clock.getTime();
      
      this.eventBus.emit({
        type: 'RUNWAY_OCCUPIED',
        runway: runwayId,
        aircraftId: aircraft.id,
      });
    }
    
    // Transition: Occupied → Not occupied
    if (!isOnRunway && state.currentOccupant === aircraft.id) {
      const occupancyDuration = this.clock.getTime() - (state.occupancyStartTime || 0);
      state.state = 'AVAILABLE';
      state.currentOccupant = null;
      state.occupancyStartTime = null;
      state.lastVacatedTime = this.clock.getTime();
      state.totalOccupancyMinutes += occupancyDuration / 60;
      
      this.eventBus.emit({
        type: 'RUNWAY_VACATED',
        runway: runwayId,
        aircraftId: aircraft.id,
        occupancyDurationSeconds: occupancyDuration,
      });
      
      // Process next in queue
      this.processNextInQueue(runwayId);
    }
  }
  
  private isAircraftOnRunway(aircraft: AircraftState, runwayId: RunwayId): boolean {
    const runway = this.getRunwayData(runwayId);
    
    // Phase-based check (most reliable)
    const runwayPhases = ['TAKEOFF_ROLL', 'LANDING_ROLL'];
    if (runwayPhases.includes(aircraft.phase)) return true;
    
    // Geometric check for taxiing/line-up operations
    return this.isPositionOverRunway(aircraft.position, runway);
  }
  
  private isPositionOverRunway(position: WorldPosition, runway: RunwayData): boolean {
    // Project position onto runway centerline axis
    const alongRunway = projectOntoRunwayAxis(position, runway.thresholdPosition, runway.centerlinePath);
    const crossTrack = calculateCrossTrackDistance(position, runway);
    
    return (
      alongRunway >= 0 && 
      alongRunway <= runway.lengthMeters && 
      Math.abs(crossTrack) <= runway.widthMeters / 2 + 10 // 10m tolerance
    );
  }
}
```

### 2.2 Estimated Vacate Time Prediction

Predict when current occupant will exit runway:

```typescript
function estimateVacateTime(
  aircraft: AircraftState,
  runway: RunwayData,
  profile: AircraftPerformanceProfile
): number {
  if (aircraft.phase === 'TAKEOFF_ROLL') {
    // Estimate remaining takeoff roll time
    const distanceRemaining = runway.lengthMeters - getDistanceTraveledOnRunway(aircraft, runway);
    const averageSpeedMPS = knotsToMPS(profile.takeoff.v2Speed);
    const timeToVr = (distanceRemaining / averageSpeedMPS);
    
    // Add rotation and initial climb time (~10 sec)
    return this.clock.getTime() + timeToVr + 10;
  }
  
  if (aircraft.phase === 'LANDING_ROLL') {
    // Estimate deceleration and exit taxiway selection
    const speedMPS = knotsToMPS(aircraft.speed);
    const decelRate = metersPerSecond(4.0); // Typical landing deceleration
    
    // Time to stop or reach exit taxiway
    const timeToStop = speedMPS / decelRate;
    const distanceToExit = findNearestExitTaxiway(aircraft.position, runway);
    const timeToExit = distanceToExit / speedMPS;
    
    return this.clock.getTime() + Math.min(timeToStop, timeToExit) + 15; // +15 sec buffer
  }
  
  // Default estimate for other phases
  return this.clock.getTime() + 60; // Assume 1 minute remaining
}
```

---

## 3. Sequencing Logic

### 3.1 Landing Sequence Management

Maintain ordered list of aircraft cleared to land:

```typescript
class LandingSequenceManager {
  private sequences: Map<RunwayId, LandingQueueEntry[]> = new Map();
  
  addToSequence(runwayId: RunwayId, aircraftId: AircraftId): void {
    const sequence = this.sequences.get(runwayId) || [];
    
    // Calculate required spacing based on wake category (future) or fixed interval
    const MIN_SPACING_SECONDS = 180; // 3 minutes for MVP
    
    const lastEntry = sequence[sequence.length - 1];
    const expectedSpacing = lastEntry 
      ? this.clock.getTime() - lastEntry.expectedTouchdownTime
      : MIN_SPACING_SECONDS;
    
    if (expectedSpacing < MIN_SPACING_SECONDS) {
      // Too close to predecessor, warn player
      this.eventBus.emit({
        type: 'LANDING_SPACING_WARNING',
        runway: runwayId,
        aircraftId,
        spacingSeconds: expectedSpacing,
        minimumRequired: MIN_SPACING_SECONDS,
      });
    }
    
    const entry: LandingQueueEntry = {
      aircraftId,
      clearedAt: this.clock.getTime(),
      expectedTouchdownTime: this.predictTouchdownTime(aircraftId),
      spacingFromPredecessor: expectedSpacing,
    };
    
    sequence.push(entry);
    this.sequences.set(runwayId, sequence);
  }
  
  getNextAircraft(runwayId: RunwayId): AircraftId | null {
    const sequence = this.sequences.get(runwayId) || [];
    return sequence[0]?.aircraftId || null;
  }
  
  removeFromSequence(runwayId: RunwayId, aircraftId: AircraftId): void {
    const sequence = this.sequences.get(runwayId) || [];
    const filtered = sequence.filter(e => e.aircraftId !== aircraftId);
    this.sequences.set(runwayId, filtered);
  }
}
```

### 3.2 Departure Queue Management

Track aircraft ready for departure:

```typescript
class DepartureQueueManager {
  private queues: Map<RunwayId, DepartureQueueEntry[]> = new Map();
  
  addToQueue(runwayId: RunwayId, aircraftId: AircraftId): void {
    const queue = this.queues.get(runwayId) || [];
    
    const entry: DepartureQueueEntry = {
      aircraftId,
      requestedAt: this.clock.getTime(),
      readyForTakeoff: false, // Will be set when reaches holding point
    };
    
    queue.push(entry);
    this.queues.set(runwayId, queue);
  }
  
  markReady(runwayId: RunwayId, aircraftId: AircraftId): void {
    const queue = this.queues.get(runwayId) || [];
    const entry = queue.find(e => e.aircraftId === aircraftId);
    if (entry) {
      entry.readyForTakeoff = true;
    }
  }
  
  getNextReadyAircraft(runwayId: RunwayId): AircraftId | null {
    const queue = this.queues.get(runwayId) || [];
    const readyEntry = queue.find(e => e.readyForTakeoff);
    return readyEntry?.aircraftId || null;
  }
}
```

### 3.3 Fair Sequencing Algorithm (Future Enhancement)

For advanced gameplay, implement fair sequencing considering multiple factors:

```typescript
function calculateSequencePriority(
  aircraft: AircraftState,
  context: SimulationContext
): number {
  let priority = 0;
  
  // Fuel emergency → highest priority
  if (aircraft.fuelState === 'EMERGENCY') {
    priority += 1000;
  } else if (aircraft.fuelState === 'LOW') {
    priority += 500;
  }
  
  // Schedule adherence
  const delay = this.clock.getTime() - aircraft.scheduledArrival;
  if (delay > 300) priority += 100; // Delayed > 5 min gets boost
  
  // Passengers with connections (future feature)
  if (aircraft.hasConnectingPassengers) {
    priority += 50;
  }
  
  // First-come-first-served baseline
  priority -= aircraft.arrivalTimeOffset; // Earlier arrivals get higher base priority
  
  return priority;
}
```

**MVP Decision:** Use simple first-come-first-served ordering. Advanced sequencing deferred to Phase 7+.

---

## 4. Takeoff Operations

### 4.1 Takeoff Clearance Validation

Before issuing takeoff clearance, validate all conditions:

```typescript
function validateTakeoffClearance(
  aircraft: AircraftState,
  runwayId: RunwayId,
  runwayController: RunwayController
): ValidationResult {
  const errors: ValidationError[] = [];
  
  // Check 1: Aircraft at holding point
  if (aircraft.phase !== 'WAITING_BEFORE_RUNWAY') {
    errors.push({
      code: 'NOT_AT_HOLDING_POINT',
      message: `Aircraft must be waiting before runway (current phase: ${aircraft.phase})`,
    });
  }
  
  // Check 2: Runway clear
  const occupancy = runwayController.getOccupancy(runwayId);
  if (occupancy.state === 'OCCUPIED') {
    errors.push({
      code: 'RUNWAY_OCCUPIED',
      message: `Runway ${runwayId} occupied by ${occupancy.currentOccupant}`,
    });
  }
  
  // Check 3: No landing traffic on final
  const landingSequence = runwayController.getLandingSequence(runwayId);
  const nextLanding = landingSequence[0];
  if (nextLanding) {
    const landingAc = getAircraft(nextLanding.aircraftId);
    if (landingAc.phase === 'FINAL_APPROACH') {
      errors.push({
        code: 'LANDING_TRAFFIC_ON_FINAL',
        message: `Landing traffic ${landingAc.callsign} on final approach`,
      });
    }
  }
  
  // Check 4: Weather within limits (future feature)
  // if (weather.visibility < minimums[runwayId]) { ... }
  
  return { valid: errors.length === 0, errors };
}
```

### 4.2 Takeoff Execution Flow

```
WAITING_BEFORE_RUNWAY 
    ↓ (player issues CLEAR_TAKEOFF)
TAKEOFF_ROLL (accelerate down runway)
    ↓ (reach Vr speed)
INITIAL_CLIMB (rotate, climb out)
    ↓ (exit controlled airspace or handoff to DEPARTURE)
EN_ROUTE_DEPARTURE / EXITED_AIRSPACE
```

**Key timing:**
- Acceleration from hold to Vr: ~30-40 seconds
- Rotation to 35 ft AGL: ~5-10 seconds  
- Climb to 3000 ft: ~2-3 minutes
- Total runway occupancy: ~45-60 seconds

---

## 5. Landing Operations

### 5.1 Landing Clearance Validation

```typescript
function validateLandingClearance(
  aircraft: AircraftState,
  runwayId: RunwayId,
  runwayController: RunwayController
): ValidationResult {
  const errors: ValidationError[] = [];
  
  // Check 1: On final approach
  if (aircraft.phase !== 'FINAL_APPROACH' && aircraft.phase !== 'APPROACH') {
    errors.push({
      code: 'NOT_ON_APPROACH',
      message: `Aircraft must be on approach (current phase: ${aircraft.phase})`,
    });
  }
  
  // Check 2: Stabilized approach
  const stability = checkApproachStability(aircraft);
  if (!stability.stable) {
    errors.push({
      code: 'UNSTABLE_APPROACH',
      message: `Approach unstable: ${stability.reasons.join(', ')}`,
      suggestion: 'Consider go-around instead of landing clearance',
    });
  }
  
  // Check 3: Proper spacing from predecessor
  const sequence = runwayController.getLandingSequence(runwayId);
  const predecessor = sequence[sequence.length - 1];
  if (predecessor) {
    const spacing = this.clock.getTime() - predecessor.expectedTouchdownTime;
    const MIN_SPACING = 180; // 3 minutes
    
    if (spacing < MIN_SPACING * 0.7) { // Allow 30% margin for warning
      errors.push({
        code: 'INSUFFICIENT_SPACING',
        message: `Only ${Math.round(spacing)} sec behind predecessor (minimum ${MIN_SPACING})`,
      });
    }
  }
  
  return { valid: errors.length === 0, errors };
}

function checkApproachStability(aircraft: AircraftState): ApproachStabilityCheck {
  const profile = getPerformanceProfile(aircraft.type);
  const reasons: string[] = [];
  
  // Criterion 1: On glide path
  const glidePathError = Math.abs(aircraft.altitude - calculateGlidePathAltitude(aircraft));
  if (glidePathError > altitudeFeetMSL(200)) {
    reasons.push(`Off glide path by ${Math.round(glidePathError)} ft`);
  }
  
  // Criterion 2: Speed within range
  const speedError = aircraft.speed - profile.approach.vrefSpeed;
  if (speedError < knots(-10) || speedError > knots(30)) {
    reasons.push(`Speed ${aircraft.speed} kt outside Vref ± range`);
  }
  
  // Criterion 3: Sink rate acceptable
  if (aircraft.verticalSpeed < verticalSpeedFPM(-1200)) {
    reasons.push(`Excessive sink rate: ${aircraft.verticalSpeed} fpm`);
  }
  
  // Criterion 4: Configuration stable (gear down, flaps landed)
  // Simplified for MVP: assume configuration always correct
  
  return {
    stable: reasons.length === 0,
    reasons,
  };
}
```

### 5.2 Landing Execution Flow

```
EN_ROUTE_ARRIVAL
    ↓ (descent clearance)
DESCENT
    ↓ (approach clearance)
APPROACH
    ↓ (stabilized + landing clearance)
FINAL_APPROACH
    ↓ (touchdown detected)
TOUCHDOWN
    ↓ (deceleration)
LANDING_ROLL
    ↓ (exit runway via taxiway)
TAXI_IN
    ↓ (arrive at gate)
AT_GATE_COMPLETED
```

**Key timing:**
- Final approach from 10 NM: ~3-4 minutes
- Touchdown to exit: ~60-90 seconds
- Exit to gate: ~3-5 minutes depending on distance

---

## 6. Mixed Mode Operations

### 6.1 Simultaneous Departure and Arrival

On a single runway, **mixed modes are prohibited** for safety:

```typescript
function canIssueTakeoffWithLandingTraffic(
  runwayId: RunwayId,
  runwayController: RunwayController
): boolean {
  const landingSequence = runwayController.getLandingSequence(runwayId);
  
  // Check if any aircraft is on final approach
  for (const entry of landingSequence) {
    const aircraft = getAircraft(entry.aircraftId);
    if (aircraft.phase === 'FINAL_APPROACH') {
      return false; // Cannot issue takeoff clearance
    }
  }
  
  // Check if runway currently occupied by landing aircraft
  const occupancy = runwayController.getOccupancy(runwayId);
  if (occupancy.currentOccupant) {
    const occupant = getAircraft(occupancy.currentOccupant);
    if (['LANDING_ROLL', 'TOUCHDOWN'].includes(occupant.phase)) {
      return false; // Runway in use for landing
    }
  }
  
  return true; // Safe to issue takeoff clearance
}
```

### 6.2 Transition Between Modes

When switching between arrival-heavy and departure-heavy periods:

```typescript
function manageModeTransition(
  runwayId: RunwayId,
  currentMode: 'ARRIVAL_HEAVY' | 'DEPARTURE_HEAVY' | 'BALANCED',
  trafficComposition: TrafficComposition
): RecommendedMode {
  const arrivalCount = trafficComposition.arrivals.length;
  const departureCount = trafficComposition.departures.length;
  
  if (arrivalCount > departureCount * 2) {
    return 'ARRIVAL_HEAVY'; // Prioritize landings
  } else if (departureCount > arrivalCount * 2) {
    return 'DEPARTURE_HEAVY'; // Prioritize departures
  } else {
    return 'BALANCED'; // Alternate between modes
  }
}
```

**MVP Note:** Mode management is implicit through player decisions. Explicit mode switching UI deferred to Phase 7+.

---

## 7. Runway Configuration Changes

### 7.1 Future: Weather-Dependent Runway Selection

In real operations, wind direction determines which runway is used:

```typescript
function selectActiveRunway(wind: WindState, availableRunways: RunwayData[]): RunwayId {
  // Find runway with smallest crosswind component
  let bestRunway = availableRunways[0];
  let minCrosswind = Infinity;
  
  for (const runway of availableRunways) {
    const crosswind = calculateCrosswindComponent(wind, runway.magneticHeading);
    
    if (Math.abs(crosswind) < Math.abs(minCrosswind)) {
      minCrosswind = crosswind;
      bestRunway = runway;
    }
  }
  
  // Check if crosswind within aircraft limits
  const maxCrosswind = knots(30); // Typical limit for narrow-body
  if (Math.abs(minCrosswind) > maxCrosswind) {
    throw new Error(`Crosswind ${minCrosswind} kt exceeds limits`);
  }
  
  return bestRunway.id;
}
```

**MVP Decision:** Fixed runway configuration. Dynamic selection deferred to Phase 7+ (weather features).

### 7.2 Future: Parallel Runway Operations

For airports with multiple parallel runways (e.g., Haneda 34L/34R):

```typescript
interface ParallelRunwayPair {
  leftRunway: RunwayId;
  rightRunway: RunwayId;
  separationMinNM: number; // Minimum lateral separation between approaches
}

function coordinateParallelApproaches(
  pair: ParallelRunwayPair,
  aircraft1: AircraftState,
  aircraft2: AircraftState
): boolean {
  // Ensure sufficient lateral separation during simultaneous approaches
  const lateralSeparation = calculateLateralSeparationOnApproach(aircraft1, aircraft2);
  
  return lateralSeparation >= pair.separationMinNM;
}
```

**MVP Decision:** Single runway only. Multi-runway support in Phase 6+.

---

## Appendix A: Runway Operations Testing

### Unit Tests for Occupancy Tracking

```typescript
describe('Runway occupancy tracking', () => {
  it('detects when aircraft enters runway during takeoff roll', () => {
    const controller = new RunwayController();
    
    const aircraft = createMockAircraft({
      id: 'AC001',
      phase: 'TAKEOFF_ROLL',
      assignedRunway: 'RWY34R',
      position: { x: 0, y: 0 }, // At runway threshold
    });
    
    controller.updateOccupancy(aircraft);
    
    const occupancy = controller.getOccupancy('RWY34R');
    expect(occupancy.state).toBe('OCCUPIED');
    expect(occupancy.currentOccupant).toBe('AC001');
  });
  
  it('emits RUNWAY_VACATED event when aircraft exits', () => {
    const controller = new RunwayController();
    let vacatedEventEmitted = false;
    
    controller.on('RUNWAY_VACATED', () => { vacatedEventEmitted = true; });
    
    // Aircraft starts on runway
    const aircraft = createMockAircraft({ phase: 'LANDING_ROLL' });
    controller.updateOccupancy(aircraft);
    
    // Aircraft exits runway (moves to taxiway)
    aircraft.position = { x: 2000, y: 500 }; // Off runway
    controller.updateOccupancy(aircraft);
    
    expect(vacatedEventEmitted).toBe(true);
  });
});
```

### Integration Tests for Sequencing

```typescript
describe('Landing sequence management', () => {
  it('maintains proper spacing between successive landings', () => {
    const engine = createSimulationEngine();
    
    // Clear three aircraft to land in succession
    engine.executeCommand({ type: 'CLEAR_TO_LAND', aircraftId: 'AC001', runway: 'RWY34R' });
    advanceSimulation(engine, 200); // 200 sec later
    
    engine.executeCommand({ type: 'CLEAR_TO_LAND', aircraftId: 'AC002', runway: 'RWY34R' });
    advanceSimulation(engine, 200);
    
    engine.executeCommand({ type: 'CLEAR_TO_LAND', aircraftId: 'AC003', runway: 'RWY34R' });
    
    // Verify spacing maintained
    const sequence = engine.getRunwayController().getLandingSequence('RWY34R');
    expect(sequence.length).toBe(3);
    expect(sequence[1].spacingFromPredecessor).toBeGreaterThanOrEqual(180);
    expect(sequence[2].spacingFromPredecessor).toBeGreaterThanOrEqual(180);
  });
});
```

---

## Appendix B: Runway Metrics Dashboard (Development)

Display real-time runway metrics for debugging:

```
┌─────────────────────────────────────────┐
│ RUNWAY 34R STATUS                        │
├─────────────────────────────────────────┤
│ State: OCCUPIED                          │
│ Current: JAL123 (landing rollout)        │
│ Est. vacate: 35 sec                      │
│                                         │
│ Landing Queue: 2 aircraft                │
│   1. ANA456 (on final, 2.1 NM)          │
│   2. NH789 (holding, waiting)           │
│                                         │
│ Departure Queue: 1 aircraft              │
│   1. JAL321 (ready at holding point)    │
│                                         │
│ Total occupancy today: 47 min            │
│ Average ROT: 52 sec                      │
└─────────────────────────────────────────┘
```

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement runway controller in Phase 4, validate through integration tests and playtesting