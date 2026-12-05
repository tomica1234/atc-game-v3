# ATC Command Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Command System Architecture](#1-command-system-architecture)
2. [Command Types & Definitions](#2-command-types--definitions)
3. [Command Validation Rules](#3-command-validation-rules)
4. [Radio Phraseology Standards](#4-radio-phraseology-standards)
5. [Command Execution Flow](#5-command-execution-flow)
6. [Error Handling & Rejection Messages](#6-error-handling--rejection-messages)
7. [UI Integration Patterns](#7-ui-integration-patterns)

---

## 1. Command System Architecture

### 1.1 Design Principles

| Principle | Description |
|-----------|-------------|
| **Type-Safe** | All commands are discriminated unions with compile-time checking |
| **Validated Before Execution** | Commands checked against aircraft state before processing |
| **Explicit Rejection** | Invalid commands return clear rejection reasons, never silent failures |
| **Audit Trail** | All commands logged for replay and debugging |
| **Idempotent Where Possible** | Same command twice shouldn't cause double-execution bugs |

### 1.2 Command Flow Diagram

```
Player Action (UI Button Click)
        ↓
React Component Dispatches to Zustand Store
        ↓
Zustand Action Sends via CommandBus.send(command)
        ↓
CommandBus Validates:
  • Aircraft exists?
  • Command legal in current phase?
  • Required clearances present?
  • No conflicting commands pending?
        ↓
If Valid → SimulationEngine.executeCommand()
  • Update aircraft state atomically
  • Emit events (RADIO_MESSAGE, PHASE_CHANGED, etc.)
  • Queue for next tick processing
        ↓
If Invalid → Return CommandResult with rejection reason
  • UI displays error message
  • No state change occurs
```

### 1.3 Command Bus Interface

```typescript
interface CommandBus {
  /**
   * Send a command to the simulation engine.
   * Returns immediately with success/failure status.
   */
  send(command: ATCCommand): CommandResult;
  
  /**
   * Subscribe to command execution results (for logging/analytics).
   */
  onExecuted(handler: (result: CommandExecutionResult) => void): Unsubscribe;
}

interface CommandResult {
  success: boolean;
  reason?: string;           // Human-readable rejection reason
  errorCode?: string;        // Machine-readable error code
  events?: SimulationEvent[]; // Side effects generated on success
}

interface CommandExecutionResult extends CommandResult {
  command: ATCCommand;
  timestamp: number;
  aircraftId?: AircraftId;
}
```

---

## 2. Command Types & Definitions

### 2.1 Complete Command Catalog (MVP)

```typescript
type ATCCommand =
  // Ground Operations
  | { type: 'PUSHBACK_APPROVED'; aircraftId: AircraftId; direction: 'LEFT' | 'RIGHT' }
  | { type: 'TAXI_CLEARANCE'; aircraftId: AircraftId; route: TaxiNode[]; destination: string }
  | { type: 'HOLD_SHORT'; aircraftId: AircraftId; runway: RunwayId }
  | { type: 'CANCEL_HOLD_SHORT'; aircraftId: AircraftId }
  
  // Takeoff Operations
  | { type: 'CLEAR_TAKEOFF'; aircraftId: AircraftId; runway: RunwayId; wind?: WindInfo }
  | { type: 'LINE_UP_AND_WAIT'; aircraftId: AircraftId; runway: RunwayId }
  
  // Landing Operations
  | { type: 'CLEAR_TO_LAND'; aircraftId: AircraftId; runway: RunwayId; wind?: WindInfo }
  | { type: 'GO_AROUND'; aircraftId: AircraftId }
  
  // Flight Control (Future: Phase 6+)
  | { type: 'CHANGE_HEADING'; aircraftId: AircraftId; heading: HeadingDegrees }
  | { type: 'CHANGE_ALTITUDE'; aircraftId: AircraftId; altitude: AltitudeFeetMSL }
  | { type: 'CHANGE_SPEED'; aircraftId: AircraftId; speed: SpeedKnots }
  | { type: 'DESCEND_AND_MAINTAIN'; aircraftId: AircraftId; altitude: AltitudeFeetMSL }
  | { type: 'CLIMB_AND_MAINTAIN'; aircraftId: AircraftId; altitude: AltitudeFeetMSL }
  
  // Sequencing & Flow Management
  | { type: 'HOLD_POSITION'; aircraftId: AircraftId; position: WorldPosition }
  | { type: 'RESUME_NORMAL_OPERATION'; aircraftId: AircraftId }
  | { type: 'VECTOR_FOR_APPROACH'; aircraftId: AircraftId; interceptHeading: HeadingDegrees }
  
  // Information & Coordination
  | { type: 'REQUEST_WX_INFO'; aircraftId: AircraftId }
  | { type: 'PROVIDE_TRAFFIC_INFO'; aircraftId: AircraftId; trafficDescription: string };
```

### 2.2 Command Details

#### PUSHBACK_APPROVED
```typescript
{
  type: 'PUSHBACK_APPROVED',
  aircraftId: 'AC001',
  direction: 'LEFT' | 'RIGHT'
}
```
**Valid In:** AT_GATE  
**Invalid In:** Any other phase  
**Side Effects:**
- Aircraft begins moving backward from gate
- Engine start sequence initiated (visual only)
- Radio message: "Japan Air 123, pushback approved, turn left"

#### TAXI_CLEARANCE
```typescript
{
  type: 'TAXI_CLEARANCE',
  aircraftId: 'AC001',
  route: [
    { node: 'GATE_5_EXIT', taxiway: 'A' },
    { node: 'INT_A_B', taxiway: 'B' },
    { node: 'RWY34R_HOLDING', taxiway: 'H' }
  ],
  destination: 'RWY34R_HOLDING'
}
```
**Valid In:** PUSHBACK (after complete), TAXI_OUT, LANDING_ROLL, TAXI_IN  
**Invalid In:** TAKEOFF_ROLL, FINAL_APPROACH, airborne phases  
**Side Effects:**
- Aircraft follows assigned taxi route
- Pathfinding calculates smooth trajectory along taxiway centerlines
- Radio message: "Japan Air 123, taxi to Runway 34R holding point via Alpha, Bravo, Hotel"

#### CLEAR_TAKEOFF
```typescript
{
  type: 'CLEAR_TAKEOFF',
  aircraftId: 'AC001',
  runway: 'RWY34R',
  wind: { direction: degrees(270), speed: knots(10) }
}
```
**Valid In:** WAITING_BEFORE_RUNWAY (with hold short cleared)  
**Invalid In:** Anywhere else, or if runway occupied  
**Preconditions Checked:**
- ✅ Aircraft at holding point (not taxiing)
- ✅ Runway clear of preceding aircraft
- ✅ No conflicting landing traffic on final
- ✅ Weather within limits (future feature)

**Side Effects:**
- Phase transitions to TAKEOFF_ROLL
- Acceleration begins
- Radio message: "Japan Air 123, wind 270 at 10, Runway 34R, cleared for takeoff"
- Event: RUNWAY_OCCUPIED emitted

#### CLEAR_TO_LAND
```typescript
{
  type: 'CLEAR_TO_LAND',
  aircraftId: 'AC002',
  runway: 'RWY34R',
  wind: { direction: degrees(270), speed: knots(10) }
}
```
**Valid In:** FINAL_APPROACH (stabilized on glide path)  
**Invalid In:** Before final approach, after touchdown  
**Preconditions Checked:**
- ✅ Aircraft on correct glide path (within tolerance)
- ✅ Speed within Vref + 20/-5 knots
- ✅ Configuration stable (gear down, flaps landed)
- ✅ Runway clear (no preceding aircraft still landing rolling)

**Side Effects:**
- Continues approach to touchdown
- Radio message: "Japan Air 456, wind 270 at 10, Runway 34R, cleared to land"

#### GO_AROUND
```typescript
{
  type: 'GO_AROUND',
  aircraftId: 'AC002'
}
```
**Valid In:** FINAL_APPROACH, APPROACH  
**Invalid In:** Already landed, during takeoff roll  
**Side Effects:**
- Phase transitions to GO_AROUND
- Full power applied, climb initiated
- Radio message: "Japan Air 456, go around"
- Scoring note: Safety-motivated go-arounds incur minimal penalty

---

## 3. Command Validation Rules

### 3.1 Validation Pipeline

Every command passes through this validation chain:

```typescript
function validateCommand(command: ATCCommand): ValidationResult {
  const errors: ValidationError[] = [];
  
  // Step 1: Aircraft existence check
  const aircraft = simulationEngine.getAircraft(command.aircraftId);
  if (!aircraft) {
    errors.push({
      code: 'AIR_CRAFT_NOT_FOUND',
      message: `Aircraft ${command.aircraftId} not found`,
    });
    return { valid: false, errors };
  }
  
  // Step 2: Phase compatibility check
  const validPhases = getValidPhasesForCommand(command.type);
  if (!validPhases.includes(aircraft.phase)) {
    errors.push({
      code: 'INVALID_PHASE',
      message: `Cannot ${command.type.toLowerCase()} while in phase: ${aircraft.phase}`,
      expectedPhases: validPhases,
    });
  }
  
  // Step 3: Clearance dependency check
  const requiredClearance = getRequiredClearanceForCommand(command.type);
  if (requiredClearance && aircraft.clearance?.type !== requiredClearance) {
    errors.push({
      code: 'MISSING_CLEARANCE',
      message: `Requires ${requiredClearance} clearance before this command`,
    });
  }
  
  // Step 4: External condition check (runway occupancy, weather, etc.)
  const externalCheck = checkExternalConditions(command, aircraft);
  if (!externalCheck.passed) {
    errors.push(externalCheck.error);
  }
  
  // Step 5: Conflict detection (pending commands, duplicate instructions)
  const conflictCheck = detectConflicts(command);
  if (conflictCheck.hasConflict) {
    errors.push(conflictCheck.error);
  }
  
  return { valid: errors.length === 0, errors };
}
```

### 3.2 Validation Error Codes

| Code | Description | Example Message |
|------|-------------|-----------------|
| `AIR_CRAFT_NOT_FOUND` | Aircraft ID doesn't exist | "Aircraft AC999 not found in simulation" |
| `INVALID_PHASE` | Command illegal in current phase | "Cannot clear for takeoff while taxiing" |
| `MISSING_CLEARANCE` | Prerequisite clearance not issued | "Must issue pushback clearance before taxi" |
| `RUNWAY_OCCUPIED` | Runway not available | "Runway 34R occupied by JAL123 (landing)" |
| `UNSTABLE_APPROACH` | Aircraft not stabilized for landing | "Aircraft too fast/unstable for landing clearance" |
| `DUPLICATE_COMMAND` | Same command already pending | "Takeoff clearance already issued, awaiting execution" |
| `WEATHER_BELOW_MINIMUMS` | Conditions below limits (future) | "Visibility below minimums for this runway" |

### 3.3 Phase-Command Compatibility Matrix

| Command | AT_GATE | PUSHBACK | TAXI_OUT | WAITING_BEFORE_RUNWAY | TAKEOFF_ROLL | INITIAL_CLIMB | EN_ROUTE | DESCENT | APPROACH | FINAL_APPROACH | TOUCHDOWN | LANDING_ROLL | TAXI_IN |
|---------|---------|----------|----------|----------------------|--------------|---------------|----------|---------|----------|----------------|-----------|--------------|---------|
| PUSHBACK_APPROVED | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| TAXI_CLEARANCE | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ |
| HOLD_SHORT | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| CLEAR_TAKEOFF | ❌ | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| CLEAR_TO_LAND | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ |
| GO_AROUND | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ |

---

## 4. Radio Phraseology Standards

### 4.1 ICAO Standard Phraseology (English)

All radio communications follow ICAO standard phraseology for realism and educational value:

#### Takeoff Clearance
```
"[Callsign], wind [DDD] at [SS] knots, Runway [XX], cleared for takeoff"

Example: "Japan Air 123, wind 270 at 10 knots, Runway 34R, cleared for takeoff"
```

#### Landing Clearance
```
"[Callsign], wind [DDD] at [SS] knots, Runway [XX], cleared to land"

Example: "Japan Air 456, wind 270 at 10 knots, Runway 34R, cleared to land"
```

#### Taxi Clearance
```
"[Callsign], taxi to [destination] via [taxiway letters]"

Example: "Japan Air 123, taxi to Runway 34R holding point via Alpha, Bravo, Hotel"
```

#### Pushback Clearance
```
"[Callsign], pushback approved, turn [LEFT/RIGHT]"

Example: "Japan Air 123, pushback approved, turn left"
```

#### Go-Around Instruction
```
"[Callsign], go around"

Example: "Japan Air 456, go around"
```

#### Hold Short Instruction
```
"[Callsign], hold short of Runway [XX]"

Example: "Japan Air 789, hold short of Runway 34R"
```

### 4.2 Pilot Readback Simulation

Pilots repeat back critical clearances (adds realism):

```typescript
// After issuing clearance, simulate pilot readback after 1-2 seconds
setTimeout(() => {
  emit({
    type: 'RADIO_MESSAGE',
    from: 'PILOT',
    to: 'CONTROLLER',
    text: `${callsign}, cleared for takeoff Runway 34R`,
    isReadback: true,
  });
}, 1500);
```

**Readback rules:**
- ✅ Correct readback confirms clearance understood
- ⚠️ Incorrect readback triggers clarification request
- ❌ No readback within 5 seconds → controller repeats instruction

### 4.3 Non-Standard Communications

Some communications don't follow strict phraseology:

| Situation | Example | Notes |
|-----------|---------|-------|
| Internal coordination | "Tower, JAL123 holding short, ready for departure" | Pilot-initiated, not controller instruction |
| Information requests | "Request taxi clearance to Gate 12" | Pilot asking, not being told |
| Weather reports | "Wind 270 at 12 knots, CAVOK" | Automated or manual report |

---

## 5. Command Execution Flow

### 5.1 Synchronous Validation, Asynchronous Execution

Commands are **validated synchronously** but **executed asynchronously** (next tick):

```typescript
class SimulationEngine {
  private commandQueue: ATCCommand[] = [];
  
  executeCommand(command: ATCCommand): CommandResult {
    // Step 1: Synchronous validation (immediate feedback)
    const validation = validateCommand(command);
    
    if (!validation.valid) {
      return {
        success: false,
        reason: validation.errors.map(e => e.message).join('; '),
        errorCode: validation.errors[0].code,
      };
    }
    
    // Step 2: Queue for next tick (async execution)
    this.commandQueue.push(command);
    
    return {
      success: true,
      events: [], // Events will be emitted during tick processing
    };
  }
  
  update(dt: number): void {
    // Process queued commands at start of tick
    for (const command of this.commandQueue) {
      this.processCommand(command);
    }
    this.commandQueue = [];
    
    // ... rest of simulation update
  }
  
  private processCommand(command: ATCCommand): void {
    switch (command.type) {
      case 'CLEAR_TAKEOFF':
        this.handleClearTakeoff(command);
        break;
      case 'TAXI_CLEARANCE':
        this.handleTaxiClearance(command);
        break;
      // ... other command handlers
    }
  }
}
```

**Why async?** Ensures all state changes happen at consistent tick boundaries, avoiding race conditions.

### 5.2 Command Handler Example

```typescript
private handleClearTakeoff(command: Extract<ATCCommand, { type: 'CLEAR_TAKEOFF' }>): void {
  const aircraft = this.aircraft.get(command.aircraftId);
  if (!aircraft) return; // Should have been caught by validation
  
  // Update aircraft state atomically
  const updatedAircraft: AircraftState = {
    ...aircraft,
    clearance: { type: 'TAKEOFF', runway: command.runway, issuedAt: this.clock.getTime() },
    phase: 'TAKEOFF_ROLL',
  };
  
  this.aircraft.set(command.aircraftId, updatedAircraft);
  
  // Emit events
  this.queueEvent({
    type: 'RADIO_MESSAGE',
    from: 'TOWER',
    to: aircraft.callsign,
    text: `${aircraft.callsign}, wind ${command.wind.direction} at ${command.wind.speed} knots, Runway ${command.runway}, cleared for takeoff`,
  });
  
  this.queueEvent({
    type: 'AIRCRAFT_PHASE_CHANGED',
    aircraftId: command.aircraftId,
    oldPhase: 'WAITING_BEFORE_RUNWAY',
    newPhase: 'TAKEOFF_ROLL',
  });
  
  this.queueEvent({
    type: 'RUNWAY_OCCUPIED',
    runway: command.runway,
    aircraftId: command.aircraftId,
  });
}
```

---

## 6. Error Handling & Rejection Messages

### 6.1 User-Friendly Rejection Messages

Rejections should be **clear, actionable, and educational**:

| Technical Error | User-Facing Message | Improvement Suggestion |
|----------------|---------------------|------------------------|
| `INVALID_PHASE: Cannot CLEAR_TAKEOFF in TAXI_OUT` | "Cannot clear for takeoff while taxiing. Wait until aircraft reaches holding point." | Highlight holding point location on map |
| `RUNWAY_OCCUPIED: Runway 34R occupied` | "Runway 34R is occupied by JAL123 (landing). Wait for runway to clear." | Show preceding aircraft position and ETA |
| `MISSING_CLEARANCE: Requires PUSHBACK before TAXI` | "Issue pushback clearance first. Aircraft must leave gate before taxiing." | Auto-suggest next logical command |

### 6.2 Rejection Message Format

```typescript
interface RejectionMessage {
  title: string;           // Short headline
  detail: string;          // Full explanation
  suggestion?: string;     // What player should do instead
  relatedAircraft?: AircraftId; // If conflict involves another aircraft
}

// Example usage in UI:
{
  title: "Cannot Clear for Takeoff",
  detail: "Aircraft JAL123 is still taxiing to holding point.",
  suggestion: "Wait until aircraft reaches 'WAITING_BEFORE_RUNWAY' status, then issue takeoff clearance.",
  relatedAircraft: "AC001"
}
```

### 6.3 Warning vs Error Distinction

| Severity | When Used | UI Treatment |
|----------|-----------|--------------|
| **INFO** | Informational (readback received) | Blue text, no interruption |
| **WARNING** | Potential issue but not blocking (separation decreasing) | Yellow highlight, audio cue |
| **ERROR** | Command rejected, action required | Red highlight, modal dialog if critical |
| **CRITICAL** | Safety violation imminent | Flashing alert, mandatory acknowledgment |

---

## 7. UI Integration Patterns

### 7.1 Command Button States

Control panel buttons reflect command availability:

```typescript
interface CommandButtonState {
  enabled: boolean;        // Can this command be issued right now?
  reason?: string;         // Why is it disabled?
  icon: string;            // Visual identifier
  label: string;           // Button text
  shortcut?: string;       // Keyboard shortcut (e.g., "T" for takeoff)
}

// Example for selected aircraft in WAITING_BEFORE_RUNWAY phase:
const buttons: CommandButtonState[] = [
  { enabled: true, icon: '✈️', label: 'Clear Takeoff', shortcut: 'T' },
  { enabled: false, reason: 'Aircraft not at holding point', icon: '🛫', label: 'Line Up & Wait' },
  { enabled: true, icon: '⏸️', label: 'Hold Short', shortcut: 'H' },
];
```

### 7.2 Command History Display

Show recent commands issued for audit trail:

```
┌─────────────────────────────────────────┐
│ Recent Commands (JAL123)                │
├─────────────────────────────────────────┤
│ 14:32:15  PUSHBACK_APPROVED (LEFT)      │
│ 14:33:02  TAXI_CLEARANCE (via A, B, H)  │
│ 14:35:47  HOLD_SHORT (RWY 34R)          │
│ 14:36:20  CLEAR_TAKEOFF (RWY 34R)       │
└─────────────────────────────────────────┘
```

### 7.3 Context-Sensitive Help

Tooltips explain commands based on current context:

```typescript
function getCommandTooltip(commandType: string, aircraftPhase: FlightPhase): string {
  switch (commandType) {
    case 'CLEAR_TAKEOFF':
      if (aircraftPhase === 'WAITING_BEFORE_RUNWAY') {
        return 'Issue takeoff clearance when runway is clear';
      } else {
        return `Available only when aircraft is waiting before runway (currently: ${aircraftPhase})`;
      }
    // ... other cases
  }
}
```

---

## Appendix A: Command Testing Strategy

### Unit Tests for Validation

```typescript
describe('Command validation', () => {
  it('rejects CLEAR_TAKEOFF when aircraft is taxiing', () => {
    const engine = createSimulationEngine();
    engine.spawnAircraft({ id: 'AC001', phase: 'TAXI_OUT' });
    
    const result = engine.executeCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC001',
      runway: 'RWY34R',
    });
    
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe('INVALID_PHASE');
  });
  
  it('accepts CLEAR_TAKEOFF when aircraft at holding point with clear runway', () => {
    const engine = createSimulationEngine();
    engine.spawnAircraft({ id: 'AC001', phase: 'WAITING_BEFORE_RUNWAY' });
    engine.setRunwayOccupancy('RWY34R', null); // Ensure runway clear
    
    const result = engine.executeCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC001',
      runway: 'RWY34R',
    });
    
    expect(result.success).toBe(true);
  });
});
```

### Integration Tests for Command Sequences

```typescript
describe('Complete command sequence', () => {
  it('executes full departure workflow correctly', () => {
    const engine = createSimulationEngine({ seed: 42 });
    engine.spawnAircraft({ type: 'A320', gate: 'GATE_5' });
    
    // Issue commands in sequence
    expect(engine.executeCommand({ type: 'PUSHBACK_APPROVED', aircraftId: 'AC001', direction: 'LEFT' }).success).toBe(true);
    advanceSimulation(engine, 60); // Wait for pushback complete
    
    expect(engine.executeCommand({ type: 'TAXI_CLEARANCE', aircraftId: 'AC001', route: [...], destination: 'RWY34R_HOLDING' }).success).toBe(true);
    advanceSimulation(engine, 180); // Wait for taxi complete
    
    expect(engine.executeCommand({ type: 'CLEAR_TAKEOFF', aircraftId: 'AC001', runway: 'RWY34R' }).success).toBe(true);
    advanceSimulation(engine, 300); // Wait for takeoff and climb
    
    const aircraft = engine.getAircraft('AC001');
    expect(aircraft.phase).toBe('INITIAL_CLIMB');
  });
});
```

---

## Appendix B: Future Command Extensions (Phase 6+)

Planned commands for full ATC experience:

| Command | Purpose | Phase Introduction |
|---------|---------|-------------------|
| `IFR_CLEARENCE` | Issue route/altitude/squawk | DELIVERY section |
| `VECTOR_HEADING` | Radar vectors for spacing | DEPARTURE/APPROACH |
| `SPEED_RESTRICTION` | Speed control for merging | All sections |
| `CROSS_RUNWAY` | Crossing active runway | GROUND/TOWER |
| `TAXI_VIA` | Alternative routing | GROUND |
| `HOLDING_PATTERN` | Explicit hold instruction | APPROACH |
| `MISSSED_APPROACH` | Published missed approach procedure | APPROACH |

These extend the command catalog without changing core architecture.

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement command bus and validation logic in Phase 1-2, write comprehensive tests