# Aircraft State Machine Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [State Machine Design Philosophy](#1-state-machine-design-philosophy)
2. [Flight Phase State Machine](#2-flight-phase-state-machine)
3. [Controller Assignment State Machine](#3-controller-assignment-state-machine)
4. [Clearance State Machine](#4-clearance-state-machine)
5. [State Transition Rules](#5-state-transition-rules)
6. [Event Emissions Per State](#6-event-emissions-per-state)
7. [Error Handling & Edge Cases](#7-error-handling--edge-cases)

---

## 1. State Machine Design Philosophy

### 1.1 Why Multiple State Machines?

Aircraft behavior is governed by **multiple orthogonal concerns**:
- What phase of flight are we in? (physics state)
- Who is controlling this aircraft? (responsibility state)
- What clearances have been issued? (permission state)

Trying to encode all of this in a single monolithic state enum leads to:
- Exponential state explosion (phase × controller × clearance combinations)
- Conflicting transitions (can't transition phase without checking clearance?)
- Hard-to-test logic (too many conditions per transition)

**Solution:** Separate into **independent, composable state machines**, each with clear responsibility.

### 1.2 State Machine Principles

| Principle | Description |
|-----------|-------------|
| **Single Responsibility** | Each machine tracks one aspect of aircraft status |
| **Explicit Transitions** | All transitions defined with conditions and actions |
| **Deterministic** | Same inputs always produce same state sequence |
| **Testable** | Each transition independently verifiable |
| **No Hidden State** | All relevant data visible in state object |

---

## 2. Flight Phase State Machine

### 2.1 Complete Phase Diagram

```
                                    ┌─────────────┐
                                    │   AT_GATE   │◄───────────────────┐
                                    └──────┬──────┘                    │
                                           │ pushback clearance        │
                                           ↓                           │
                                    ┌─────────────┐                    │
                              ┌─────│  PUSHBACK   │                     │
                              │     └──────┬──────┘                     │
                              │            │ complete                   │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │   TAXI_OUT  │◄──────┐             │
                              │     └──────┬──────┘       │             │
                              │            │              │             │
                              │            ↓              │             │
                              │     ┌──────────────────┐  │             │
                              │     │WAITING_BEFORE_RUNWAY│◄─┘          │
                              │     └──────┬───────────┘               │
                              │            │ takeoff clearance         │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │ TAKEOFF_ROLL│                     │
                              │     └──────┬──────┘                     │
                              │            │ Vr reached                 │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │INITIAL_CLIMB│                     │
                              │     └──────┬──────┘                     │
                              │            │ exit controlled airspace   │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │EXITED_AIRSPACE✓│                  │
                              │     └─────────────┘                     │
                              │                                        │
                              │     ┌─────────────┐                     │
                              │     │EN_ROUTE_ARRIVAL                   │
                              │     └──────┬──────┘                     │
                              │            │ descent clearance          │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │   DESCENT   │                     │
                              │     └──────┬──────┘                     │
                              │            │ approach clearance         │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │   APPROACH  │                     │
                              │     └──────┬──────┘                     │
                              │            │ stabilized + landing clr   │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │FINAL_APPROACH│                    │
                              │     └──────┬──────┘                     │
                              │            │ touchdown detected         │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │  TOUCHDOWN  │                     │
                              │     └──────┬──────┘                     │
                              │            │ decelerating               │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              │     │LANDING_ROLL │                     │
                              │     └──────┬──────┘                     │
                              │            │ exit runway                │
                              │            ↓                           │
                              │     ┌─────────────┐                     │
                              └─────│   TAXI_IN   │─────────────────────┘
                                    └──────┬──────┘
                                           │ arrive at gate
                                           ↓
                                    ┌─────────────────┐
                                    │AT_GATE_COMPLETED✓│
                                    └─────────────────┘

Special Transitions:
  FINAL_APPROACH ──go-around──→ GO_AROUND ──climb out──→ HOLDING or re-approach
  Any airborne phase ──emergency──→ CRASHED (terminal state)
```

### 2.2 Phase Definitions

| Phase | Description | Duration | Player Action Required |
|-------|-------------|----------|----------------------|
| **AT_GATE** | Aircraft parked at gate, engines off | Variable | None (waiting for pushback request) |
| **PUSHBACK** | Being pushed back from gate by tug | 30-60 sec | Issue pushback clearance |
| **TAXI_OUT** | Taxiing from gate to runway holding point | 2-5 min | Assign taxi route, manage congestion |
| **WAITING_BEFORE_RUNWAY** | Held short of runway, awaiting takeoff | Variable | Monitor spacing, issue takeoff clearance |
| **TAKEOFF_ROLL** | Accelerating down runway | 30-45 sec | Ensure runway clear before clearing |
| **INITIAL_CLIMB** | Climbing after takeoff, below 3000 ft AGL | 2-3 min | Handoff to DEPARTURE (future) |
| **EN_ROUTE_DEPARTURE** | Cruise flight after departure | Variable | Monitoring only (MVP) |
| **EXITED_AIRSPACE** | Departure complete, left controlled airspace | Terminal | None (aircraft removed) |
| **EN_ROUTE_ARRIVAL** | Cruise flight before arrival | Variable | Sequence with other arrivals |
| **DESCENT** | Descending from cruise to approach altitude | 5-10 min | Issue descent clearance, speed control |
| **APPROACH** | Established on instrument approach | 3-5 min | Monitor spacing, issue landing clearance |
| **FINAL_APPROACH** | On glide path, short final | 1-2 min | Decide: land or go-around |
| **TOUCHDOWN** | Moment of contact with runway | Instant | None (automatic transition) |
| **LANDING_ROLL** | Decelerating on runway after landing | 30-60 sec | Assign exit taxiway |
| **TAXI_IN** | Taxiing from runway to gate | 2-5 min | Assign taxi route to gate |
| **AT_GATE_COMPLETED** | Arrived at gate, scenario complete for this aircraft | Terminal | None (aircraft marked complete) |
| **GO_AROUND** | Aborted landing, climbing away | 2-5 min | Issue new clearance (re-approach or hold) |
| **HOLDING** | In holding pattern waiting for clearance | Variable | Release when conditions permit |
| **CRASHED** | Terminal failure state | Terminal | Game over / retry |

### 2.3 State Entry/Exit Conditions

Each phase has explicit entry and exit criteria:

```typescript
interface PhaseTransition {
  from: FlightPhase;
  to: FlightPhase;
  condition: (aircraft: AircraftState, context: SimulationContext) => boolean;
  action?: (aircraft: AircraftState) => AircraftState; // Optional state modification
  emitEvents?: SimulationEvent[]; // Events to emit on transition
}

const PHASE_TRANSITIONS: PhaseTransition[] = [
  {
    from: 'AT_GATE',
    to: 'PUSHBACK',
    condition: (ac, ctx) => ac.clearance?.type === 'PUSHBACK',
    action: (ac) => ({ ...ac, phase: 'PUSHBACK' }),
    emitEvents: [{ type: 'RADIO_MESSAGE', text: 'Pushback approved' }],
  },
  {
    from: 'PUSHBACK',
    to: 'TAXI_OUT',
    condition: (ac, ctx) => ac.pushbackComplete === true,
    action: (ac) => ({ ...ac, phase: 'TAXI_OUT' }),
    emitEvents: [{ type: 'AIRCRAFT_PHASE_CHANGED', oldPhase: 'PUSHBACK', newPhase: 'TAXI_OUT' }],
  },
  // ... all other transitions defined explicitly
];
```

---

## 3. Controller Assignment State Machine

### 3.1 Control Sections (Future Expansion)

For MVP, we combine TOWER + GROUND into single "local control" role. Future phases add specialization:

```typescript
type ControlSection = 
  | 'DELIVERY'    // Pre-departure clearance (Phase 6+)
  | 'GROUND'      // Taxi routing, pushback
  | 'TOWER'       // Takeoff/landing clearances
  | 'DEPARTURE'   // Climb vectors, handoff to center (Phase 7+)
  | 'APPROACH'    // Arrival sequencing, approach clearance (Phase 7+)
  | 'UNASSIGNED'; // Not yet under control (entering/leaving airspace)
```

### 3.2 Assignment Rules

| Phase | Assigned Controller | Rationale |
|-------|-------------------|-----------|
| AT_GATE | GROUND | Preparing for departure |
| PUSHBACK, TAXI_OUT | GROUND | Ground movement management |
| WAITING_BEFORE_RUNWAY | TOWER | Runway sequencing responsibility |
| TAKEOFF_ROLL, INITIAL_CLIMB | TOWER → DEPARTURE | Handoff after airborne |
| EN_ROUTE_DEPARTURE | DEPARTURE → AREA | En-route control |
| EN_ROUTE_ARRIVAL | APPROACH | Arrival management |
| DESCENT, APPROACH, FINAL_APPROACH | APPROACH → TOWER | Approach to tower handoff |
| TOUCHDOWN, LANDING_ROLL, TAXI_IN | TOWER → GROUND | Landing to ground handoff |
| AT_GATE_COMPLETED | UNASSIGNED | No longer under control |

### 3.3 Handoff Events

When control transfers between sections:

```typescript
interface HandoffEvent {
  type: 'CONTROL_HANDOFF';
  aircraftId: AircraftId;
  fromSection: ControlSection;
  toSection: ControlSection;
  timestamp: number;
}

// Example: Tower hands off to Departure after takeoff
simulationEngine.on('AIRCRAFT_PHASE_CHANGED', (event) => {
  if (event.newPhase === 'INITIAL_CLIMB' && event.oldPhase === 'TAKEOFF_ROLL') {
    emit({
      type: 'CONTROL_HANDOFF',
      aircraftId: event.aircraftId,
      fromSection: 'TOWER',
      toSection: 'DEPARTURE',
      timestamp: simulationEngine.getTime(),
    });
  }
});
```

---

## 4. Clearance State Machine

### 4.1 Clearance Types

```typescript
type ClearanceType =
  | { type: 'PUSHBACK'; direction: 'LEFT' | 'RIGHT'; issuedAt: number }
  | { type: 'TAXI'; route: TaxiNode[]; destination: string; issuedAt: number }
  | { type: 'TAKEOFF'; runway: RunwayId; issuedAt: number }
  | { type: 'LANDING'; runway: RunwayId; issuedAt: number }
  | { type: 'GO_AROUND'; issuedAt: number }
  | { type: 'HOLD_SHORT'; runway: RunwayId; issuedAt: number }
  | { type: 'CHANGE_HEADING'; heading: HeadingDegrees; issuedAt: number }
  | { type: 'CHANGE_ALTITUDE'; altitude: AltitudeFeetMSL; issuedAt: number }
  | { type: 'CHANGE_SPEED'; speed: SpeedKnots; issuedAt: number };

interface AircraftClearanceState {
  current: Clearance | null;           // Currently active clearance
  history: Clearance[];                // Past clearances (for audit trail)
  pendingRequest: PilotRequest | null; // What pilot is asking for
}
```

### 4.2 Clearance Validation Rules

Before issuing a clearance, validate against current state:

| Clearance | Valid In Phases | Invalid In Phases | Rejection Reason |
|-----------|----------------|-------------------|------------------|
| PUSHBACK | AT_GATE | Anywhere else | "Aircraft not at gate" |
| TAXI | PUSHBACK, TAXI_OUT, LANDING_ROLL, TAXI_IN | TAKEOFF_ROLL, FINAL_APPROACH | "Cannot taxi during this phase" |
| TAKEOFF | WAITING_BEFORE_RUNWAY | Anywhere else | "Aircraft not at holding point" |
| LANDING | FINAL_APPROACH (stabilized) | TAKEOFF_ROLL, AT_GATE | "Not on final approach" |
| GO_AROUND | FINAL_APPROACH, APPROACH | Already landed | "Aircraft already landed" |

### 4.3 Clearance Expiration & Cancellation

Clearances can expire or be cancelled:

```typescript
function checkClearanceValidity(aircraft: AircraftState): void {
  const clearance = aircraft.clearance;
  if (!clearance) return;
  
  // Check if clearance is still valid for current phase
  const validPhases = getValidPhasesForClearance(clearance.type);
  if (!validPhases.includes(aircraft.phase)) {
    // Clearance no longer valid (e.g., landed while holding short clearance active)
    revokeClearance(aircraft, 'Phase changed');
  }
  
  // Check timeout (e.g., takeoff clearance expires after 5 minutes if not executed)
  const age = simulationEngine.getTime() - clearance.issuedAt;
  if (age > CLEARANCE_TIMEOUT_SECONDS[clearance.type]) {
    revokeClearance(aircraft, 'Expired');
  }
}

function revokeClearance(aircraft: AircraftState, reason: string): void {
  aircraft.clearance = null;
  emit({
    type: 'RADIO_MESSAGE',
    text: `${aircraft.callsign}, disregard previous clearance. ${reason}.`,
  });
}
```

---

## 5. State Transition Rules

### 5.1 Atomic Transitions

All state changes happen **atomically** within a single tick:

```typescript
// ❌ BAD: Multiple separate updates (race condition risk)
aircraft.phase = 'TAKEOFF_ROLL';
aircraft.speed = knots(100);
aircraft.position = newPos;

// ✅ GOOD: Single atomic update
const newState: AircraftState = {
  ...aircraft,
  phase: 'TAKEOFF_ROLL',
  speed: knots(100),
  position: newPos,
};
this.aircraft.set(aircraft.id, newState);
```

### 5.2 Transition Guards

Each transition checks preconditions before allowing change:

```typescript
function canTransition(from: FlightPhase, to: FlightPhase, aircraft: AircraftState): boolean {
  const transition = PHASE_TRANSITIONS.find(t => t.from === from && t.to === to);
  
  if (!transition) {
    console.warn(`Invalid transition attempted: ${from} → ${to}`);
    return false;
  }
  
  return transition.condition(aircraft, this.context);
}

function attemptTransition(aircraftId: AircraftId, targetPhase: FlightPhase): boolean {
  const aircraft = this.aircraft.get(aircraftId);
  if (!aircraft) return false;
  
  if (!canTransition(aircraft.phase, targetPhase, aircraft)) {
    return false; // Transition blocked by guard condition
  }
  
  const transition = PHASE_TRANSITIONS.find(t => t.from === aircraft.phase && t.to === targetPhase)!;
  
  // Apply action if defined
  let updatedAircraft = aircraft;
  if (transition.action) {
    updatedAircraft = transition.action(aircraft);
  }
  
  // Emit events
  if (transition.emitEvents) {
    for (const event of transition.emitEvents) {
      this.queueEvent(event);
    }
  }
  
  // Update state atomically
  this.aircraft.set(aircraftId, updatedAircraft);
  return true;
}
```

### 5.3 Concurrent State Checks

Some transitions depend on external conditions (runway occupancy, weather):

```typescript
// Example: Can't transition to TAKEOFF_ROLL if runway occupied
{
  from: 'WAITING_BEFORE_RUNWAY',
  to: 'TAKEOFF_ROLL',
  condition: (ac, ctx) => {
    // Check 1: Has takeoff clearance?
    if (ac.clearance?.type !== 'TAKEOFF') return false;
    
    // Check 2: Is runway clear?
    const runwayOccupancy = ctx.runwayController.getOccupancy(ac.clearance.runway);
    if (runwayOccupancy.isOccupied) return false;
    
    // Check 3: Is preceding aircraft airborne?
    const precedingAircraft = runwayOccupancy.precedingAircraftId;
    if (precedingAircraft) {
      const prevAc = ctx.aircraft.get(precedingAircraft);
      if (prevAc && prevAc.phase !== 'INITIAL_CLIMB' && prevAc.phase !== 'EN_ROUTE_DEPARTURE') {
        return false; // Predecessor still on runway
      }
    }
    
    // All checks passed
    return true;
  },
}
```

---

## 6. Event Emissions Per State

### 6.1 Events by Phase Transition

| From → To | Events Emitted | Purpose |
|-----------|---------------|---------|
| AT_GATE → PUSHBACK | RADIO_MESSAGE ("pushback approved") | Confirm clearance to player |
| PUSHBACK → TAXI_OUT | AIRCRAFT_PHASE_CHANGED | UI update, log entry |
| WAITING_BEFORE_RUNWAY → TAKEOFF_ROLL | RADIO_MESSAGE ("cleared for takeoff"), RUNWAY_OCCUPIED | Acknowledge + resource lock |
| TAKEOFF_ROLL → INITIAL_CLIMB | AIRCRAFT_PHASE_CHANGED | Visual feedback (gear up, climb) |
| FINAL_APPROACH → TOUCHDOWN | RADIO_MESSAGE ("touchdown"), AIRCRAFT_PHASE_CHANGED | Critical milestone |
| Any → CRASHED | AIRCRAFT_CRASHED, SAFETY_VIOLATION | Game over trigger |

### 6.2 Periodic Events During Phases

Some phases emit periodic status events:

```typescript
// During HOLDING phase, emit fuel warning every 5 minutes
if (aircraft.phase === 'HOLDING') {
  const holdingDuration = simulationEngine.getTime() - aircraft.enteredHoldingTime;
  
  if (holdingDuration > 300 && !aircraft.fuelWarningIssued) {
    emit({
      type: 'FUEL_WARNING',
      aircraftId: aircraft.id,
      fuelRemaining: aircraft.fuelState.remaining,
      message: `${aircraft.callsign}, fuel low due to extended holding`,
    });
    aircraft.fuelWarningIssued = true;
  }
}
```

---

## 7. Error Handling & Edge Cases

### 7.1 Invalid State Detection

Detect and recover from inconsistent states:

```typescript
function validateAircraftState(aircraft: AircraftState): ValidationResult {
  const errors: string[] = [];
  
  // Check 1: Altitude sanity
  if (aircraft.altitude < altitudeMSL(0)) {
    errors.push(`Negative altitude: ${aircraft.altitude}`);
  }
  
  // Check 2: Speed within limits
  const profile = getPerformanceProfile(aircraft.type);
  if (aircraft.speed > knots(profile.vneMax)) {
    errors.push(`Speed exceeds Vne: ${aircraft.speed} > ${profile.vneMax}`);
  }
  
  // Check 3: Phase-clearance consistency
  if (aircraft.phase === 'TAKEOFF_ROLL' && aircraft.clearance?.type !== 'TAKEOFF') {
    errors.push(`In takeoff roll without takeoff clearance`);
  }
  
  // Check 4: Position within bounds
  if (!isWithinSimulationBounds(aircraft.position)) {
    errors.push(`Position out of bounds: ${JSON.stringify(aircraft.position)}`);
  }
  
  return { valid: errors.length === 0, errors };
}
```

### 7.2 Recovery Strategies

| Error Type | Recovery Action |
|------------|----------------|
| Negative altitude | Clamp to 0, log warning |
| Speed exceed limit | Clamp to Vne, log warning |
| Missing clearance for phase | Revoke phase change, request clarification |
| Out-of-bounds position | Teleport back to last valid position (emergency only) |
| Stuck in phase (timeout) | Force transition after 2x expected duration, log error |

### 7.3 Debug Mode Assertions

In development builds, enable strict assertions:

```typescript
if (process.env.NODE_ENV === 'development') {
  function assertValidTransition(from: FlightPhase, to: FlightPhase): void {
    const valid = PHASE_TRANSITIONS.some(t => t.from === from && t.to === to);
    if (!valid) {
      throw new Error(`Invalid state transition: ${from} → ${to}. This indicates a bug.`);
    }
  }
}
```

---

## Appendix A: State Machine Testing Strategy

### Unit Tests for Transitions

```typescript
describe('Flight phase transitions', () => {
  it('allows AT_GATE → PUSHBACK only with pushback clearance', () => {
    const aircraft = createTestAircraft({ phase: 'AT_GATE', clearance: null });
    
    expect(canTransition('AT_GATE', 'PUSHBACK', aircraft)).toBe(false);
    
    aircraft.clearance = { type: 'PUSHBACK', direction: 'LEFT', issuedAt: 0 };
    expect(canTransition('AT_GATE', 'PUSHBACK', aircraft)).toBe(true);
  });
  
  it('prevents TAKEOFF without clearance', () => {
    const aircraft = createTestAircraft({ 
      phase: 'WAITING_BEFORE_RUNWAY', 
      clearance: null 
    });
    
    expect(canTransition('WAITING_BEFORE_RUNWAY', 'TAKEOFF_ROLL', aircraft)).toBe(false);
  });
});
```

### Integration Tests for Full Lifecycle

```typescript
describe('Complete departure lifecycle', () => {
  it('transitions through all expected phases', () => {
    const engine = createSimulationEngine({ seed: 42 });
    engine.spawnAircraft({ type: 'A320', gate: 'GATE_5' });
    
    const observedPhases: FlightPhase[] = [];
    engine.on('AIRCRAFT_PHASE_CHANGED', (event) => {
      if (event.aircraftId === 'AC001') {
        observedPhases.push(event.newPhase);
      }
    });
    
    // Execute full departure sequence
    executeDepartureSequence(engine, 'AC001');
    
    // Verify correct phase sequence
    expect(observedPhases).toEqual([
      'PUSHBACK',
      'TAXI_OUT',
      'WAITING_BEFORE_RUNWAY',
      'TAKEOFF_ROLL',
      'INITIAL_CLIMB',
      'EXITED_AIRSPACE',
    ]);
  });
});
```

---

## Appendix B: Visualization Tool (Development)

Create a debug overlay showing current state machine status:

```
┌─────────────────────────────────────────┐
│ Aircraft: JAL123 (A320)                 │
│ Phase: WAITING_BEFORE_RUNWAY            │
│ Controller: TOWER                       │
│ Clearance: TAKEOFF (RWY 34R)           │
│ Time in phase: 45 sec                   │
│ Next expected: TAKEOFF_ROLL (when ready)│
└─────────────────────────────────────────┘
```

This helps developers understand state flow during testing.

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement state machine logic in Phase 2, write comprehensive transition tests