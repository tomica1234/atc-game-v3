# Technology Stack Decision Document

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Finalized  
**Decision Authority:** Development Team Lead

---

## Executive Summary

This document records the technology stack decisions for the ATC simulation game project. Each decision includes rationale, alternatives considered, and adoption criteria. All choices prioritize:
- Deterministic simulation across Node.js and browser environments
- Long-term maintainability with future 3D expansion capability
- Free/open-source tools with active communities
- Performance targets (60 FPS rendering, 10x speed simulation)

---

## 1. Development Language: TypeScript ✅

### Decision
**Adopt:** TypeScript 5.x with strict mode enabled

### Rationale
From [TypeScript Best Practices for Large Codebases](https://www.infodivelabs.com/blog/typescript-best-practices-2024) and [TypeScript in Game Codebase](https://rozgames.com/article/typescript-game-codebase-strict-types-help-hurt):

**Advantages:**
- ✅ **Type safety at boundaries**: Catches save-state schema drift, network protocol mismatches, entity-component system errors
- ✅ **AI coding agent compatibility**: Excellent tooling support for LLM-assisted development
- ✅ **Strict mode catches real bugs**: `noUncheckedIndexedAccess`, `strictNullChecks` prevent common runtime errors
- ✅ **Single language across stack**: Simulation engine, UI, tests all in TypeScript
- ✅ **Compile-time validation**: Physical unit types (knots vs m/s) enforced by type system

**Configuration:**
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

**Flags Enabled (catch real bugs):**
- `strict: true` (enables sub-flags below)
- `noImplicitAny`
- `strictNullChecks`
- `strictFunctionTypes`
- `noUncheckedIndexedAccess` (array bounds checking)
- `noImplicitReturns`
- `noFallthroughCasesInSwitch`

**Flags Disabled (theoretical bugs, high cost):**
- `exactOptionalPropertyTypes` (too pedantic for game code)
- `noImplicitOverride` (interferes with inheritance patterns)

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **JavaScript** | No build step, simpler | No type safety, harder to maintain large codebase | ❌ Rejected |
| **Rust + WASM** | Excellent performance, memory safety | Steep learning curve, slower iteration, limited AI tooling | ❌ Rejected for MVP |
| **Flow** | Facebook-backed | Less adoption than TypeScript, weaker ecosystem | ❌ Rejected |

### Implementation Notes
- Use branded types for physical units (e.g., `type Knots = number & { __brand: 'Knots' }`)
- Create dedicated module for coordinate system types
- Discriminated unions for aircraft states (see AIRCRAFT_STATE_MACHINE.md)

---

## 2. UI Framework: React + Zustand ✅

### Decision
**Adopt:** React 18.x for UI, Zustand for state management  
**Reject:** Redux Toolkit, Svelte, Vue, Vanilla TypeScript

### Rationale

#### Why React?
From [React Three Fiber Technical Breakdown](https://codyb.co/articles/a-technical-breakdown-of-react-three-fiber):
- ✅ Largest ecosystem for web games and simulations
- ✅ Excellent DevTools for debugging complex UI state
- ✅ Future Three.js integration path (React Three Fiber available)
- ✅ Component model suitable for flight strip panels, control interfaces

#### Why Zustand over Redux Toolkit?
From [Zustand vs Redux Comparison](https://tiennguyen.dev/zustand-vs-redux/) and [Game State Management](https://overworldengine.com/en/react-three-fiber-game-state-management):

| Criterion | Zustand | Redux Toolkit | Winner |
|-----------|---------|---------------|--------|
| Bundle size | ~0.5 KB gzip | ~17 KB (with react-redux) | **Zustand** |
| Setup complexity | Single `create()` call | Slice + configureStore + Provider | **Zustand** |
| React independence | ✅ Works outside React | ❌ Requires React context | **Zustand** |
| Simulation engine use | ✅ Can import directly | ❌ Tightly coupled to React | **Zustand** |
| TypeScript support | Excellent | Good | Tie |
| DevTools | Basic | Full time-travel debugging | Redux |

**Key Insight:** The simulation engine must run headless (Node.js testing, future server-side). Zustand stores can be imported and used without React, making it ideal for this architecture.

#### Architecture Pattern
```typescript
// Simulation state (NOT in React)
class SimulationEngine {
  private aircraft: Map<AircraftId, AircraftState>;
  // ... pure TypeScript, no React dependency
}

// UI state (in Zustand)
interface UIStore {
  selectedAircraftId: AircraftId | null;
  activeControlSection: ControlSection;
  zoomLevel: number;
  // Actions only affect UI, never simulation directly
  selectAircraft: (id: AircraftId) => void;
}

// Bridge: UI subscribes to simulation events, sends commands
```

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **Svelte** | Smaller bundle, compiled | Smaller ecosystem, fewer game examples | ❌ Rejected |
| **Vue** | Good balance | Less game-focused ecosystem | ❌ Rejected |
| **Vanilla TS** | No framework overhead | Hard to maintain complex UI panels | ❌ Rejected |
| **Redux Toolkit** | Structured, devtools | Larger bundle, React-coupled | ❌ Rejected |

### Implementation Notes
- Zustand store for UI state only (selection, camera, panels)
- Simulation emits events → UI subscribes via `useEffect`
- Commands flow: UI → Command Bus → Simulation Engine
- Never mutate simulation state from React components

---

## 3. Build Tool: Vite ✅

### Decision
**Adopt:** Vite 5.x  
**Alternative rejected:** Webpack, Rollup, esbuild standalone

### Rationale
From [Vite Static Deploy Guide](https://vite.dev/guide/static-deploy) and general consensus:

**Advantages:**
- ✅ **Instant HMR**: Hot module replacement during development
- ✅ **Zero-config TypeScript**: Native TS support without ts-node/ts-jest
- ✅ **Optimized production builds**: Rollup-based with tree-shaking
- ✅ **GitHub Pages compatible**: Simple `base` config for static hosting
- ✅ **Vitest integration**: Same config for dev/build/test pipelines

**Configuration:**
```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  base: '/atc-game-v3/', // Adjust for GitHub Pages repo name
  build: {
    outDir: 'dist',
    assetsInlineLimit: 4096,
    sourcemap: true,
  },
  server: {
    port: 3000,
    open: true,
  },
});
```

**GitHub Pages Deployment:**
```yaml
# .github/workflows/deploy.yml
name: Deploy to GitHub Pages
on:
  push:
    branches: [main]
jobs:
  build-and-deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'
      - run: npm ci
      - run: npm run build
      - uses: actions/deploy-pages@v4
```

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **Webpack** | Mature, flexible | Slow builds, complex config | ❌ Rejected |
| **Rollup** | Good for libraries | Less polished DX than Vite | ❌ Rejected |
| **esbuild** | Extremely fast | Missing some features (HMR quality) | ❌ Rejected |
| **Parcel** | Zero-config | Smaller ecosystem, less control | ❌ Rejected |

---

## 4. Testing Framework: Vitest ✅

### Decision
**Adopt:** Vitest 1.x  
**Alternative rejected:** Jest, Mocha

### Rationale
From [Vitest vs Jest Comparison](https://medium.com/on-tech-by-leighton/jest-vs-vitest-choosing-the-right-testing-framework-for-your-typescript-projects-07f23c4aa76c) and [Vitest Official Docs](https://vitest.dev/guide/comparisons):

**Advantages:**
- ✅ **Native TypeScript/ESM support**: Zero configuration needed
- ✅ **Vite integration**: Shares config with build pipeline
- ✅ **Fast execution**: Uses Vite's HMR for instant test updates
- ✅ **Jest-compatible API**: Easy migration path if needed
- ✅ **Built-in coverage**: c8-based coverage reporting

**Example Test:**
```typescript
// test/unit/simulation-clock.test.ts
import { describe, it, expect } from 'vitest';
import { SimulationClock } from '../../src/core/clock/SimulationClock';

describe('SimulationClock', () => {
  it('should advance time deterministically', () => {
    const clock = new SimulationClock(0);
    clock.advance(1.0); // 1 second
    expect(clock.getTime()).toBeCloseTo(1.0, 5);
    
    clock.advance(0.5);
    expect(clock.getTime()).toBeCloseTo(1.5, 5);
  });
});
```

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **Jest** | Mature, large ecosystem | Slower with TS, needs ts-jest config | ❌ Rejected |
| **Mocha + Chai** | Flexible | More setup required | ❌ Rejected |
| **Node test runner** | Built-in | Limited features, no watch mode | ❌ Rejected |

---

## 5. 2D Rendering: Canvas 2D API ✅ (MVP) → Three.js Orthographic (Future)

### Decision
**MVP Phase:** Canvas 2D API  
**Future Phase:** Three.js with OrthographicCamera for 3D expansion

### Rationale

#### MVP: Canvas 2D
From [WebGL vs Canvas 2D Performance](https://wildgames.io/blog/webgl-vs-canvas2d) and [JS Game Rendering Benchmark](https://github.com/dynamis/js-game-rendering-benchmark):

**Performance Characteristics:**
- Canvas 2D sustains 60 FPS with ~500-1500 draw calls per frame
- Our target: 30-50 aircraft = manageable within budget
- Simpler API than WebGL/PixiJS for initial development
- No additional dependencies

**When to Upgrade:**
- Aircraft count exceeds 100 consistently
- Need particle effects (weather, exhaust)
- Performance profiling shows Canvas bottleneck

#### Future: Three.js Orthographic Camera
From [Three.js Orthographic Camera Guide](https://navtechsolution.com/blog/threejs-orthographic-camera-guide/) and [PkgPulse Comparison](https://www.pkgpulse.com/guides/threejs-vs-react-three-fiber-vs-babylonjs-3d-webgl-2026):

**Why Three.js over alternatives:**
- ✅ Largest 3D ecosystem for web
- ✅ OrthographicCamera perfect for top-down 2D/3D hybrid views
- ✅ glTF/GLB support for aircraft models
- ✅ React Three Fiber available if needed later
- ✅ Active community, well-documented

**Bundle Size Consideration:**
- Vanilla Three.js: ~150-200 KB gzipped (with tree-shaking)
- React Three Fiber: ~1 MB total (includes React overhead)
- **Decision**: Start with vanilla Three.js, evaluate R3F later

**Architecture for Future Transition:**
```typescript
// Abstract renderer interface
interface Renderer {
  init(canvas: HTMLCanvasElement): void;
  render(snapshot: RenderSnapshot): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

// MVP implementation
class Canvas2DRenderer implements Renderer { /* ... */ }

// Future implementation  
class ThreeJSRenderer implements Renderer { /* ... */ }

// Switch at runtime based on feature flag or user preference
```

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **PixiJS** | Better 2D performance, WebGL acceleration | Additional dependency (~100 KB), learning curve | ⏸️ Deferred (upgrade path if needed) |
| **Phaser** | Complete game framework | Overkill for our needs, opinionated structure | ❌ Rejected |
| **SVG** | Vector graphics, scalable | Poor performance with many elements | ❌ Rejected |
| **Babylon.js** | Excellent performance | Heavier than Three.js, smaller ecosystem | ❌ Rejected |

---

## 6. State Management Architecture: Event-Driven + Zustand ✅

### Decision
**Simulation State:** Proprietary event-driven system (pure TypeScript classes)  
**UI State:** Zustand stores  
**Communication:** Command bus + event emitter pattern

### Rationale
From [Game State Management Best Practices](https://overworldengine.com/en/react-three-fiber-game-state-management):

**Principles:**
1. **Durable domain state** → Simulation engine (headless, deterministic)
2. **Frame-local state** → Renderer interpolation buffers
3. **UI state** → Zustand stores (selection, camera, panels)
4. **Cross-system facts** → Typed event bus

**Data Flow:**
```
Player Input (React UI)
    ↓
Command Bus (typed commands)
    ↓
Simulation Engine (authoritative state)
    ↓
Event Emitter (state change notifications)
    ↓
├─→ 2D Renderer (Canvas/Three.js)
├─→ Audio System (radio sounds)
├─→ UI Store (Zustand updates)
└─→ Persistence Layer (save/replay)
```

**Key Rules:**
- ❌ UI never directly modifies simulation state
- ✅ UI sends commands via typed command bus
- ✅ Simulation emits events after state changes
- ✅ Renderers receive read-only snapshots
- ✅ All state transitions happen in simulation tick

### Implementation Example
```typescript
// Command types (discriminated union)
type ATCCommand =
  | { type: 'CLEAR_TAKEOFF'; aircraftId: AircraftId; runway: RunwayId }
  | { type: 'TAXI_TO'; aircraftId: AircraftId; destination: TaxiNode }
  | { type: 'HOLD_SHORT'; aircraftId: AircraftId; runway: RunwayId };

// Event types
type SimulationEvent =
  | { type: 'AIRCRAFT_STATE_CHANGED'; aircraftId: AircraftId; newState: AircraftState }
  | { type: 'SEPARATION_VIOLATION'; aircraft1: AircraftId; aircraft2: AircraftId }
  | { type: 'RADIO_MESSAGE'; from: string; to: string; text: string };

// Simulation engine (no React dependency)
class SimulationEngine {
  private eventBus = new EventEmitter<SimulationEvent>();
  
  executeCommand(cmd: ATCCommand): void {
    switch (cmd.type) {
      case 'CLEAR_TAKEOFF':
        this.handleTakeoffClearance(cmd);
        break;
      // ... other handlers
    }
  }
  
  private handleTakeoffClearance(cmd: Extract<ATCCommand, { type: 'CLEAR_TAKEOFF' }>): void {
    const aircraft = this.aircraft.get(cmd.aircraftId);
    if (!aircraft) return;
    
    // Validate clearance is allowed in current state
    if (aircraft.phase !== 'WAITING_BEFORE_RUNWAY') {
      this.emit({ type: 'RADIO_MESSAGE', /* ... rejection reason */ });
      return;
    }
    
    aircraft.clearance = { type: 'TAKEOFF', runway: cmd.runway };
    this.emit({ type: 'AIRCRAFT_STATE_CHANGED', aircraftId: cmd.aircraftId, newState: aircraft.state });
  }
}
```

---

## 7. Audio System: Web Speech API + Text Fallback ✅

### Decision
**MVP:** Web Speech API (SpeechSynthesis) for radio communications  
**Fallback:** Always display text in radio log  
**Future:** Pre-generated audio assets for key phrases

### Rationale
From [Web Speech API Guide 2026](https://712tools.com/blog/text-to-speech-and-speech-to-text-in-the-browser):

**Advantages:**
- ✅ Free, no API keys or server costs
- ✅ Works offline in most browsers
- ✅ Universal support (Chrome, Firefox, Safari, Edge)
- ✅ Multiple voices available (quality varies by OS)

**Limitations:**
- ❌ Quality inconsistent across platforms:
  - macOS Safari: High-quality neural voices
  - Windows Chrome/Edge: Good (neural on Win11)
  - Linux Chrome: Robotic (espeak)
- ❌ No control over pronunciation specifics
- ❌ Cannot guarantee consistent experience

**Mitigation Strategy:**
1. **Always show text**: Radio log displays all communications regardless of audio
2. **Graceful degradation**: If TTS unavailable, game remains fully playable
3. **User preference**: Toggle for audio on/off in settings
4. **Future enhancement**: Pre-recorded audio for critical phrases (takeoff clearance, warnings)

### Implementation
```typescript
class RadioAudioSystem {
  private synthesis: SpeechSynthesis | null = null;
  private enabled: boolean = true;
  
  constructor() {
    if ('speechSynthesis' in window) {
      this.synthesis = window.speechSynthesis;
    }
  }
  
  speak(message: string, voice?: string): void {
    // Always log to text UI first
    this.logToUI(message);
    
    // Then attempt speech if enabled and available
    if (!this.enabled || !this.synthesis) return;
    
    const utterance = new SpeechSynthesisUtterance(message);
    utterance.lang = 'en-US'; // Aviation English
    utterance.rate = 1.0;
    utterance.pitch = 1.0;
    
    if (voice) {
      const voices = this.synthesis.getVoices();
      const selectedVoice = voices.find(v => v.name.includes(voice));
      if (selectedVoice) utterance.voice = selectedVoice;
    }
    
    this.synthesis.speak(utterance);
  }
}
```

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **Pre-generated audio** | Consistent quality, offline | Storage space, recording effort | ⏸️ Future enhancement |
| **External TTS API** | High quality, consistent | Cost, latency, privacy concerns | ❌ Rejected |
| **Local TTS model** | Best quality | Large download, complexity | ❌ Rejected for MVP |

---

## 8. Data Management: JSON + Zod + localStorage ✅

### Decision
**Data Format:** JSON with Zod schema validation  
**Storage:** localStorage (MVP), IndexedDB (future if needed)  
**Versioning:** Schema version field with migration support

### Rationale
From [Game Save Best Practices](https://bugnet.io/blog/game-save-best-practices-web) and [IndexedDB vs localStorage](https://playgama.com/blog/business-faqs/when-should-a-browser-game-use-indexeddb-instead-of-localsto/):

**Why JSON + Zod:**
- ✅ Human-readable for debugging
- ✅ Zod provides runtime validation at boundaries
- ✅ Type inference from schemas reduces duplication
- ✅ Easy to version and migrate

**Example Schema:**
```typescript
import { z } from 'zod';

export const AircraftStateSchema = z.object({
  id: z.string(),
  callsign: z.string(),
  type: z.enum(['A320', 'B737', 'B777', 'E190']),
  position: z.tuple([z.number(), z.number()]), // [x, y] in meters
  altitude: z.number().min(0), // feet MSL
  speed: z.number().min(0), // knots
  heading: z.number().min(0).max(360), // degrees true
  phase: z.enum([
    'AT_GATE', 'PUSHBACK', 'TAXI', 'WAITING_BEFORE_RUNWAY',
    'TAKEOFF_ROLL', 'CLIMB', 'CRUISE', 'DESCENT', 'APPROACH', 'LANDED'
  ]),
});

export type AircraftState = z.infer<typeof AircraftStateSchema>;

// Runtime validation when loading from storage
function loadAircraftState(data: unknown): AircraftState {
  return AircraftStateSchema.parse(data); // Throws if invalid
}
```

**Storage Strategy:**
- **MVP**: localStorage for saves (< 1 MB typical)
- **Future**: IndexedDB if save data exceeds 500 KB or needs structured queries
- **Replay data**: Compressed JSON in localStorage (base64 encoded)

### Alternatives Considered

| Option | Pros | Cons | Verdict |
|--------|------|------|---------|
| **MessagePack** | Binary, smaller | Harder to debug, requires parser | ❌ Rejected for MVP |
| **SQLite (WASM)** | Powerful queries | Complex setup, overkill | ❌ Rejected |
| **Custom binary format** | Optimal size | Maintenance burden | ❌ Rejected |

---

## 9. Linting & Formatting: ESLint + Prettier ✅

### Decision
**Adopt:** ESLint 8.x with typescript-eslint, Prettier 3.x  
**Configuration:** Shared config package for consistency

### Rationale
From [ESLint and Prettier in TypeScript](https://robertcooper.me/post/using-eslint-and-prettier-in-a-typescript-project):

**Setup:**
```bash
npm install --save-dev eslint @typescript-eslint/eslint-plugin @typescript-eslint/parser prettier eslint-config-prettier eslint-plugin-prettier
```

**.eslintrc.json:**
```json
{
  "extends": [
    "eslint:recommended",
    "plugin:@typescript-eslint/recommended",
    "prettier"
  ],
  "parser": "@typescript-eslint/parser",
  "plugins": ["@typescript-eslint"],
  "rules": {
    "@typescript-eslint/no-unused-vars": ["error", { "argsIgnorePattern": "^_" }],
    "@typescript-eslint/explicit-function-return-type": "warn",
    "no-console": ["warn", { "allow": ["warn", "error"] }]
  }
}
```

**.prettierrc:**
```json
{
  "semi": true,
  "trailingComma": "es5",
  "singleQuote": true,
  "printWidth": 100,
  "tabWidth": 2
}
```

**Scripts:**
```json
{
  "scripts": {
    "lint": "eslint src --ext .ts,.tsx",
    "lint:fix": "eslint src --ext .ts,.tsx --fix",
    "format": "prettier --write \"src/**/*.{ts,tsx,json}\"",
    "format:check": "prettier --check \"src/**/*.{ts,tsx,json}\""
  }
}
```

---

## 10. Package Manager: pnpm ✅

### Decision
**Adopt:** pnpm 8.x  
**Alternative rejected:** npm, yarn

### Rationale
From current project environment (Node v24.19.0, npm 11.17.0 available):

**Advantages:**
- ✅ Faster installations than npm/yarn
- ✅ Strict dependency resolution (prevents phantom dependencies)
- ✅ Disk space efficient (content-addressable storage)
- ✅ Monorepo support if needed later
- ✅ Already installed in environment

**Lockfile:** `pnpm-lock.yaml` committed to version control

---

## 11. Deterministic Simulation Requirements

### Fixed Timestep Architecture
From [Fixed Timestep Game Loops](https://simplified.media/guides/fixed-timestep-loops):

```typescript
const SIMULATION_HZ = 60;
const FIXED_DT = 1 / SIMULATION_HZ; // 16.67ms

class SimulationLoop {
  private accumulator = 0;
  private lastTime = 0;
  
  start() {
    this.lastTime = performance.now();
    requestAnimationFrame(this.tick.bind(this));
  }
  
  private tick(currentTime: number) {
    const frameTime = Math.min((currentTime - this.lastTime) / 1000, 0.25);
    this.lastTime = currentTime;
    this.accumulator += frameTime;
    
    // Run simulation in fixed steps
    while (this.accumulator >= FIXED_DT) {
      this.simulation.update(FIXED_DT);
      this.accumulator -= FIXED_DT;
    }
    
    // Render with interpolation
    const alpha = this.accumulator / FIXED_DT;
    this.renderer.render(this.simulation.getSnapshot(), alpha);
    
    requestAnimationFrame(this.tick.bind(this));
  }
}
```

### Seeded Random Number Generator
From [Seeded PRNG Research](https://stackoverflow.com/questions/521295/seeding-the-random-number-generator-in-javascript):

```typescript
// Mulberry32 - simple, fast, deterministic
export class SeededRandom {
  private state: number;
  
  constructor(seed: number) {
    this.state = seed;
  }
  
  next(): number {
    let t = this.state += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  }
  
  // For reproducibility: same seed → same sequence
}
```

**Usage:** All randomness in simulation uses `SeededRandom` instance, never `Math.random()`.

---

## Summary Table

| Category | Choice | Version | Key Reason |
|----------|--------|---------|------------|
| **Language** | TypeScript | 5.x | Type safety, AI tooling compatibility |
| **UI Framework** | React + Zustand | 18.x / 4.x | Ecosystem, React-independent state |
| **Build Tool** | Vite | 5.x | Fast HMR, zero-config TS, GitHub Pages ready |
| **Testing** | Vitest | 1.x | Native TS support, Vite integration |
| **2D Rendering** | Canvas 2D API | Native | Simple, sufficient for MVP (30-50 aircraft) |
| **Future 3D** | Three.js | 0.16x+ | OrthographicCamera, glTF support, ecosystem |
| **State Mgmt** | Event-driven + Zustand | Custom / 4.x | Headless simulation, UI separation |
| **Audio** | Web Speech API | Native | Free, offline, text fallback always available |
| **Data** | JSON + Zod | 3.x | Validation, versioning, human-readable |
| **Linting** | ESLint + Prettier | 8.x / 3.x | Industry standard, TypeScript support |
| **Package Mgr** | pnpm | 8.x | Fast, strict, already available |

---

## Next Steps

1. ✅ Initialize project with `pnpm init`
2. ✅ Configure TypeScript strict mode
3. ✅ Set up Vite + React + Vitest
4. ✅ Install ESLint + Prettier
5. ⏳ Create core type definitions (physical units, coordinates)
6. ⏳ Implement simulation clock with fixed timestep
7. ⏳ Build basic Canvas 2D renderer prototype

---

**Document Status:** ✅ Finalized  
**Approval Required:** Yes - Review with stakeholder before implementation begins