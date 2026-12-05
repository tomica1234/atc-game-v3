# Simulation Engine Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Simulation Architecture](#1-simulation-architecture)
2. [Time Management](#2-time-management)
3. [Fixed Timestep Loop](#3-fixed-timestep-loop)
4. [Determinism Guarantees](#4-determinism-guarantees)
5. [Random Number Generation](#5-random-number-generation)
6. [Simulation Tick Pipeline](#6-simulation-tick-pipeline)
7. [State Management](#7-state-management)
8. [Event System](#8-event-system)
9. [Performance Requirements](#9-performance-requirements)

---

## 1. Simulation Architecture

### 1.1 Core Principles

The simulation engine is the **authoritative source of truth** for all game state. It operates independently of rendering, UI, and audio systems.

| Principle | Description |
|-----------|-------------|
| **Deterministic** | Same inputs + same seed = identical outputs across runs |
| **Headless-capable** | Runs identically in Node.js tests and browser runtime |
| **Fixed timestep** | Updates at constant 60 Hz regardless of frame rate |
| **No side effects** | Pure state transitions; external effects via events only |
| **Zero dependencies** | No imports from React, Canvas, DOM, or browser APIs |

### 1.2 Component Hierarchy

```
SimulationEngine (top-level orchestrator)
├── SimulationClock (time tracking)
├── SeededRandom (deterministic RNG)
├── AircraftManager (aircraft lifecycle & state)
│   └── Aircraft[] (individual aircraft entities)
├── AirportManager (airport data & geometry)
│   ├── RunwayController (runway resource management)
│   ├── TaxiwayGraph (ground network)
│   └── GateManager (parking spot allocation)
├── SafetyChecker (separation monitoring)
├── ScenarioManager (timetable & progression)
└── EventBus (state change notifications)
```

### 1.3 Data Ownership Rules

| Component | Owns | Can Modify | Cannot Modify |
|-----------|------|------------|---------------|
| **SimulationEngine** | Global state, tick coordination | All subsystem states | Nothing directly (delegates) |
| **AircraftManager** | Aircraft collection | Aircraft positions, phases, clearances | Airport geometry, runway status |
| **RunwayController** | Runway occupancy | Runway available/occupied flags | Aircraft positions |
| **SafetyChecker** | Separation metrics | Warning flags only | Aircraft state directly |
| **ScenarioManager** | Timetable, completion tracking | Scenario progress | Aircraft physics |

---

## 2. Time Management

### 2.1 Simulation Clock

```typescript
interface SimulationClock {
  // Current simulation time in seconds since scenario start
  getTime(): number;
  
  // Advance clock by dt seconds (called once per tick)
  advance(dt: number): void;
  
  // Reset to zero (for new scenario)
  reset(): void;
  
  // Get elapsed time since last N events
  getElapsedSince(timestamp: number): number;
}

class DefaultSimulationClock implements SimulationClock {
  private currentTime = 0;
  
  getTime(): number {
    return this.currentTime;
  }
  
  advance(dt: number): void {
    this.currentTime += dt;
  }
  
  reset(): void {
    this.currentTime = 0;
  }
}
```

### 2.2 Time Scaling Support

The simulation supports time scaling (1x, 2x, 5x, 10x) without affecting determinism:

```typescript
class SimulationEngine {
  private timeScale = 1.0; // Multiplier for simulation speed
  
  setSpeed(scale: number): void {
    if (![1, 2, 5, 10].includes(scale)) {
      throw new Error(`Invalid time scale: ${scale}. Must be 1, 2, 5, or 10.`);
    }
    this.timeScale = scale;
  }
  
  update(realDt: number): void {
    // Scale real delta time for simulation
    const simDt = realDt * this.timeScale;
    
    // Still use fixed timestep internally
    this.accumulator += simDt;
    while (this.accumulator >= FIXED_DT) {
      this.tick(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
  }
}
```

**Key insight:** Time scaling changes how much *real* time maps to simulation time, but the simulation itself always advances in fixed 16.67ms steps. This preserves determinism.

### 2.3 Timestamp Precision

- **Internal precision:** Float64 (JavaScript number) provides ~15-17 significant digits
- **Effective precision:** At 60 Hz over 1 hour (3600 sec), we have sub-millisecond resolution
- **Accumulation error:** Negligible for typical scenario durations (< 30 min)
- **Serialization:** Store as float; no rounding needed

---

## 3. Fixed Timestep Loop

### 3.1 Constants

```typescript
const SIMULATION_HZ = 60;
const FIXED_DT = 1 / SIMULATION_HZ; // 0.01666... seconds ≈ 16.67ms
const MAX_FRAME_TIME = 0.25; // Cap at 250ms to prevent spiral of death
```

### 3.2 Game Loop Implementation

```typescript
class SimulationLoop {
  private accumulator = 0;
  private lastTime = 0;
  private running = false;
  
  start() {
    this.running = true;
    this.lastTime = performance.now();
    requestAnimationFrame(this.tick.bind(this));
  }
  
  stop() {
    this.running = false;
  }
  
  private tick(currentTime: number) {
    if (!this.running) return;
    
    // Calculate frame time with cap
    const frameTime = Math.min((currentTime - this.lastTime) / 1000, MAX_FRAME_TIME);
    this.lastTime = currentTime;
    
    // Add to accumulator (scaled by speed multiplier)
    this.accumulator += frameTime * this.simulationEngine.getTimeScale();
    
    // Run simulation in fixed steps
    while (this.accumulator >= FIXED_DT) {
      this.simulationEngine.update(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
    
    // Calculate interpolation alpha for smooth rendering
    const alpha = this.accumulator / FIXED_DT;
    
    // Render with interpolated state
    this.renderer.render(this.simulationEngine.getSnapshot(), alpha);
    
    // Schedule next frame
    requestAnimationFrame(this.tick.bind(this));
  }
}
```

### 3.3 Why Fixed Timestep?

| Benefit | Explanation |
|---------|-------------|
| **Determinism** | Same sequence of ticks regardless of hardware speed |
| **Replayability** | Record command log + seed → reproduce exact outcome |
| **Physics stability** | Consistent integration step avoids numerical instability |
| **Cross-platform consistency** | 60 FPS on laptop = same behavior as 144 FPS on desktop |
| **Network sync (future)** | Lockstep multiplayer possible with deterministic ticks |

### 3.4 Interpolation for Rendering

Since simulation runs at discrete ticks but rendering happens every frame, we interpolate:

```typescript
interface RenderSnapshot {
  aircraft: readonly AircraftRenderState[];
  // ... other fields
}

interface AircraftRenderState {
  id: AircraftId;
  position: WorldPosition;        // Current tick position
  previousPosition: WorldPosition; // Previous tick position
  // ... other fields
}

// In renderer:
function interpolatePosition(current: WorldPosition, previous: WorldPosition, alpha: number): WorldPosition {
  return {
    x: previous.x + (current.x - previous.x) * alpha,
    y: previous.y + (current.y - previous.y) * alpha,
  };
}
```

This ensures smooth visual motion even when simulation ticks don't align perfectly with render frames.

---

## 4. Determinism Guarantees

### 4.1 Sources of Non-Determinism (Eliminated)

| Source | Problem | Solution |
|--------|---------|----------|
| `Math.random()` | Different sequences per run | Replace with `SeededRandom` class |
| `Date.now()` / `performance.now()` | Wall-clock dependency | Use simulation clock only |
| Floating-point rounding | Platform-dependent precision | Accept IEEE 754 double precision (consistent across modern browsers) |
| Object iteration order | Varies by JS engine | Use arrays/maps with explicit ordering |
| Async timing | Network/render delays | All logic synchronous within tick |

### 4.2 Determinism Verification Strategy

```typescript
// test/integration/determinism.test.ts
describe('Simulation determinism', () => {
  it('produces identical results with same seed and commands', () => {
    const seed = 42;
    const commands: ATCCommand[] = [
      { type: 'CLEAR_TAKEOFF', aircraftId: 'AC001', runway: 'RWY34R' },
      { type: 'TAXI_TO', aircraftId: 'AC002', destination: 'GATE_5' },
      // ... more commands
    ];
    
    const run1 = createSimulation(seed);
    const run2 = createSimulation(seed);
    
    for (const cmd of commands) {
      run1.executeCommand(cmd);
      run2.executeCommand(cmd);
    }
    
    // Run both for 1000 ticks
    for (let i = 0; i < 1000; i++) {
      run1.update(FIXED_DT);
      run2.update(FIXED_DT);
    }
    
    expect(run1.getSnapshot()).toEqual(run2.getSnapshot());
  });
  
  it('is unaffected by frame rate variations', () => {
    const results = [30, 60, 144].map(fps => 
      runSimulationAtFrameRate(fps)
    );
    
    expect(results[0]).toEqual(results[1]);
    expect(results[1]).toEqual(results[2]);
  });
});
```

### 4.3 Floating-Point Considerations

JavaScript uses IEEE 754 double-precision floats (64-bit), which are consistent across all modern browsers and Node.js versions. However:

**Acceptable:**
- Basic arithmetic (+, -, *, /)
- Trigonometric functions (Math.sin, Math.cos, etc.)
- Comparison with epsilon tolerance where needed

**Avoid:**
- Relying on exact equality for computed values (`===` on floats)
- Accumulating tiny errors over thousands of ticks without periodic normalization

**Mitigation:**
```typescript
// Use epsilon comparison for floating-point checks
function nearlyEqual(a: number, b: number, epsilon = 1e-9): boolean {
  return Math.abs(a - b) < epsilon;
}

// Example: checking if aircraft has reached target altitude
if (nearlyEqual(currentAltitude, targetAltitude, 0.1)) {
  // Considered "reached" within 0.1 feet tolerance
}
```

---

## 5. Random Number Generation

### 5.1 Seeded PRNG Implementation

Use **Mulberry32** algorithm: simple, fast, high-quality randomness with excellent statistical properties.

```typescript
export class SeededRandom {
  private state: number;
  
  constructor(seed: number) {
    this.state = seed >>> 0; // Ensure unsigned 32-bit integer
  }
  
  /**
   * Returns a float in [0, 1)
   */
  next(): number {
    let t = (this.state += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  
  /**
   * Returns an integer in [min, max] inclusive
   */
  nextInt(min: number, max: number): number {
    return Math.floor(this.next() * (max - min + 1)) + min;
  }
  
  /**
   * Returns a float in [min, max)
   */
  nextFloat(min: number, max: number): number {
    return this.next() * (max - min) + min;
  }
  
  /**
   * Reset to initial seed state
   */
  reset(): void {
    // Note: Requires storing original seed separately if needed
    throw new Error('Reset not implemented; create new instance instead');
  }
}
```

### 5.2 Usage Patterns

**Where randomness is allowed:**
- Weather variation (cloud cover, wind gusts)
- Pilot request timing jitter
- Minor performance variations between identical aircraft types
- Procedural content generation (future scenario editor)

**Where randomness is FORBIDDEN:**
- Aircraft physics calculations
- Safety check thresholds
- Command validation logic
- State transition conditions

### 5.3 Random Seed Management

```typescript
interface SimulationConfig {
  seed: number; // User-provided or randomly generated at startup
  scenarioId: string;
  difficulty: 'easy' | 'medium' | 'hard';
}

class SimulationEngine {
  private rng: SeededRandom;
  
  constructor(config: SimulationConfig) {
    this.rng = new SeededRandom(config.seed);
    // Store seed for replay/save purposes
    this.config = { ...config };
  }
  
  getSeed(): number {
    return this.config.seed;
  }
}
```

**Save format includes seed:**
```json
{
  "version": 1,
  "seed": 12345,
  "scenarioId": "rush-hour-01",
  "commandLog": [...],
  "timestamp": 1701849600000
}
```

Loading a save restores the seed and replays commands → identical state reconstruction.

---

## 6. Simulation Tick Pipeline

### 6.1 Update Order (Critical for Determinism)

Each tick executes subsystems in **strict order**:

```typescript
update(dt: number): void {
  // 1. Advance clock
  this.clock.advance(dt);
  
  // 2. Process incoming commands (from command bus)
  this.processCommandQueue();
  
  // 3. Update aircraft physics (position, speed, altitude)
  this.aircraftManager.updatePhysics(dt);
  
  // 4. Update autonomous behaviors (autopilot, taxi routing)
  this.aircraftManager.updateAutonomousBehavior(dt);
  
  // 5. Check safety constraints (separation, runway conflicts)
  this.safetyChecker.checkAll();
  
  // 6. Update scenario progress (timetable, completion tracking)
  this.scenarioManager.updateProgress();
  
  // 7. Emit events for state changes detected above
  this.emitPendingEvents();
  
  // 8. Clean up completed/removed aircraft
  this.aircraftManager.cleanupCompleted();
}
```

**Why this order matters:**
- Physics before safety checks ensures we check actual positions, not stale data
- Commands processed first so new instructions take effect immediately
- Events emitted last so consumers see consistent state snapshot

### 6.2 Aircraft Update Detail

Within `aircraftManager.updatePhysics(dt)`:

```typescript
for (const aircraft of this.aircraft.values()) {
  // Skip if aircraft is completed/removed
  if (aircraft.phase === 'COMPLETED' || aircraft.phase === 'CRASHED') continue;
  
  // Get current targets from autopilot or player commands
  const targets = this.getFlightTargets(aircraft);
  
  // Update based on flight model for this aircraft type
  const model = this.getFlightModel(aircraft.type);
  aircraft.state = model.update(aircraft.state, dt, targets);
  
  // Check phase transitions (e.g., touchdown detected, reached gate)
  this.checkPhaseTransitions(aircraft);
}
```

### 6.3 Safety Check Detail

```typescript
checkAll(): void {
  const aircraft = Array.from(this.aircraftManager.getAllAircraft());
  
  // Check pairwise separation (O(n²) but acceptable for < 100 aircraft)
  for (let i = 0; i < aircraft.length; i++) {
    for (let j = i + 1; j < aircraft.length; j++) {
      const ac1 = aircraft[i];
      const ac2 = aircraft[j];
      
      // Skip if either is on ground and not relevant
      if (!this.shouldCheckSeparation(ac1, ac2)) continue;
      
      const lateralDistance = calculateLateralDistance(ac1.position, ac2.position);
      const verticalDistance = Math.abs(ac1.altitude - ac2.altitude);
      
      // Check against separation minima
      if (lateralDistance < MIN_LATERAL_SEPARATION && verticalDistance < MIN_VERTICAL_SEPARATION) {
        this.emit({
          type: 'SEPARATION_VIOLATION',
          aircraft1: ac1.id,
          aircraft2: ac2.id,
          lateralDistance,
          verticalDistance,
        });
      }
    }
  }
  
  // Check runway occupancy conflicts
  this.checkRunwayConflicts();
}
```

---

## 7. State Management

### 7.1 Aircraft State Structure

```typescript
interface AircraftState {
  // Identity
  id: AircraftId;
  callsign: string;
  type: AircraftType;
  
  // Physical state (continuous values)
  position: WorldPosition;      // Meters, East-North coordinates
  altitude: AltitudeFeet;       // Feet Mean Sea Level
  speed: SpeedKnots;            // Knots True Airspeed
  heading: HeadingDegrees;      // Degrees True (0-360)
  verticalSpeed: VerticalSpeedFPM; // Feet per minute
  
  // Target state (what autopilot/controller wants)
  targetAltitude: AltitudeFeet | null;
  targetSpeed: SpeedKnots | null;
  targetHeading: HeadingDegrees | null;
  
  // Flight phase (discrete state machine)
  phase: FlightPhase;
  
  // Clearances and instructions
  clearance: Clearance | null;
  assignedRunway: RunwayId | null;
  taxiRoute: TaxiNode[] | null;
  
  // Metadata
  departureAirport: string;
  destinationAirport: string;
  scheduledDeparture: number;   // Simulation time
  scheduledArrival: number;     // Simulation time
  
  // Status flags
  isSelected: boolean;
  hasPendingRequest: boolean;
  fuelState: FuelState;
}

type FlightPhase =
  | 'AT_GATE'
  | 'PUSHBACK'
  | 'TAXI_OUT'
  | 'WAITING_BEFORE_RUNWAY'
  | 'TAKEOFF_ROLL'
  | 'INITIAL_CLIMB'
  | 'EN_ROUTE_DEPARTURE'
  | 'EXITED_AIRSPACE'
  | 'EN_ROUTE_ARRIVAL'
  | 'DESCENT'
  | 'APPROACH'
  | 'FINAL_APPROACH'
  | 'TOUCHDOWN'
  | 'LANDING_ROLL'
  | 'TAXI_IN'
  | 'AT_GATE_COMPLETED'
  | 'GO_AROUND'
  | 'HOLDING'
  | 'CRASHED';

type Clearance =
  | { type: 'TAKEOFF'; runway: RunwayId; issuedAt: number }
  | { type: 'LANDING'; runway: RunwayId; issuedAt: number }
  | { type: 'TAXI'; route: TaxiNode[]; issuedAt: number }
  | { type: 'PUSHBACK'; direction: 'LEFT' | 'RIGHT'; issuedAt: number }
  | { type: 'GO_AROUND'; issuedAt: number };
```

### 7.2 Immutability Strategy

Aircraft states are treated as **immutable** during tick processing:

```typescript
// ❌ BAD: Mutating state directly
aircraft.position.x += velocity.x * dt;

// ✅ GOOD: Create new state object
const newPosition = {
  x: aircraft.position.x + velocity.x * dt,
  y: aircraft.position.y + velocity.y * dt,
};
aircraft.state = { ...aircraft.state, position: newPosition };
```

**Benefits:**
- Easy to implement undo/replay (keep old states)
- No accidental mutations from external code
- Snapshot creation is trivial (shallow copy sufficient)

**Trade-off:** More memory allocation. Acceptable for < 100 aircraft at 60 Hz.

### 7.3 State Serialization

For save/load functionality:

```typescript
interface SerializedAircraftState {
  id: string;
  callsign: string;
  type: string;
  position: { x: number; y: number };
  altitude: number;
  speed: number;
  heading: number;
  verticalSpeed: number;
  targetAltitude: number | null;
  targetSpeed: number | null;
  targetHeading: number | null;
  phase: string;
  clearance: SerializedClearance | null;
  // ... all primitive fields
}

function serializeAircraft(state: AircraftState): SerializedAircraftState {
  return {
    id: state.id,
    callsign: state.callsign,
    type: state.type,
    position: { x: state.position.x, y: state.position.y },
    altitude: state.altitude,
    // ... explicit field mapping
  };
}

function deserializeAircraft(data: SerializedAircraftState): AircraftState {
  return {
    id: data.id,
    callsign: data.callsign,
    type: data.type as AircraftType,
    position: { x: data.position.x, y: data.position.y },
    altitude: data.altitude as AltitudeFeet,
    // ... reconstruct complex types
  };
}
```

---

## 8. Event System

### 8.1 Event Types

```typescript
type SimulationEvent =
  // Aircraft lifecycle
  | { type: 'AIRCRAFT_SPAWNED'; aircraft: AircraftState }
  | { type: 'AIRCRAFT_STATE_CHANGED'; aircraftId: AircraftId; changes: Partial<AircraftState> }
  | { type: 'AIRCRAFT_PHASE_CHANGED'; aircraftId: AircraftId; oldPhase: FlightPhase; newPhase: FlightPhase }
  | { type: 'AIRCRAFT_COMPLETED'; aircraftId: AircraftId; reason: 'ARRIVED_AT_GATE' | 'EXITED_AIRSPACE' }
  | { type: 'AIRCRAFT_CRASHED'; aircraftId: AircraftId; cause: string }
  
  // Communications
  | { type: 'RADIO_MESSAGE'; from: string; to: string; text: string; timestamp: number }
  | { type: 'PILOT_REQUEST'; aircraftId: AircraftId; requestType: string }
  
  // Safety
  | { type: 'SEPARATION_WARNING'; aircraft1: AircraftId; aircraft2: AircraftId; distance: DistanceNauticalMiles }
  | { type: 'SEPARATION_VIOLATION'; aircraft1: AircraftId; aircraft2: AircraftId; violation: SeparationViolation }
  | { type: 'RUNWAY_INCURSION_WARNING'; runway: RunwayId; aircraftIds: AircraftId[] }
  
  // Airport operations
  | { type: 'RUNWAY_OCCUPIED'; runway: RunwayId; aircraftId: AircraftId }
  | { type: 'RUNWAY_VACATED'; runway: RunwayId; aircraftId: AircraftId }
  | { type: 'GATE_OCCUPIED'; gate: GateId; aircraftId: AircraftId }
  | { type: 'GATE_VACATED'; gate: GateId; aircraftId: AircraftId }
  
  // Scenario
  | { type: 'SCENARIO_STARTED'; scenarioId: string }
  | { type: 'SCENARIO_COMPLETED'; score: ScenarioScore }
  | { type: 'OBJECTIVE_UPDATED'; objective: string; progress: number };
```

### 8.2 Event Emission Pattern

Events are collected during tick and emitted **after** all updates complete:

```typescript
class SimulationEngine {
  private pendingEvents: SimulationEvent[] = [];
  private eventBus = new EventEmitter<SimulationEvent>();
  
  private emitPendingEvents() {
    const events = [...this.pendingEvents];
    this.pendingEvents = [];
    
    for (const event of events) {
      this.eventBus.emit(event);
    }
  }
  
  // Internal method used by subsystems
  protected queueEvent(event: SimulationEvent) {
    this.pendingEvents.push(event);
  }
}
```

**Why batch?** Ensures consumers see consistent state. If we emitted immediately during physics update, a listener might query aircraft state that's mid-update.

### 8.3 Consumer Registration

```typescript
// Renderer subscribes to visual updates
simulationEngine.on('AIRCRAFT_STATE_CHANGED', (event) => {
  renderer.updateAircraftVisual(event.aircraftId, event.changes);
});

// Audio system subscribes to radio messages
simulationEngine.on('RADIO_MESSAGE', (event) => {
  audioSystem.speak(event.text);
});

// UI store subscribes to phase changes
simulationEngine.on('AIRCRAFT_PHASE_CHANGED', (event) => {
  uiStore.updateFlightStripStatus(event.aircraftId, event.newPhase);
});
```

---

## 9. Performance Requirements

### 9.1 Target Metrics

| Metric | Target | Measurement |
|--------|--------|-------------|
| **Tick duration** | < 5ms average | Profiler measurement over 1000 ticks |
| **Memory per aircraft** | < 10 KB | Heap snapshot analysis |
| **Max aircraft supported** | 100 without degradation | Stress test scenario |
| **Event emission overhead** | < 1ms per 100 events | Benchmark suite |

### 9.2 Optimization Strategies (If Needed)

**Current approach:** Simple O(n²) separation checks acceptable for < 100 aircraft.

**Future optimizations (only if profiling shows bottleneck):**

1. **Spatial hashing:** Partition airspace into grid cells, only check nearby pairs
2. **Web Worker:** Move simulation to background thread, communicate via SharedArrayBuffer
3. **Object pooling:** Reuse aircraft state objects instead of allocating new ones
4. **Typed arrays:** Store positions in Float32Array for cache efficiency

**Decision rule:** Only optimize after profiling confirms bottleneck. Premature optimization adds complexity without benefit.

### 9.3 Profiling Setup

```typescript
// Development tool: performance monitor
class PerformanceMonitor {
  private tickDurations: number[] = [];
  
  recordTick(durationMs: number) {
    this.tickDurations.push(durationMs);
    
    // Keep last 1000 samples
    if (this.tickDurations.length > 1000) {
      this.tickDurations.shift();
    }
  }
  
  getStats() {
    const sorted = [...this.tickDurations].sort((a, b) => a - b);
    return {
      min: sorted[0],
      max: sorted[sorted.length - 1],
      median: sorted[Math.floor(sorted.length / 2)],
      p95: sorted[Math.floor(sorted.length * 0.95)],
      p99: sorted[Math.floor(sorted.length * 0.99)],
    };
  }
}
```

Display in debug overlay during development:
```
Tick: 3.2ms (p95: 4.1ms, p99: 5.8ms)
Aircraft: 42 | Events/sec: 156 | Memory: 87 MB
```

---

## Appendix A: State Transition Diagram (Simplified)

```
AT_GATE ──pushback──→ PUSHBACK ──complete──→ TAXI_OUT
                                                │
                                                ↓
WAITING_BEFORE_RUNWAY ←──hold short────────────┘
        │
        ↓ takeoff clearance
TAKEOFF_ROLL ──Vr reached──→ INITIAL_CLIMB ──exit airspace──→ EXITED_AIRSPACE ✓

EN_ROUTE_ARRIVAL ──descend──→ DESCENT ──approach clearance──→ APPROACH
                                                              │
                                                              ↓
FINAL_APPROACH ←──stabilized────────────────────────────────┘
        │
        ↓ landing clearance + on glide path
TOUCHDOWN ──decelerate──→ LANDING_ROLL ──exit runway──→ TAXI_IN ──→ AT_GATE_COMPLETED ✓

Any airborne phase ──go-around──→ GO_AROUND ──climb──→ HOLDING or re-approach
```

---

## Appendix B: Error Handling Strategy

| Error Type | Handling | User Impact |
|------------|----------|-------------|
| Invalid command | Reject with reason message | Player sees "Cannot clear for takeoff: aircraft not at holding point" |
| Aircraft state inconsistency | Log error, continue simulation | Invisible to player unless catastrophic |
| Save corruption | Fail gracefully, offer fresh start | "Save data corrupted. Starting new scenario." |
| Performance degradation | Reduce event emission frequency | Slightly less responsive UI, no gameplay impact |

**Principle:** Simulation should never crash due to edge cases. Defensive programming with fallbacks.

---

**Document Status:** ✅ Draft Complete - Ready for Technical Review  
**Next Action:** Validate against implementation prototype in Phase 1