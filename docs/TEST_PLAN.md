# Test Plan

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Testing Strategy Overview](#1-testing-strategy-overview)
2. [Test Pyramid](#2-test-pyramid)
3. [Unit Testing](#3-unit-testing)
4. [Integration Testing](#4-integration-testing)
5. [End-to-End Testing](#5-end-to-end-testing)
6. [Performance Testing](#6-performance-testing)
7. [Determinism Verification](#7-determinism-verification)
8. [Browser Compatibility Testing](#8-browser-compatibility-testing)
9. [Test Automation & CI/CD](#9-test-automation--cicd)

---

## 1. Testing Strategy Overview

### 1.1 Quality Goals

| Goal | Target | Measurement |
|------|--------|-------------|
| **Correctness** | Zero critical bugs in MVP | All P0 requirements tested |
| **Reliability** | < 0.1% crash rate during gameplay | Automated stress testing |
| **Determinism** | 100% reproducible results with same seed | Replay verification tests |
| **Performance** | 60 FPS with 30 aircraft | Profiler benchmarks |
| **Maintainability** | > 80% code coverage for core/domain | Coverage reports |

### 1.2 Testing Principles

| Principle | Description |
|-----------|-------------|
| **Test-Driven Development** | Write tests before or alongside implementation |
| **Isolation** | Each test verifies one behavior in isolation |
| **Deterministic** | Tests produce same results every run (no flaky tests) |
| **Fast Feedback** | Unit tests complete in < 5 seconds total |
| **Realistic Scenarios** | Integration/E2E tests mimic actual gameplay |

---

## 2. Test Pyramid

```
           ▲
          ╱ ╲
         ╱   ╲     E2E Tests (Playwright)
        ╱─────╲    - Full browser workflow
       ╱       ╲   - Complete scenario playthrough
      ╱─────────╲  - Screenshot verification
     ╱           ╲
    ╱ Integration ╲ Integration Tests (Vitest)
   ╱_______________╲ - Multi-component interactions
  ╱                 ╲ - Aircraft lifecycle completion
 ╱___________________╲ - Runway conflict detection
 
╱_____________________╲ Unit Tests (Vitest)
                       - Single functions/classes
                       - Physics calculations
                       - State transitions
                       - Command validation
                       - Utility functions
```

**Distribution Target:**
- **Unit Tests:** 70% of total test count, fastest execution
- **Integration Tests:** 25% of total test count, medium speed
- **E2E Tests:** 5% of total test count, slowest but most realistic

---

## 3. Unit Testing

### 3.1 Scope

Unit tests verify individual functions and classes in isolation:

| Module | Test Focus | Example Tests |
|--------|-----------|---------------|
| **Core/Math** | Vector operations, interpolation | `vector2d.test.ts`, `interpolation.test.ts` |
| **Core/Units** | Unit conversions, branded types | `distance.test.ts`, `speed.test.ts` |
| **Core/Clock** | Simulation timing | `simulation-clock.test.ts` |
| **Core/RNG** | Seeded random number generation | `seeded-random.test.ts` |
| **Core/Physics** | Flight model calculations | `turn-dynamics.test.ts`, `climb-rate.test.ts` |
| **Domain/Simulation** | State machine transitions | `phase-transitions.test.ts` |
| **Application/Commands** | Command validation logic | `command-validator.test.ts` |

### 3.2 Unit Test Structure

```typescript
// test/unit/core/physics/turn-dynamics.test.ts
import { describe, it, expect } from 'vitest';
import { updateHeadingDuringTurn, calculateTurnDirection } from '../../../../src/core/physics/turn-model';
import { degrees, normalizeHeading } from '../../../../src/core/units/angle';

describe('Turn dynamics', () => {
  describe('calculateTurnDirection', () => {
    it('returns RIGHT for shortest clockwise path', () => {
      expect(calculateTurnDirection(degrees(0), degrees(90))).toBe('RIGHT');
      expect(calculateTurnDirection(degrees(350), degrees(10))).toBe('RIGHT');
    });
    
    it('returns LEFT for shortest counter-clockwise path', () => {
      expect(calculateTurnDirection(degrees(0), degrees(270))).toBe('LEFT');
      expect(calculateTurnDirection(degrees(10), degrees(350))).toBe('LEFT');
    });
    
    it('handles wrap-around correctly', () => {
      // From 350° to 10° should be RIGHT (20° clockwise vs 340° counter-clockwise)
      expect(calculateTurnDirection(degrees(350), degrees(10))).toBe('RIGHT');
    });
  });
  
  describe('updateHeadingDuringTurn', () => {
    it('achieves standard rate turn (3°/sec) at appropriate speed', () => {
      const initialHeading = degrees(0);
      const targetHeading = degrees(90);
      const speed = knots(200); // Standard rate turn speed for jet
      const profile = A320_PROFILE;
      
      let heading = initialHeading;
      const dt = 1 / 60; // 60 Hz
      
      // Simulate for 60 seconds (should achieve ~180° turn at standard rate)
      for (let i = 0; i < 3600; i++) {
        heading = updateHeadingDuringTurn(heading, targetHeading, speed, profile, dt);
      }
      
      const totalTurn = Math.abs(normalizeHeading(heading - initialHeading));
      expect(totalTurn).toBeCloseTo(180, 0); // Within 1 degree tolerance
    });
    
    it('respects maximum bank angle limit', () => {
      const highSpeed = knots(300);
      const profile = A320_PROFILE;
      
      let heading = degrees(0);
      const targetHeading = degrees(90);
      
      // At high speed, turn rate should be limited by max bank angle
      for (let i = 0; i < 600; i++) {
        heading = updateHeadingDuringTurn(heading, targetHeading, highSpeed, profile, 1/60);
      }
      
      // Should not exceed physically possible turn rate
      const turnRateDegPerSec = Math.abs(normalizeHeading(heading - degrees(0))) / 10; // Over 10 sec
      expect(turnRateDegPerSec).toBeLessThanOrEqual(profile.turn.maxBankAngle * 0.5);
    });
  });
});
```

### 3.3 Unit Test Coverage Targets

| Module | Target Coverage | Rationale |
|--------|----------------|-----------|
| **Core/Math** | 95%+ | Critical for correctness, easy to test |
| **Core/Units** | 100% | Conversion functions must be perfect |
| **Core/Physics** | 90%+ | Complex calculations need thorough testing |
| **Domain/Simulation** | 85%+ | State machines have many edge cases |
| **Application/Commands** | 90%+ | Validation logic prevents bugs |
| **Rendering** | 60% | Visual output harder to unit test |
| **UI Components** | 50% | React components tested via E2E instead |

---

## 4. Integration Testing

### 4.1 Scope

Integration tests verify interactions between multiple components:

| Test Suite | Components Tested | Scenario |
|------------|------------------|----------|
| **Aircraft Lifecycle** | SimulationEngine + AircraftManager + Physics | Complete departure from gate to exit |
| **Runway Operations** | RunwayController + SafetyChecker + AircraftManager | Landing sequence with spacing |
| **Command Processing** | CommandBus + SimulationEngine + StateMachine | Valid/invalid command sequences |
| **Scenario Progression** | ScenarioManager + Timetable + Scoring | Full scenario completion with score |

### 4.2 Integration Test Structure

```typescript
// test/integration/aircraft-lifecycle.test.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { createSimulationEngine } from '../../src/core/simulation/SimulationEngine';
import { FIXED_DT } from '../../src/core/clock/constants';

describe('Aircraft lifecycle integration', () => {
  let engine: SimulationEngine;
  
  beforeEach(() => {
    engine = createSimulationEngine({ seed: 42, scenario: 'test-scenario' });
  });
  
  it('completes full departure cycle successfully', () => {
    // Spawn aircraft at gate
    engine.spawnAircraft({
      id: 'AC001',
      type: 'A320',
      callsign: 'JAL123',
      gate: 'GATE_5',
    });
    
    // Issue pushback clearance
    const pushbackResult = engine.executeCommand({
      type: 'PUSHBACK_APPROVED',
      aircraftId: 'AC001',
      direction: 'LEFT',
    });
    expect(pushbackResult.success).toBe(true);
    
    // Advance simulation until pushback complete (~60 seconds)
    advanceSimulation(engine, 3600); // 3600 ticks = 60 sec at 60 Hz
    
    let aircraft = engine.getAircraft('AC001');
    expect(aircraft.phase).toBe('TAXI_OUT');
    
    // Issue taxi clearance
    const taxiResult = engine.executeCommand({
      type: 'TAXI_CLEARANCE',
      aircraftId: 'AC001',
      route: ['GATE_5_EXIT', 'INT_A_B', 'RWY34R_HOLDING'],
      destination: 'RWY34R_HOLDING',
    });
    expect(taxiResult.success).toBe(true);
    
    // Advance until reaching holding point (~180 seconds)
    advanceSimulation(engine, 10800);
    
    aircraft = engine.getAircraft('AC001');
    expect(aircraft.phase).toBe('WAITING_BEFORE_RUNWAY');
    
    // Ensure runway is clear
    engine.setRunwayOccupancy('RWY34R', null);
    
    // Issue takeoff clearance
    const takeoffResult = engine.executeCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC001',
      runway: 'RWY34R',
    });
    expect(takeoffResult.success).toBe(true);
    
    // Advance through takeoff and climb (~300 seconds)
    advanceSimulation(engine, 18000);
    
    aircraft = engine.getAircraft('AC001');
    expect(['INITIAL_CLIMB', 'EN_ROUTE_DEPARTURE', 'EXITED_AIRSPACE']).toContain(aircraft.phase);
  });
  
  it('rejects takeoff without clearance', () => {
    engine.spawnAircraft({ id: 'AC001', type: 'A320', phase: 'WAITING_BEFORE_RUNWAY' });
    
    // Try to takeoff without clearance
    const result = engine.executeCommand({
      type: 'CLEAR_TAKEOFF',
      aircraftId: 'AC001',
      runway: 'RWY34R',
    });
    
    // Should fail because no prior taxi clearance or hold short released
    expect(result.success).toBe(false);
    expect(result.errorCode).toBeDefined();
  });
});
```

### 4.3 Integration Test Scenarios

| Scenario | Components | Success Criteria |
|----------|-----------|------------------|
| **Single departure** | Engine + Aircraft + Runway | Aircraft exits airspace safely |
| **Single arrival** | Engine + Aircraft + Runway + Gates | Aircraft reaches gate, scenario completes |
| **Mixed operations** | Engine + Multiple aircraft + Runway | No conflicts, proper sequencing |
| **Go-around procedure** | Engine + Aircraft + SafetyChecker | Go-around executed, re-approach or hold |
| **Runway conflict detection** | Engine + RunwayController + SafetyChecker | Conflict detected and warned |

---

## 5. End-to-End Testing

### 5.1 Scope

E2E tests verify complete user workflows in actual browser:

| Test Suite | Workflow | Verification Method |
|------------|---------|---------------------|
| **Tutorial Completion** | Play through tutorial scenario | All objectives met, score displayed |
| **UI Interaction** | Click aircraft, issue commands, pan/zoom | Visual feedback correct |
| **Scenario Loading** | Load different scenarios | Correct airport/aircraft loaded |
| **Save/Load** | Save mid-scenario, reload, continue | State preserved exactly |

### 5.2 E2E Test Structure (Playwright)

```typescript
// test/e2e/tutorial-completion.spec.ts
import { test, expect } from '@playwright/test';

test('complete tutorial scenario successfully', async ({ page }) => {
  // Navigate to game
  await page.goto('http://localhost:3000');
  
  // Wait for game to load
  await page.waitForSelector('[data-testid="game-canvas"]');
  
  // Click "Start Tutorial" button
  await page.click('[data-testid="start-tutorial-button"]');
  
  // Verify tutorial overlay appears
  await expect(page.locator('[data-testid="tutorial-overlay"]')).toBeVisible();
  
  // Follow tutorial steps:
  // Step 1: Select aircraft
  await page.click('[data-testid="aircraft-AC001"]');
  await expect(page.locator('[data-testid="selected-aircraft-panel"]')).toContainText('JAL123');
  
  // Step 2: Issue pushback
  await page.click('[data-testid="pushback-button"]');
  await expect(page.locator('[data-testid="radio-log"]')).toContainText('pushback approved');
  
  // Step 3: Wait for pushback complete (simulated time passes)
  await page.waitForFunction(() => {
    return window.gameState?.aircraft.get('AC001')?.phase === 'TAXI_OUT';
  }, { timeout: 10000 });
  
  // Step 4: Issue taxi clearance
  await page.click('[data-testid="taxi-button"]');
  await page.selectOption('[data-testid="taxi-route-select"]', 'RWY34R_HOLDING');
  await page.click('[data-testid="confirm-taxi-button"]');
  
  // ... continue through all tutorial steps
  
  // Verify scenario completion
  await expect(page.locator('[data-testid="scenario-complete-modal"]')).toBeVisible();
  await expect(page.locator('[data-testid="final-score"]')).toContainText('Grade: A');
});

test('canvas renders aircraft correctly', async ({ page }) => {
  await page.goto('http://localhost:3000');
  await page.waitForSelector('[data-testid="game-canvas"]');
  
  // Take screenshot of initial state
  const canvas = page.locator('[data-testid="game-canvas"]');
  await expect(canvas).toHaveScreenshot('initial-state.png', {
    maxDiffPixelRatio: 0.01, // Allow 1% pixel difference
  });
});
```

### 5.3 E2E Test Coverage

| Feature | E2E Test Required? | Rationale |
|---------|-------------------|-----------|
| **Tutorial flow** | ✅ Yes | Critical first-user experience |
| **Command issuance** | ✅ Yes | Core interaction pattern |
| **Canvas rendering** | ⚠️ Optional | Hard to verify visually, rely on manual QA |
| **Zoom/pan controls** | ✅ Yes | Common user action |
| **Score display** | ✅ Yes | End-of-scenario feedback |
| **Audio playback** | ❌ No | Difficult to automate, manual verification |

---

## 6. Performance Testing

### 6.1 Performance Benchmarks

| Metric | Target | Measurement Method | Frequency |
|--------|--------|-------------------|-----------|
| **Tick duration** | < 5ms average | Profiler over 1000 ticks | Every commit |
| **Frame rate** | 60 FPS stable | Chrome DevTools | Manual + automated |
| **Memory usage** | < 200 MB for 30 aircraft | Heap snapshot | Weekly |
| **Load time** | < 5 seconds | Lighthouse audit | Per release |
| **Input latency** | < 100ms | Manual measurement | Spot checks |

### 6.2 Performance Test Implementation

```typescript
// test/performance/simulation-benchmark.test.ts
import { describe, it, expect } from 'vitest';
import { createSimulationEngine } from '../../src/core/simulation/SimulationEngine';

describe('Simulation performance', () => {
  it('processes 1000 ticks in under 5 seconds', () => {
    const engine = createSimulationEngine({ seed: 42 });
    
    // Spawn 30 aircraft
    for (let i = 0; i < 30; i++) {
      engine.spawnAircraft({
        id: `AC${i.toString().padStart(3, '0')}`,
        type: ['A320', 'B777', 'E190'][i % 3],
        phase: 'EN_ROUTE_DEPARTURE',
      });
    }
    
    const startTime = performance.now();
    
    // Run 1000 ticks (approximately 16.7 seconds of simulation time)
    for (let i = 0; i < 1000; i++) {
      engine.update(1 / 60);
    }
    
    const duration = performance.now() - startTime;
    
    // Should complete in under 5 seconds on modern hardware
    expect(duration).toBeLessThan(5000);
    
    console.log(`Processed 1000 ticks with 30 aircraft in ${duration.toFixed(2)}ms`);
  });
  
  it('maintains memory stability over extended run', () => {
    const engine = createSimulationEngine({ seed: 42 });
    
    // Spawn 50 aircraft
    for (let i = 0; i < 50; i++) {
      engine.spawnAircraft({ id: `AC${i}`, type: 'A320' });
    }
    
    const initialMemory = process.memoryUsage().heapUsed;
    
    // Run for 10,000 ticks (~3 minutes simulation time)
    for (let i = 0; i < 10000; i++) {
      engine.update(1 / 60);
      
      // Periodically check memory
      if (i % 1000 === 0) {
        const currentMemory = process.memoryUsage().heapUsed;
        const growthMB = (currentMemory - initialMemory) / (1024 * 1024);
        
        // Memory growth should be minimal (< 10 MB over 10k ticks)
        expect(growthMB).toBeLessThan(10);
      }
    }
  });
});
```

---

## 7. Determinism Verification

### 7.1 Determinism Tests

Determinism is critical for replay functionality and debugging:

```typescript
// test/integration/determinism.test.ts
describe('Simulation determinism', () => {
  it('produces identical results with same seed and commands', () => {
    const seed = 12345;
    const commands: ATCCommand[] = [
      { type: 'PUSHBACK_APPROVED', aircraftId: 'AC001', direction: 'LEFT' },
      { type: 'TAXI_CLEARANCE', aircraftId: 'AC001', route: [...], destination: 'RWY34R' },
      { type: 'CLEAR_TAKEOFF', aircraftId: 'AC001', runway: 'RWY34R' },
      // ... more commands
    ];
    
    // Run simulation twice with same seed
    const run1 = createAndRunSimulation(seed, commands);
    const run2 = createAndRunSimulation(seed, commands);
    
    // Final states must be identical
    expect(run1.finalState).toEqual(run2.finalState);
    
    // Event logs must match exactly
    expect(run1.eventLog).toEqual(run2.eventLog);
  });
  
  it('is unaffected by frame rate variations', () => {
    const commands: ATCCommand[] = [/* ... */];
    
    // Run at different effective frame rates
    const results = [30, 60, 144].map(fps => 
      runSimulationWithFrameRate(fps, commands)
    );
    
    // All runs should produce identical final state
    expect(results[0]).toEqual(results[1]);
    expect(results[1]).toEqual(results[2]);
  });
  
  it('replay reproduces exact state from command log', () => {
    const seed = 42;
    const commands: ATCCommand[] = generateRandomCommandSequence(seed, 100);
    
    // Original run
    const originalRun = createAndRunSimulation(seed, commands);
    
    // Replay from saved command log
    const replayedRun = replayFromCommandLog(seed, commands);
    
    expect(replayedRun.finalState).toEqual(originalRun.finalState);
  });
});
```

### 7.2 Random Number Generator Tests

```typescript
// test/unit/core/rng/seeded-random.test.ts
describe('SeededRandom', () => {
  it('produces same sequence for same seed', () => {
    const rng1 = new SeededRandom(42);
    const rng2 = new SeededRandom(42);
    
    const sequence1 = Array.from({ length: 100 }, () => rng1.next());
    const sequence2 = Array.from({ length: 100 }, () => rng2.next());
    
    expect(sequence1).toEqual(sequence2);
  });
  
  it('produces different sequences for different seeds', () => {
    const rng1 = new SeededRandom(42);
    const rng2 = new SeededRandom(43);
    
    const value1 = rng1.next();
    const value2 = rng2.next();
    
    expect(value1).not.toBe(value2);
  });
  
  it('generates uniform distribution', () => {
    const rng = new SeededRandom(42);
    const samples = Array.from({ length: 10000 }, () => rng.next());
    
    // Check mean is close to 0.5
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    expect(mean).toBeCloseTo(0.5, 2);
    
    // Check all values in [0, 1)
    expect(samples.every(v => v >= 0 && v < 1)).toBe(true);
  });
});
```

---

## 8. Browser Compatibility Testing

### 8.1 Supported Browsers

| Browser | Minimum Version | Testing Priority |
|---------|----------------|------------------|
| **Chrome** | 100+ | Primary (most users) |
| **Firefox** | 100+ | High |
| **Safari** | 15+ | Medium (macOS/iOS users) |
| **Edge** | 100+ | Medium (Windows enterprise) |

### 8.2 Compatibility Test Matrix

```yaml
# .github/workflows/browser-tests.yml
strategy:
  matrix:
    browser: [chromium, firefox, webkit]
    os: [ubuntu-latest, windows-latest, macos-latest]
```

### 8.3 Feature Detection Tests

```typescript
// test/e2e/compatibility.spec.ts
test('Web Speech API availability check', async ({ page }) => {
  await page.goto('http://localhost:3000');
  
  const hasSpeechSynthesis = await page.evaluate(() => {
    return 'speechSynthesis' in window;
  });
  
  if (!hasSpeechSynthesis) {
    // Verify graceful degradation (text-only mode)
    await expect(page.locator('[data-testid="radio-log"]')).toBeVisible();
    console.warn('Web Speech API not available, using text fallback');
  }
});

test('Canvas 2D rendering works', async ({ page }) => {
  await page.goto('http://localhost:3000');
  
  const canvasSupported = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext && canvas.getContext('2d'));
  });
  
  expect(canvasSupported).toBe(true);
});
```

---

## 9. Test Automation & CI/CD

### 9.1 Continuous Integration Pipeline

```yaml
# .github/workflows/ci.yml
name: CI

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main]

jobs:
  test:
    runs-on: ubuntu-latest
    
    strategy:
      matrix:
        node-version: [20.x, 22.x]
    
    steps:
      - uses: actions/checkout@v4
      
      - name: Setup Node.js ${{ matrix.node-version }}
        uses: actions/setup-node@v4
        with:
          node-version: ${{ matrix.node-version }}
          cache: 'pnpm'
      
      - name: Install dependencies
        run: pnpm install --frozen-lockfile
      
      - name: Type check
        run: pnpm run type-check
      
      - name: Lint
        run: pnpm run lint
      
      - name: Format check
        run: pnpm run format:check
      
      - name: Unit tests
        run: pnpm run test --run
        
      - name: Integration tests
        run: pnpm run test:integration --run
      
      - name: Upload coverage
        uses: codecov/codecov-action@v3
        with:
          files: ./coverage/lcov.info
      
      - name: Build
        run: pnpm run build
      
      - name: E2E tests (Playwright)
        run: |
          pnpm exec playwright install --with-deps
          pnpm run test:e2e
        env:
          CI: true
```

### 9.2 Test Scripts in package.json

```json
{
  "scripts": {
    "test": "vitest",
    "test:ui": "vitest --ui",
    "test:unit": "vitest run test/unit",
    "test:integration": "vitest run test/integration",
    "test:e2e": "playwright test",
    "test:e2e:ui": "playwright test --ui",
    "test:performance": "vitest run test/performance",
    "test:all": "pnpm run test:unit && pnpm run test:integration && pnpm run test:e2e",
    "coverage": "vitest run --coverage"
  }
}
```

### 9.3 Pre-commit Hooks

```json
// .husky/pre-commit
#!/usr/bin/env sh
. "$(dirname -- "$0")/_/husky.sh"

pnpm run type-check
pnpm run lint
pnpm run test:unit --run
```

---

## Appendix A: Test Data Management

### Fixture Files

```
test/fixtures/
├── airports/
│   ├── sakura-international.json    # Fictional airport for testing
│   └── minimal-airport.json         # Simplified airport for fast tests
├── aircraft-types/
│   ├── a320-profile.json
│   ├── b777-profile.json
│   └── e190-profile.json
├── scenarios/
│   ├── tutorial-scenario.json
│   ├── single-departure.json
│   └── rush-hour.json
└── command-logs/
    ├── perfect-tutorial-run.json
    └── failed-departure-sequence.json
```

### Mock Data Generators

```typescript
// test/fixtures/generators.ts
export function createMockAircraft(overrides: Partial<AircraftState> = {}): AircraftState {
  return {
    id: 'AC_TEST',
    callsign: 'TEST123',
    type: 'A320',
    position: { x: 0, y: 0 },
    altitude: altitudeMSL(0),
    speed: knots(0),
    heading: degrees(0),
    phase: 'AT_GATE',
    // ... defaults
    ...overrides,
  };
}

export function createMockAirport(): AirportData {
  return {
    icaoCode: 'TEST',
    // ... minimal valid airport data
  };
}
```

---

## Appendix B: Debugging Failed Tests

### Common Failure Patterns

| Failure Type | Likely Cause | Debug Strategy |
|--------------|--------------|----------------|
| **Flaky test** | Non-deterministic behavior | Check for `Math.random()`, async timing issues |
| **Timeout** | Infinite loop or slow operation | Profile code, add logging |
| **Assertion error** | Logic bug | Add console.log to trace state changes |
| **Memory leak** | Objects not cleaned up | Heap snapshot comparison |

### Debug Mode Utilities

```typescript
// src/core/debug.ts
export function enableDebugMode(): void {
  // Enable verbose logging
  console.level = 'debug';
  
  // Add state inspection helpers
  window.inspectAircraft = (id: AircraftId) => {
    const aircraft = simulationEngine.getAircraft(id);
    console.table(aircraft);
    return aircraft;
  };
  
  window.inspectRunway = (id: RunwayId) => {
    const occupancy = runwayController.getOccupancy(id);
    console.table(occupancy);
    return occupancy;
  };
}
```

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Set up Vitest + Playwright infrastructure in Phase 1, write tests alongside implementation