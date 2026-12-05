# System Architecture Document

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Architectural Principles](#1-architectural-principles)
2. [System Overview](#2-system-overview)
3. [Core Components](#3-core-components)
4. [Data Flow](#4-data-flow)
5. [Directory Structure](#5-directory-structure)
6. [Interface Contracts](#6-interface-contracts)
7. [State Management Architecture](#7-state-management-architecture)
8. [Rendering Pipeline](#8-rendering-pipeline)
9. [Testing Strategy](#9-testing-strategy)

---

## 1. Architectural Principles

### 1.1 Separation of Concerns

The system is divided into **six independent layers**, each with clear responsibilities and minimal coupling:

```
┌─────────────────────────────────────────────────────────┐
│                    Presentation Layer                     │
│  (React UI, Canvas/Three.js Renderer, Audio System)      │
└──────────────────────────┬──────────────────────────────┘
                           │ Commands / Events
┌──────────────────────────▼──────────────────────────────┐
│                   Application Layer                      │
│        (Command Bus, Event Emitter, Use Cases)           │
└──────────────────────────┬──────────────────────────────┘
                           │ Domain Operations
┌──────────────────────────▼──────────────────────────────┐
│                    Domain Layer                          │
│     (Simulation Engine, Aircraft Models, Airport Data)  │
└──────────────────────────┬──────────────────────────────┘
                           │ Pure Functions
┌──────────────────────────▼──────────────────────────────┐
│                     Core Layer                           │
│       (Physics, Math, Units, Clock, RNG, Types)         │
└──────────────────────────┬──────────────────────────────┘
                           │ Data Access
┌──────────────────────────▼──────────────────────────────┐
│                   Infrastructure Layer                   │
│      (Persistence, Storage, Validation, Migration)      │
└─────────────────────────────────────────────────────────┘
```

### 1.2 Key Principles

| Principle | Description | Enforcement |
|-----------|-------------|-------------|
| **Simulation Independence** | Simulation engine has zero dependencies on UI frameworks, DOM, Canvas, or browser APIs | Pure TypeScript classes, no imports from React/Canvas |
| **Deterministic Execution** | Same inputs + same seed = identical outputs across runs and platforms | Fixed timestep, seeded RNG, no `Math.random()` |
| **Unidirectional Data Flow** | UI → Command Bus → Simulation → Events → Renderers/UI | No direct state mutation from UI |
| **Type Safety at Boundaries** | All external data (storage, network, user input) validated with Zod | Runtime schema validation |
| **Headless Executable** | Simulation runs identically in Node.js tests and browser runtime | No browser-specific code in core/domain layers |

### 1.3 Prohibited Patterns

❌ **Never do these:**
- Import React hooks in simulation engine code
- Use `document`, `window`, or DOM APIs outside presentation layer
- Call `Math.random()` anywhere in simulation logic
- Mutate aircraft state directly from UI components
- Mix physical units (knots vs m/s) without explicit conversion
- Store rendering coordinates in simulation state
- Skip validation when loading saved data

✅ **Always do these:**
- Send typed commands through the command bus
- Emit events after state changes
- Validate all external data with Zod schemas
- Use branded types for physical units
- Keep renderers read-only (receive snapshots, never modify)
- Run simulation at fixed timestep regardless of frame rate

---

## 2. System Overview

### 2.1 High-Level Component Diagram

```
┌────────────────────────────────────────────────────────────────┐
│                         BROWSER RUNTIME                         │
│                                                                 │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐     │
│  │  React UI    │    │ Canvas 2D /  │    │   Audio      │     │
│  │  (Zustand)   │    │ Three.js     │    │  System      │     │
│  │              │    │ Renderer     │    │ (Web Speech) │     │
│  └──────┬───────┘    └──────┬───────┘    └──────┬───────┘     │
│         │                   │                   │              │
│         │ Commands          │ Snapshots         │ Events       │
│         │                   │                   │              │
│  ┌──────▼───────────────────▼───────────────────▼───────┐     │
│  │              Command Bus + Event Emitter              │     │
│  │         (Typed message passing infrastructure)        │     │
│  └──────┬──────────────────────────────────────────┬────┘     │
│         │                                          │           │
│         │ Commands                                 │ Events    │
│         │                                          │           │
│  ┌──────▼──────────────────────────────────────────▼────┐     │
│  │           Simulation Engine (Authoritative)          │     │
│  │                                                       │     │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  │     │
│  │  │  Aircraft   │  │   Airport   │  │   Runway    │  │     │
│  │  │  Manager    │  │   Manager   │  │  Controller │  │     │
│  │  └─────────────┘  └─────────────┘  └─────────────┘  │     │
│  │                                                       │     │
│  │  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐  │     │
│  │  │  Physics    │  │   Safety    │  │  Scenario   │  │     │
│  │  │  Engine     │  │  Checker    │  │  Manager    │  │     │
│  │  └─────────────┘  └─────────────┘  └─────────────┘  │     │
│  └──────┬──────────────────────────────────────────┬────┘     │
│         │                                          │           │
│         │ Read/Write                               │ Load      │
│         │                                          │           │
│  ┌──────▼──────────────────────────────────────────▼────┐     │
│  │              Persistence Layer                        │     │
│  │       (localStorage / IndexedDB + Zod Validation)    │     │
│  └───────────────────────────────────────────────────────┘     │
│                                                                 │
└────────────────────────────────────────────────────────────────┘

┌────────────────────────────────────────────────────────────────┐
│                    NODE.JS TEST ENVIRONMENT                     │
│                                                                 │
│  Same Simulation Engine code, same tests, no browser deps      │
│  Vitest runs unit/integration tests headlessly                  │
└────────────────────────────────────────────────────────────────┘
```

### 2.2 Technology Stack Summary

| Layer | Technology | Purpose |
|-------|-----------|---------|
| **Presentation** | React 18, Zustand, Canvas 2D (future: Three.js) | User interface and rendering |
| **Application** | Custom Command Bus + EventEmitter | Decoupled communication |
| **Domain** | Pure TypeScript classes | Business logic, simulation rules |
| **Core** | TypeScript utilities, Zod schemas | Physics, math, units, validation |
| **Infrastructure** | localStorage (future: IndexedDB) | Save/load, replay data |
| **Build** | Vite 5, TypeScript 5, pnpm | Development and bundling |
| **Testing** | Vitest, Playwright (E2E), fast-check (property-based) | Automated verification |

---

## 3. Core Components

### 3.1 Simulation Engine (`src/core/simulation/`)

**Responsibility:** Authoritative game state management, deterministic tick-based updates

**Key Classes:**
- `SimulationEngine`: Main orchestrator, owns all subsystems
- `SimulationClock`: Fixed timestep timing (60 Hz default)
- `AircraftManager`: Aircraft lifecycle, state transitions
- `AirportManager`: Airport data, taxiway graph, runway resources
- `SafetyChecker`: Separation monitoring, conflict detection
- `ScenarioManager`: Timetable scheduling, stage progression

**Interfaces:**
```typescript
interface SimulationEngine {
  // Lifecycle
  initialize(config: SimulationConfig): void;
  update(dt: number): void; // Called at fixed timestep
  getSnapshot(): RenderSnapshot; // Read-only view for renderers
  
  // Command processing
  executeCommand(command: ATCCommand): CommandResult;
  
  // Events
  on(event: SimulationEventType, handler: (event: SimulationEvent) => void): Unsubscribe;
  
  // State access (read-only)
  getAircraft(id: AircraftId): AircraftState | null;
  getAllAircraft(): readonly AircraftState[];
  getTime(): number; // Seconds since scenario start
}
```

**Dependencies:** None from UI/rendering layers. Only imports from `core/math`, `core/units`, `core/clock`.

### 3.2 Physics Engine (`src/core/physics/`)

**Responsibility:** Aircraft motion modeling, continuous state updates

**Key Modules:**
- `HorizontalMovement`: Position integration, heading changes
- `VerticalMovement`: Altitude changes, climb/descent rates
- `TurnModel`: Coordinated turns, bank angle calculations
- `GroundMovement`: Taxiing, pushback, runway operations
- `PerformanceModels`: Aircraft-type-specific acceleration/deceleration

**Design Pattern:** Strategy pattern for aircraft-type variations
```typescript
interface FlightModel {
  update(state: AircraftState, dt: number, targets: FlightTargets): AircraftState;
}

class NarrowBodyFlightModel implements FlightModel { /* ... */ }
class WideBodyFlightModel implements FlightModel { /* ... */ }
class RegionalJetFlightModel implements FlightModel { /* ... */ }
```

**Constraints:**
- All calculations use SI-derived units internally (meters, seconds, m/s)
- Conversion to display units (knots, feet) happens only at boundaries
- No instantaneous position/heading changes (continuous integration only)

### 3.3 Command Bus (`src/application/commands/`)

**Responsibility:** Typed command routing from UI to simulation

**Implementation:**
```typescript
type ATCCommand =
  | { type: 'CLEAR_TAKEOFF'; aircraftId: AircraftId; runway: RunwayId }
  | { type: 'CLEAR_LAND'; aircraftId: AircraftId; runway: RunwayId }
  | { type: 'TAXI_TO'; aircraftId: AircraftId; destination: TaxiNode }
  | { type: 'HOLD_SHORT'; aircraftId: AircraftId; runway: RunwayId }
  | { type: 'GO_AROUND'; aircraftId: AircraftId }
  | { type: 'CHANGE_HEADING'; aircraftId: AircraftId; heading: Heading }
  | { type: 'CHANGE_ALTITUDE'; aircraftId: AircraftId; altitude: Altitude }
  | { type: 'CHANGE_SPEED'; aircraftId: AircraftId; speed: Speed };

interface CommandBus {
  send(command: ATCCommand): CommandResult;
}

interface CommandResult {
  success: boolean;
  reason?: string; // For rejections (e.g., "Aircraft not in takeoff position")
  events?: SimulationEvent[]; // Side effects generated
}
```

**Validation:** Commands are validated before reaching simulation engine:
- Aircraft exists
- Command is legal in current aircraft state
- Required clearances are present
- No conflicting commands pending

### 3.4 Event Emitter (`src/application/events/`)

**Responsibility:** Broadcasting state changes to interested consumers

**Event Types:**
```typescript
type SimulationEvent =
  | { type: 'AIRCRAFT_SPAWNED'; aircraft: AircraftState }
  | { type: 'AIRCRAFT_STATE_CHANGED'; aircraftId: AircraftId; oldState: AircraftState; newState: AircraftState }
  | { type: 'AIRCRAFT_REMOVED'; aircraftId: AircraftId; reason: 'COMPLETED' | 'CRASHED' | 'DELETED' }
  | { type: 'RADIO_MESSAGE'; from: string; to: string; text: string; timestamp: number }
  | { type: 'SEPARATION_WARNING'; aircraft1: AircraftId; aircraft2: AircraftId; distance: Distance }
  | { type: 'RUNWAY_OCCUPIED'; runway: RunwayId; aircraftId: AircraftId }
  | { type: 'RUNWAY_VACATED'; runway: RunwayId; aircraftId: AircraftId }
  | { type: 'SCENARIO_COMPLETED'; score: ScenarioScore }
  | { type: 'SAFETY_VIOLATION'; violation: SafetyViolation };
```

**Consumer Pattern:**
- Renderers subscribe to events for immediate visual feedback
- Audio system subscribes to RADIO_MESSAGE events
- UI store subscribes to state changes for reactive updates
- Persistence layer subscribes to periodic snapshots

### 3.5 Renderer Interface (`src/rendering/`)

**Responsibility:** Visualizing simulation state without modifying it

**Abstract Interface:**
```typescript
interface Renderer {
  init(canvas: HTMLCanvasElement): void;
  render(snapshot: RenderSnapshot, interpolationAlpha: number): void;
  resize(width: number, height: number): void;
  setCamera(cameraState: CameraState): void;
  handleSelection(screenX: number, screenY: number): AircraftId | null;
  dispose(): void;
}

// MVP Implementation
class Canvas2DRenderer implements Renderer { /* ... */ }

// Future Implementation
class ThreeJSRenderer implements Renderer { /* ... */ }
```

**RenderSnapshot Structure:**
```typescript
interface RenderSnapshot {
  time: number;
  airport: AirportData; // Static geometry
  aircraft: readonly AircraftRenderState[];
  runways: readonly RunwayOccupancy[];
  weather?: WeatherState;
  warnings: readonly Warning[];
}

interface AircraftRenderState {
  id: AircraftId;
  position: WorldPosition; // Meters, not pixels
  altitude: AltitudeFeet;
  heading: HeadingDegrees;
  speed: SpeedKnots;
  type: AircraftType;
  phase: FlightPhase;
  isSelected: boolean;
  plannedPath?: readonly Waypoint[];
  predictedPath?: readonly Position[]; // Linear projection for next N seconds
}
```

**Critical Rule:** RenderSnapshot is **deep-frozen** (or treated as immutable). Renderers cannot modify simulation state.

### 3.6 Persistence Layer (`src/persistence/`)

**Responsibility:** Save/load game state, replay data, settings

**Storage Strategy:**
- **MVP**: localStorage for saves (< 500 KB typical)
- **Future**: IndexedDB if save data grows or needs structured queries

**Schema Versioning:**
```typescript
interface SaveData {
  version: number; // Schema version for migration
  timestamp: number;
  scenarioId: string;
  simulationState: SerializedSimulationState;
  uiState: Partial<UIStoreState>; // Selection, camera position, etc.
}

// Migration function
function migrateSave(data: SaveData): SaveData {
  if (data.version === 1) {
    // Migrate v1 → v2 logic here
    return { ...data, version: 2 };
  }
  return data;
}
```

**Zod Validation:**
```typescript
const SaveDataSchema = z.object({
  version: z.number().int().positive(),
  timestamp: z.number(),
  scenarioId: z.string(),
  simulationState: z.unknown(), // Validated by SimulationStateSchema
});
```

---

## 4. Data Flow

### 4.1 Command Flow (Player Action)

```
1. User clicks "Clear Takeoff" button in React UI
   ↓
2. React component dispatches to Zustand action
   ↓
3. Zustand action sends command via CommandBus
   ↓
4. CommandBus validates command (aircraft exists, state allows it)
   ↓
5. SimulationEngine.executeCommand() processes command
   ↓
6. Aircraft state updated (clearance set, phase may change)
   ↓
7. SimulationEngine emits events (AIRCRAFT_STATE_CHANGED, RADIO_MESSAGE)
   ↓
8. Event listeners notified:
   ├─→ Renderer updates visual feedback
   ├─→ Audio system speaks radio message
   ├─→ UI store updates flight strip status
   └─→ Persistence layer may queue snapshot
```

### 4.2 Simulation Tick Flow (Every 16.67ms)

```
1. requestAnimationFrame callback fires
   ↓
2. Calculate frame time, add to accumulator
   ↓
3. While accumulator >= FIXED_DT:
   ├─→ SimulationEngine.update(FIXED_DT)
   │   ├─→ Update aircraft physics (position, speed, altitude)
   │   ├─→ Check safety constraints (separation, runway occupancy)
   │   ├─→ Process autonomous behaviors (autopilot, taxi routing)
   │   ├─→ Emit events for state changes
   │   └─→ Advance simulation clock
   └─→ Subtract FIXED_DT from accumulator
   ↓
4. Calculate interpolation alpha = accumulator / FIXED_DT
   ↓
5. Renderer.render(snapshot, alpha) with interpolated positions
```

### 4.3 Rendering Flow (Every Frame)

```
1. Get latest RenderSnapshot from SimulationEngine
   ↓
2. Interpolate positions between previous and current tick using alpha
   ↓
3. Transform world coordinates to screen coordinates:
   ├─→ Apply camera transform (pan, zoom)
   ├─→ Convert meters to pixels based on zoom level
   └─→ Flip Y-axis if needed (screen coords vs world coords)
   ↓
4. Draw in order (back-to-front):
   ├─→ Airport geometry (runways, taxiways, gates)
   ├─→ Planned paths and predictions
   ├─→ Aircraft symbols
   ├─→ Labels and data tags
   └─→ Warnings and overlays
   ↓
5. Handle user input (clicks for selection, drag for pan, wheel for zoom)
```

---

## 5. Directory Structure

```
atc-game-v3/
├── docs/                           # Design documents (this file and others)
│   ├── REQUIREMENTS.md
│   ├── GAME_DESIGN.md
│   ├── RESEARCH.md
│   ├── TECH_STACK.md
│   ├── ARCHITECTURE.md            # ← This document
│   ├── SIMULATION_SPEC.md
│   ├── COORDINATE_SYSTEM.md
│   ├── FLIGHT_MODEL.md
│   ├── AIRCRAFT_STATE_MACHINE.md
│   ├── ATC_COMMAND_SPEC.md
│   ├── AIRPORT_DATA_SPEC.md
│   ├── GROUND_MOVEMENT_SPEC.md
│   ├── RUNWAY_SPEC.md
│   ├── SAFETY_SPEC.md
│   ├── RADIO_SPEC.md
│   ├── SCENARIO_SPEC.md
│   ├── SCORING_SPEC.md
│   └── TEST_PLAN.md
│
├── src/
│   ├── core/                       # Pure TypeScript, no external deps
│   │   ├── math/                   # Vector ops, interpolation, geometry
│   │   │   ├── vector2d.ts
│   │   │   ├── geometry.ts
│   │   │   └── interpolation.ts
│   │   ├── units/                  # Branded types for physical units
│   │   │   ├── distance.ts         # Meters, NauticalMiles, Feet
│   │   │   ├── speed.ts            # Knots, m/s, km/h
│   │   │   ├── altitude.ts         # Feet MSL, Feet AGL
│   │   │   └── angle.ts            # Degrees, Radians
│   │   ├── clock/                  # Simulation timing
│   │   │   ├── SimulationClock.ts
│   │   │   └── FixedTimestepLoop.ts
│   │   ├── rng/                    # Deterministic random number generation
│   │   │   └── SeededRandom.ts
│   │   ├── physics/                # Aircraft motion models
│   │   │   ├── FlightModel.ts      # Interface
│   │   │   ├── NarrowBodyModel.ts
│   │   │   ├── WideBodyModel.ts
│   │   │   ├── GroundMovement.ts
│   │   │   └── TurnModel.ts
│   │   ├── simulation/             # Core simulation logic
│   │   │   ├── SimulationEngine.ts
│   │   │   ├── AircraftManager.ts
│   │   │   ├── AirportManager.ts
│   │   │   ├── RunwayController.ts
│   │   │   ├── SafetyChecker.ts
│   │   │   └── ScenarioManager.ts
│   │   └── types/                  # Shared type definitions
│   │       ├── Aircraft.ts
│   │       ├── Airport.ts
│   │       ├── Commands.ts
│   │       ├── Events.ts
│   │       └── Common.ts
│   │
│   ├── application/                # Use cases, command/event infrastructure
│   │   ├── commands/
│   │   │   ├── CommandBus.ts
│   │   │   └── CommandValidator.ts
│   │   ├── events/
│   │   │   ├── EventEmitter.ts
│   │   │   └── EventTypes.ts
│   │   └── usecases/               # Application-specific logic
│   │       ├── HandleTakeoffClearance.ts
│   │       ├── HandleLandingClearance.ts
│   │       └── HandleTaxiRouting.ts
│   │
│   ├── data/                       # Static game data
│   │   ├── airports/               # Airport definitions (JSON + Zod schemas)
│   │   │   ├── fictional-airport.json
│   │   │   └── rjoo-itami.json     # Future: Osaka Itami
│   │   ├── aircraft-types/         # Performance data per type
│   │   │   ├── a320.json
│   │   │   ├── b737.json
│   │   │   └── e190.json
│   │   └── scenarios/              # Scenario definitions
│   │       ├── tutorial-01.json
│   │       └── single-runway-ops.json
│   │
│   ├── rendering/                  # Visualization (presentation layer)
│   │   ├── Renderer.ts             # Abstract interface
│   │   ├── 2d/
│   │   │   ├── Canvas2DRenderer.ts
│   │   │   ├── Camera.ts
│   │   │   └── CoordinateTransform.ts
│   │   ├── 3d/                     # Future: Three.js implementation
│   │   │   └── ThreeJSRenderer.ts
│   │   └── shared/
│   │       ├── RenderSnapshot.ts
│   │       └── AircraftSprite.ts
│   │
│   ├── audio/                      # Sound and radio communications
│   │   ├── AudioSystem.ts
│   │   ├── RadioSynthesizer.ts     # Web Speech API wrapper
│   │   └── SoundEffects.ts
│   │
│   ├── ui/                         # React components (presentation only)
│   │   ├── components/
│   │   │   ├── FlightStripPanel.tsx
│   │   │   ├── ControlInstructions.tsx
│   │   │   ├── RadioLog.tsx
│   │   │   └── TopBar.tsx
│   │   ├── stores/                 # Zustand stores (UI state only)
│   │   │   ├── uiStore.ts
│   │   │   └── selectionStore.ts
│   │   ├── hooks/                  # Custom React hooks
│   │   │   ├── useSimulation.ts
│   │   │   └── useRenderer.ts
│   │   └── App.tsx
│   │
│   ├── persistence/                # Save/load, replay
│   │   ├── SaveManager.ts
│   │   ├── schemas/
│   │   │   └── SaveDataSchema.ts
│   │   └── migrations/
│   │       └── v1-to-v2.ts
│   │
│   └── main.ts                     # Entry point (browser)
│
├── test/
│   ├── unit/                       # Fast, isolated tests
│   │   ├── core/
│   │   │   ├── physics.test.ts
│   │   │   ├── simulation-clock.test.ts
│   │   │   └── seeded-random.test.ts
│   │   └── application/
│   │       └── command-bus.test.ts
│   ├── integration/                # Multi-component tests
│   │   ├── aircraft-lifecycle.test.ts
│   │   ├── runway-operations.test.ts
│   │   └── scenario-completion.test.ts
│   ├── e2e/                        # Browser tests (Playwright)
│   │   └── gameplay.spec.ts
│   └── fixtures/                   # Test data
│       ├── mock-airport.json
│       └── sample-scenario.json
│
├── public/                         # Static assets
│   ├── icons/
│   ├── sounds/                     # Future: pre-generated audio
│   └── models/                     # Future: 3D models (glTF)
│
├── tools/                          # Build scripts, code generators
│   ├── generate-airport-data.ts
│   └── validate-schemas.ts
│
├── .github/
│   └── workflows/
│       ├── ci.yml                  # Lint, test, build on PR
│       └── deploy.yml              # Deploy to GitHub Pages on main
│
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── .eslintrc.json
├── .prettierrc
└── README.md
```

---

## 6. Interface Contracts

### 6.1 Simulation Engine ↔ Renderer Contract

**Renderer receives:**
- `RenderSnapshot`: Immutable snapshot of current simulation state
- `interpolationAlpha`: Float [0, 1] for smooth rendering between ticks

**Renderer provides:**
- Selection results: `AircraftId | null` from screen coordinate hit-testing
- Camera state changes: Pan/zoom events forwarded to UI store

**Violation example (FORBIDDEN):**
```typescript
// ❌ Renderer modifying simulation state
renderer.onAircraftClick((id) => {
  simulationEngine.aircraft.get(id).isSelected = true; // DIRECT MUTATION!
});

// ✅ Correct approach: send command through bus
renderer.onAircraftClick((id) => {
  commandBus.send({ type: 'SELECT_AIRCRAFT', aircraftId: id });
});
```

### 6.2 UI ↔ Simulation Contract

**UI sends:** Typed commands via CommandBus  
**Simulation emits:** Events that UI subscribes to for reactive updates

**Never:**
- UI imports simulation engine directly
- UI mutates aircraft state objects
- UI calls simulation methods outside command bus

### 6.3 Persistence ↔ Simulation Contract

**On save:** Serialize simulation state to JSON, validate with Zod schema  
**On load:** Deserialize, validate, migrate if needed, restore to simulation engine

**Invariant:** Loaded state must produce identical simulation behavior as original run (determinism guarantee).

---

## 7. State Management Architecture

### 7.1 Three-Tier State Model

| Tier | Owner | Mutability | Examples |
|------|-------|-----------|----------|
| **Simulation State** | SimulationEngine | Write-only via commands | Aircraft positions, clearances, runway status |
| **UI State** | Zustand stores | Read/write from React | Selected aircraft, camera position, panel visibility |
| **Render State** | Renderer internal | Ephemeral, per-frame | Interpolated positions, animation timers |

### 7.2 Synchronization Strategy

```typescript
// UI subscribes to simulation events
useEffect(() => {
  const unsubscribe = simulationEngine.on('AIRCRAFT_STATE_CHANGED', (event) => {
    // Update Zustand store (triggers React re-render)
    uiStore.updateAircraftStatus(event.aircraftId, event.newState);
  });
  
  return unsubscribe; // Cleanup on unmount
}, []);

// UI sends commands (never direct mutation)
const handleTakeoffClearance = useCallback((aircraftId: AircraftId) => {
  commandBus.send({ type: 'CLEAR_TAKEOFF', aircraftId, runway: activeRunway });
}, [commandBus]);
```

### 7.3 Avoiding React Re-render Storms

**Problem:** Simulation emits 60 events/second → React re-renders 60 times/second → UI lag

**Solution:** Batch updates at 10-15 Hz for UI, render at 60 FPS independently

```typescript
// In simulation engine: emit detailed events internally
// But throttle UI notifications
class SimulationEngine {
  private uiNotificationThrottle = throttle(() => this.emitUIUpdate(), 66); // ~15 Hz
  
  update(dt: number) {
    // ... full speed simulation updates ...
    this.uiNotificationThrottle(); // Throttled UI sync
  }
}
```

---

## 8. Rendering Pipeline

### 8.1 Canvas 2D MVP Pipeline

```typescript
class Canvas2DRenderer implements Renderer {
  private ctx: CanvasRenderingContext2D;
  private camera: Camera;
  
  render(snapshot: RenderSnapshot, alpha: number) {
    const { width, height } = this.canvas.getBoundingClientRect();
    
    // Clear
    this.ctx.fillStyle = '#0a0e14';
    this.ctx.fillRect(0, 0, width, height);
    
    // Apply camera transform
    this.ctx.save();
    this.ctx.translate(-this.camera.x * this.camera.zoom, -this.camera.y * this.camera.zoom);
    this.ctx.scale(this.camera.zoom, this.camera.zoom);
    
    // Draw layers (back-to-front)
    this.drawAirportGeometry(snapshot.airport);
    this.drawPlannedPaths(snapshot.aircraft);
    this.drawAircraft(snapshot.aircraft, alpha);
    this.drawLabels(snapshot.aircraft);
    this.drawWarnings(snapshot.warnings);
    
    this.ctx.restore();
  }
  
  private drawAircraft(aircraft: readonly AircraftRenderState[], alpha: number) {
    for (const ac of aircraft) {
      // Interpolate position between ticks
      const interpPos = lerp(ac.previousPosition, ac.position, alpha);
      
      // Transform to screen coords
      const screenPos = this.worldToScreen(interpPos);
      
      // Draw aircraft symbol based on type and phase
      this.drawAircraftSymbol(screenPos, ac.heading, ac.type, ac.phase);
    }
  }
}
```

### 8.2 Future Three.js Pipeline (Placeholder)

```typescript
class ThreeJSRenderer implements Renderer {
  private scene: THREE.Scene;
  private camera: THREE.OrthographicCamera;
  
  render(snapshot: RenderSnapshot, alpha: number) {
    // Update aircraft meshes with interpolated positions
    for (const ac of snapshot.aircraft) {
      const mesh = this.meshMap.get(ac.id);
      if (mesh) {
        mesh.position.copy(this.worldToThreeJS(lerp(ac.previousPosition, ac.position, alpha)));
        mesh.rotation.y = THREE.MathUtils.degToRad(ac.heading);
      }
    }
    
    this.renderer.render(this.scene, this.camera);
  }
}
```

---

## 9. Testing Strategy

### 9.1 Test Pyramid

```
           ▲
          ╱ ╲
         ╱   ╲     E2E Tests (Playwright)
        ╱─────╲    - Full gameplay scenarios
       ╱       ╲   - Browser interaction
      ╱─────────╲  - Screenshot verification
     ╱           ╲
    ╱ Integration ╲ Integration Tests (Vitest)
   ╱_______________╲ - Multi-component workflows
  ╱                 ╲ - Aircraft lifecycle
 ╱___________________╲ - Runway operations
 
╱_____________________╲ Unit Tests (Vitest)
                       - Single functions/classes
                       - Physics calculations
                       - State transitions
                       - Command validation
```

### 9.2 Test Categories

| Category | Tool | Scope | Speed | Example |
|----------|------|-------|-------|---------|
| **Unit** | Vitest | Individual functions | < 10ms | `testTurnRadius()`, `validateCommand()` |
| **Integration** | Vitest | Component interactions | < 100ms | Aircraft completes full departure cycle |
| **E2E** | Playwright | Full browser workflow | < 30s | Complete tutorial scenario in browser |
| **Property-based** | fast-check | Invariant verification | Variable | "For any valid command sequence, simulation never crashes" |

### 9.3 Determinism Verification

```typescript
// test/integration/determinism.test.ts
it('produces identical results with same seed', () => {
  const seed = 12345;
  
  const run1 = createAndRunSimulation(seed);
  const run2 = createAndRunSimulation(seed);
  
  expect(run1.finalState).toEqual(run2.finalState);
  expect(run1.eventLog).toEqual(run2.eventLog);
});

it('simulation unaffected by frame rate', () => {
  // Run at 30 FPS, 60 FPS, 144 FPS
  const results = [30, 60, 144].map(fps => 
    runSimulationWithFrameRate(fps)
  );
  
  expect(results[0]).toEqual(results[1]);
  expect(results[1]).toEqual(results[2]);
});
```

---

## Appendix A: Glossary

| Term | Definition |
|------|-----------|
| **Command** | Typed message requesting a state change (e.g., `CLEAR_TAKEOFF`) |
| **Event** | Notification that something changed in simulation state |
| **Snapshot** | Immutable point-in-time view of simulation for rendering |
| **Tick** | Single simulation update step at fixed timestep |
| **Interpolation** | Smoothing visual updates between discrete simulation ticks |
| **Branded Type** | TypeScript type with phantom field to prevent unit confusion |

---

## Appendix B: Dependency Rules

```
ALLOWED DEPENDENCIES:
  presentation → application → domain → core
  presentation → core (types only)
  
FORBIDDEN DEPENDENCIES:
  core → presentation (❌ simulation imports React)
  core → rendering (❌ physics imports Canvas)
  domain → infrastructure (❌ aircraft logic imports localStorage)
  
CIRCULAR DEPENDENCIES: NEVER ALLOWED
```

---

**Document Status:** ✅ Draft Complete - Ready for Review  
**Next Action:** Stakeholder approval before Phase 1 implementation begins