# Safety Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Safety Philosophy](#1-safety-philosophy)
2. [Separation Standards](#2-separation-standards)
3. [Separation Violation Detection](#3-separation-violation-detection)
4. [Runway Safety](#4-runway-safety)
5. [Warning System](#5-warning-system)
6. [Safety Event Logging](#6-safety-event-logging)
7. [Emergency Procedures](#7-emergency-procedures)

---

## 1. Safety Philosophy

### 1.1 Core Principle: Safety Over Everything

In real air traffic control, **safety is the paramount concern**. This principle drives every design decision in this simulation:

| Priority Level | Concern | Game Impact |
|----------------|---------|-------------|
| **P0 - Critical** | Collision prevention | Game over if collision occurs |
| **P1 - High** | Separation maintenance | Major score penalty, warning issued |
| **P2 - Medium** | Runway incursion prevention | Significant penalty, immediate alert |
| **P3 - Low** | Weather deviations | Minor penalty (future feature) |

### 1.2 What We Simulate vs Abstract

| Aspect | Simulated Level | Rationale |
|--------|----------------|-----------|
| **Lateral separation** | Full detection with warnings | Core gameplay mechanic |
| **Vertical separation** | Basic detection (MVP), enhanced later | Simplified for initial scope |
| **Wake turbulence** | Not simulated in MVP | Deferred to Phase 7+ |
| **Terrain clearance** | Not simulated | Airport is flat, no terrain conflicts |
| **Weather avoidance** | Future feature | Phase 7+ addition |

### 1.3 Player Responsibility Model

The player (as controller) is **responsible for maintaining safe separation**. The simulation provides:
- ✅ Real-time monitoring and warnings
- ✅ Clear visual indication of potential conflicts
- ✅ Audio alerts for critical situations
- ❌ Automatic collision avoidance (player must act)

**Design principle:** Players should learn from mistakes, not be protected from consequences. However, failures should be **educational**, not frustrating.

---

## 2. Separation Standards

### 2.1 Lateral Separation Minima

Based on [FAA Radar Separation Standards](https://www.faa.gov/air_traffic/publications/ATpubs/ATC/atc0505.html) and VATSIM guidelines:

| Airspace Class | IFR-IFR Separation | VFR-VFR Separation | Mixed Operations |
|----------------|-------------------|-------------------|------------------|
| **Tower Control Zone** | Visual (see-and-avoid) | Visual | Visual |
| **Terminal Radar (TMA)** | 3 NM | 1.5 NM | 1.5 NM |
| **En Route (Class A/C)** | 3 NM | N/A | 3 NM |

**MVP Implementation:** Use **3 NM lateral separation** as the standard for all airborne aircraft within controlled airspace.

```typescript
const MIN_LATERAL_SEPARATION_NM = 3.0; // Nautical miles
const MIN_LATERAL_SEPARATION_METERS = meters(5556); // 3 NM × 1852 m/NM
```

### 2.2 Vertical Separation Minima

| Altitude Range | Vertical Separation |
|----------------|---------------------|
| **Below FL290** (< 29,000 ft) | 1,000 feet |
| **Above FL290** (≥ 29,000 ft) | 2,000 feet (RVSM) |

**MVP Implementation:** Simplified to **1,000 feet vertical separation** for all altitudes (most operations in MVP are below FL290).

```typescript
const MIN_VERTICAL_SEPARATION_FT = 1000; // Feet
```

### 2.3 Combined Separation Check

Aircraft are considered "positively separated" if **either** lateral OR vertical separation is maintained:

```typescript
function isPositivelySeparated(
  aircraft1: AircraftState,
  aircraft2: AircraftState
): boolean {
  const lateralDistance = calculateLateralDistance(aircraft1.position, aircraft2.position);
  const verticalDistance = Math.abs(aircraft1.altitude - aircraft2.altitude);
  
  // Either sufficient lateral OR vertical separation is acceptable
  return (
    lateralDistance >= MIN_LATERAL_SEPARATION_METERS ||
    verticalDistance >= MIN_VERTICAL_SEPARATION_FT
  );
}
```

### 2.4 Special Cases

#### Ground Operations
Aircraft on the ground (taxiing, takeoff roll, landing roll) are **exempt from standard separation rules** but subject to runway safety rules (see Section 4).

```typescript
function shouldCheckSeparation(ac1: AircraftState, ac2: AircraftState): boolean {
  // Skip if either aircraft is on ground and not relevant
  const ac1OnGround = ['AT_GATE', 'PUSHBACK', 'TAXI_OUT', 'WAITING_BEFORE_RUNWAY', 
                       'TAKEOFF_ROLL', 'LANDING_ROLL', 'TAXI_IN'].includes(ac1.phase);
  const ac2OnGround = ['AT_GATE', 'PUSHBACK', 'TAXI_OUT', 'WAITING_BEFORE_RUNWAY', 
                       'TAKEOFF_ROLL', 'LANDING_ROLL', 'TAXI_IN'].includes(ac2.phase);
  
  // Only check separation if both are airborne OR one is airborne and relevant
  if (ac1OnGround && ac2OnGround) return false;
  
  // Check if at least one is airborne and within controlled airspace
  const ac1Airborne = !ac1OnGround && ac1.phase !== 'EXITED_AIRSPACE';
  const ac2Airborne = !ac2OnGround && ac2.phase !== 'EXITED_AIRSPACE';
  
  return ac1Airborne || ac2Airborne;
}
```

#### Departure/Arrival Corridors
Aircraft following published SID/STAR routes may have relaxed separation requirements. **MVP simplification:** Ignore this complexity, apply standard separation to all aircraft.

---

## 3. Separation Violation Detection

### 3.1 Detection Algorithm

```typescript
class SafetyChecker {
  private readonly CHECK_INTERVAL_TICKS = 6; // Check every 0.1 seconds (6 ticks at 60 Hz)
  private tickCounter = 0;
  
  checkAll(aircraft: readonly AircraftState[]): void {
    this.tickCounter++;
    
    // Only run expensive checks periodically
    if (this.tickCounter % this.CHECK_INTERVAL_TICKS !== 0) return;
    
    const airborneAircraft = aircraft.filter(ac => this.isAirborneAndRelevant(ac));
    
    // Pairwise comparison (O(n²) but acceptable for < 100 aircraft)
    for (let i = 0; i < airborneAircraft.length; i++) {
      for (let j = i + 1; j < airborneAircraft.length; j++) {
        this.checkPairSeparation(airborneAircraft[i], airborneAircraft[j]);
      }
    }
  }
  
  private checkPairSeparation(ac1: AircraftState, ac2: AircraftState): void {
    const lateralDistance = calculateLateralDistance(ac1.position, ac2.position);
    const verticalDistance = Math.abs(ac1.altitude - ac2.altitude);
    
    // Check if separation is violated
    const lateralViolation = lateralDistance < MIN_LATERAL_SEPARATION_METERS;
    const verticalViolation = verticalDistance < MIN_VERTICAL_SEPARATION_FT;
    
    if (lateralViolation && verticalViolation) {
      // Both violated → SAFETY VIOLATION
      this.emitViolation(ac1, ac2, lateralDistance, verticalDistance, 'SEVERE');
    } else if (lateralViolation || verticalViolation) {
      // One approaching minimum → WARNING
      this.emitWarning(ac1, ac2, lateralDistance, verticalDistance);
    }
  }
  
  private emitViolation(
    ac1: AircraftState,
    ac2: AircraftState,
    lateralNM: number,
    verticalFT: number,
    severity: 'SEVERE' | 'MODERATE' | 'MINOR'
  ): void {
    this.eventBus.emit({
      type: 'SEPARATION_VIOLATION',
      aircraft1: ac1.id,
      aircraft2: ac2.id,
      lateralDistanceNM: metersToNauticalMiles(meters(lateralNM)),
      verticalDistanceFT: verticalFT,
      severity,
      timestamp: this.clock.getTime(),
    });
  }
}
```

### 3.2 Violation Severity Classification

| Severity | Lateral Distance | Vertical Distance | Response |
|----------|-----------------|-------------------|----------|
| **SEVERE** | < 1.5 NM | < 500 ft | Immediate alert, mandatory correction |
| **MODERATE** | 1.5-2.5 NM | 500-800 ft | Warning issued, player should correct |
| **MINOR** | 2.5-3.0 NM | 800-1000 ft | Advisory only, monitor situation |

### 3.3 Prediction-Based Warnings (Future Enhancement)

For advanced gameplay, predict future positions and warn before violation occurs:

```typescript
function predictFuturePosition(
  aircraft: AircraftState,
  lookaheadSeconds: number
): WorldPosition {
  // Simple linear projection (ignores turns for MVP)
  const speedMPS = knotsToMPS(aircraft.speed);
  const headingRad = degreesToRadians(aircraft.heading);
  
  return {
    x: aircraft.position.x + speedMPS * Math.sin(headingRad) * lookaheadSeconds,
    y: aircraft.position.y + speedMPS * Math.cos(headingRad) * lookaheadSeconds,
  };
}

function checkPredictedConflict(
  ac1: AircraftState,
  ac2: AircraftState,
  lookaheadSeconds: number = 30
): boolean {
  const futurePos1 = predictFuturePosition(ac1, lookaheadSeconds);
  const futurePos2 = predictFuturePosition(ac2, lookaheadSeconds);
  
  const predictedDistance = calculateLateralDistance(futurePos1, futurePos2);
  
  return predictedDistance < MIN_LATERAL_SEPARATION_METERS;
}
```

**MVP Decision:** Defer prediction-based warnings to Phase 6+. Start with reactive detection only.

---

## 4. Runway Safety

### 4.1 Runway Incursion Definition

A **runway incursion** occurs when:
1. An aircraft enters the active runway without clearance, OR
2. Two aircraft occupy the same runway simultaneously (one landing, one departing)

### 4.2 Runway Occupancy Tracking

```typescript
interface RunwayOccupancyState {
  runwayId: RunwayId;
  isOccupied: boolean;
  occupyingAircraftId: AircraftId | null;
  
  // For sequencing
  landingSequence: AircraftId[];  // Ordered list cleared to land
  departureQueue: AircraftId[];   // Aircraft waiting for takeoff
  
  // Timing predictions
  estimatedVacateTime?: number;   // When current occupant will exit
}

class RunwayController {
  private occupancyStates: Map<RunwayId, RunwayOccupancyState> = new Map();
  
  updateOccupancy(aircraft: AircraftState): void {
    const runwayId = aircraft.assignedRunway;
    if (!runwayId) return;
    
    const state = this.getOrCreateState(runwayId);
    
    // Check if aircraft is on runway
    const isOnRunway = this.isAircraftOnRunway(aircraft, runwayId);
    
    if (isOnRunway && !state.isOccupied) {
      // Aircraft entering runway
      state.isOccupied = true;
      state.occupyingAircraftId = aircraft.id;
      
      this.eventBus.emit({
        type: 'RUNWAY_OCCUPIED',
        runway: runwayId,
        aircraftId: aircraft.id,
      });
    } else if (!isOnRunway && state.isOccupied) {
      // Aircraft exiting runway
      state.isOccupied = false;
      state.occupyingAircraftId = null;
      
      this.eventBus.emit({
        type: 'RUNWAY_VACATED',
        runway: runwayId,
        aircraftId: aircraft.id,
      });
    }
  }
  
  private isAircraftOnRunway(aircraft: AircraftState, runwayId: RunwayId): boolean {
    // Aircraft is on runway if:
    // 1. Phase indicates runway operation (TAKEOFF_ROLL, LANDING_ROLL)
    // 2. Position is within runway boundaries
    
    const runwayPhases = ['TAKEOFF_ROLL', 'LANDING_ROLL'];
    if (runwayPhases.includes(aircraft.phase)) return true;
    
    // Geometric check for taxiing aircraft
    const runway = this.getRunwayData(runwayId);
    return this.isPositionOverRunway(aircraft.position, runway);
  }
}
```

### 4.3 Runway Conflict Detection

```typescript
function detectRunwayConflict(
  runway: RunwayData,
  aircraft1: AircraftState,
  aircraft2: AircraftState
): RunwayConflict | null {
  // Case 1: Both on final approach to same runway
  const bothOnFinal = 
    aircraft1.phase === 'FINAL_APPROACH' && 
    aircraft2.phase === 'FINAL_APPROACH' &&
    aircraft1.assignedRunway === runway.id &&
    aircraft2.assignedRunway === runway.id;
  
  if (bothOnFinal) {
    const spacing = calculateLandingSpacing(aircraft1, aircraft2);
    if (spacing < MIN_LANDING_SPACING_SECONDS) {
      return {
        type: 'LANDING_SPACING_VIOLATION',
        runway: runway.id,
        aircraft1: aircraft1.id,
        aircraft2: aircraft2.id,
        spacingSeconds: spacing,
        severity: spacing < 60 ? 'SEVERE' : 'MODERATE',
      };
    }
  }
  
  // Case 2: Mixed operations (landing + departing)
  const mixedOps = 
    (aircraft1.phase === 'FINAL_APPROACH' && aircraft2.phase === 'TAKEOFF_ROLL') ||
    (aircraft2.phase === 'FINAL_APPROACH' && aircraft1.phase === 'TAKEOFF_ROLL');
  
  if (mixedOps) {
    return {
      type: 'MIXED_OPERATION_CONFLICT',
      runway: runway.id,
      aircraft1: aircraft1.id,
      aircraft2: aircraft2.id,
      severity: 'SEVERE',
    };
  }
  
  // Case 3: Taxiing onto active runway without clearance
  const taxiingOntoRunway = 
    (aircraft1.phase === 'TAXI_OUT' || aircraft1.phase === 'TAXI_IN') &&
    this.isPositionOverRunway(aircraft1.position, runway) &&
    !this.hasLandingOrTakeoffClearance(aircraft1);
  
  if (taxiingOntoRunway) {
    return {
      type: 'UNAUTHORIZED_RUNWAY_ENTRY',
      runway: runway.id,
      aircraft1: aircraft1.id,
      severity: 'SEVERE',
    };
  }
  
  return null; // No conflict detected
}
```

### 4.4 Landing Spacing Standards

Minimum time spacing between successive landings:

| Wake Category | Minimum Spacing | Rationale |
|---------------|----------------|-----------|
| **Light** (E190, small jets) | 2 minutes | Faster deceleration, smaller wake |
| **Medium** (A320, B737) | 3 minutes | Standard spacing |
| **Heavy** (B777, A350) | 4 minutes | Larger wake, slower performance |

**MVP Implementation:** Use fixed **3-minute spacing** for all aircraft types (simplification). Future phases can implement wake-dependent spacing.

```typescript
const MIN_LANDING_SPACING_SECONDS = 180; // 3 minutes
```

---

## 5. Warning System

### 5.1 Warning Levels

| Level | Trigger | UI Treatment | Audio Cue |
|-------|---------|--------------|-----------|
| **INFO** | Readback received, normal operations | Blue text in radio log | None |
| **ADVISORY** | Separation decreasing but safe | Yellow highlight on aircraft pair | Soft beep |
| **WARNING** | Approaching separation minimum | Orange flashing border | Alert tone |
| **CRITICAL** | Separation violation imminent | Red flashing, modal dialog | Urgent alarm |

### 5.2 Warning Display Format

```typescript
interface SafetyWarning {
  id: string;
  level: 'ADVISORY' | 'WARNING' | 'CRITICAL';
  type: 'SEPARATION' | 'RUNWAY_CONFLICT' | 'UNSTABLE_APPROACH';
  
  aircraft1: AircraftId;
  aircraft2?: AircraftId; // For pairwise warnings
  
  message: string;        // Human-readable description
  suggestion?: string;    // Recommended action
  
  timestamp: number;
  acknowledged: boolean;  // Has player seen this warning?
}

// Example warning display in UI:
{
  id: 'WARN_001',
  level: 'WARNING',
  type: 'SEPARATION',
  aircraft1: 'AC001',
  aircraft2: 'AC002',
  message: 'JAL123 / ANA456 separation decreasing (2.8 NM)',
  suggestion: 'Issue heading change or speed adjustment to AC002',
  timestamp: 1234.5,
  acknowledged: false
}
```

### 5.3 Visual Indicators on Map

Draw connection lines between aircraft with potential conflicts:

```typescript
// In renderer
function drawConflictIndicators(
  ctx: CanvasRenderingContext2D,
  warnings: SafetyWarning[],
  transformer: CoordinateTransformer
): void {
  for (const warning of warnings) {
    if (!warning.aircraft2) continue; // Skip single-aircraft warnings
    
    const ac1 = getAircraft(warning.aircraft1);
    const ac2 = getAircraft(warning.aircraft2);
    
    const screenPos1 = transformer.worldToScreen(ac1.position);
    const screenPos2 = transformer.worldToScreen(ac2.position);
    
    // Color based on severity
    ctx.strokeStyle = warning.level === 'CRITICAL' ? '#ff0000' : 
                      warning.level === 'WARNING' ? '#ffa500' : 
                      '#ffff00';
    ctx.lineWidth = warning.level === 'CRITICAL' ? 3 : 2;
    ctx.setLineDash([5, 5]);
    
    ctx.beginPath();
    ctx.moveTo(screenPos1.x, screenPos1.y);
    ctx.lineTo(screenPos2.x, screenPos2.y);
    ctx.stroke();
    
    // Draw distance label at midpoint
    const midX = (screenPos1.x + screenPos2.x) / 2;
    const midY = (screenPos1.y + screenPos2.y) / 2;
    const distanceNM = calculateLateralDistance(ac1.position, ac2.position);
    
    ctx.fillStyle = ctx.strokeStyle;
    ctx.font = '12px monospace';
    ctx.fillText(`${distanceNM.toFixed(1)} NM`, midX, midY);
  }
}
```

### 5.4 Audio Alerts

```typescript
class SafetyAudioSystem {
  private audioContext: AudioContext | null = null;
  
  playWarningTone(level: 'ADVISORY' | 'WARNING' | 'CRITICAL'): void {
    if (!this.audioContext) {
      this.audioContext = new AudioContext();
    }
    
    const oscillator = this.audioContext.createOscillator();
    const gainNode = this.audioContext.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(this.audioContext.destination);
    
    switch (level) {
      case 'ADVISORY':
        oscillator.frequency.value = 800; // Higher pitch, less urgent
        gainNode.gain.value = 0.1;        // Quiet
        break;
      case 'WARNING':
        oscillator.frequency.value = 600; // Medium pitch
        gainNode.gain.value = 0.3;        // Moderate volume
        break;
      case 'CRITICAL':
        oscillator.frequency.value = 400; // Lower pitch, more alarming
        gainNode.gain.value = 0.5;        // Loud
        break;
    }
    
    oscillator.start();
    oscillator.stop(this.audioContext.currentTime + 0.2); // 200ms beep
  }
}
```

---

## 6. Safety Event Logging

### 6.1 Event Schema

All safety-related events are logged for post-scenario analysis:

```typescript
interface SafetyEventLog {
  timestamp: number;
  eventType: 'SEPARATION_VIOLATION' | 'RUNWAY_INCURSION' | 'WARNING_ISSUED' | 'GO_AROUND';
  
  aircraftIds: AircraftId[];
  
  details: {
    lateralDistanceNM?: number;
    verticalDistanceFT?: number;
    runwayId?: RunwayId;
    severity?: 'MINOR' | 'MODERATE' | 'SEVERE';
  };
  
  playerAction?: string; // What did player do in response?
  outcome?: 'CORRECTED' | 'IGNORED' | 'ESCALATED';
}
```

### 6.2 Log Storage

```typescript
class SafetyEventLogger {
  private logs: SafetyEventLog[] = [];
  
  log(event: SafetyEventLog): void {
    this.logs.push(event);
    
    // In development, also print to console
    if (process.env.NODE_ENV === 'development') {
      console.warn('[SAFETY]', event.eventType, event.details);
    }
  }
  
  getLogsForScenario(): SafetyEventLog[] {
    return [...this.logs]; // Return copy for immutability
  }
  
  generateSummary(): SafetySummary {
    const violations = this.logs.filter(l => l.eventType === 'SEPARATION_VIOLATION');
    const incursions = this.logs.filter(l => l.eventType === 'RUNWAY_INCURSION');
    
    return {
      totalViolations: violations.length,
      severeViolations: violations.filter(v => v.details.severity === 'SEVERE').length,
      totalIncursions: incursions.length,
      firstViolationTime: violations[0]?.timestamp || null,
      lastViolationTime: violations[violations.length - 1]?.timestamp || null,
    };
  }
}
```

---

## 7. Emergency Procedures

### 7.1 Go-Around as Safety Procedure

Go-arounds are **safety mechanisms**, not failures. The system should encourage their use when approaches become unstable:

```typescript
function shouldRecommendGoAround(aircraft: AircraftState): boolean {
  // Check approach stability criteria
  const isStable = checkApproachStability(aircraft);
  
  if (!isStable) {
    this.emit({
      type: 'RADIO_MESSAGE',
      text: `${aircraft.callsign}, approach unstable, recommend go-around`,
      priority: 'WARNING',
    });
    return true;
  }
  
  return false;
}

function checkApproachStability(aircraft: AircraftState): boolean {
  const profile = getPerformanceProfile(aircraft.type);
  
  // Criteria for stable approach:
  // 1. On glide path (within ±100 ft)
  // 2. Speed within Vref +20/-5 knots
  // 3. Configuration stable (gear down, flaps landed)
  // 4. Sink rate < 1000 fpm
  
  const altitudeError = Math.abs(aircraft.altitude - calculateGlidePathAltitude(aircraft));
  const speedError = aircraft.speed - profile.approach.vrefSpeed;
  const sinkRate = aircraft.verticalSpeed;
  
  return (
    altitudeError <= altitudeFeetMSL(100) &&
    speedError >= knots(-5) && speedError <= knots(20) &&
    sinkRate <= verticalSpeedFPM(1000)
  );
}
```

### 7.2 Emergency Scenarios (Future Enhancement)

Planned for Phase 7+:

| Scenario | Trigger | Player Response |
|----------|---------|-----------------|
| **Engine failure** | Random event or scripted | Issue emergency clearance, direct to nearest runway |
| **Medical emergency** | Passenger reports illness | Priority landing, expedite clearance |
| **Bad weather** | Visibility drops below minimums | Hold, divert, or continue with caution |
| **System failure** | Radio/nav equipment fails | Coordinate with pilot, provide visual signals (future) |

These add dramatic tension but are deferred until core safety systems are solid.

---

## Appendix A: Safety Testing Strategy

### Unit Tests for Separation Detection

```typescript
describe('Separation violation detection', () => {
  it('detects severe violation when both lateral and vertical minima breached', () => {
    const ac1 = createMockAircraft({ 
      position: { x: 0, y: 0 }, 
      altitude: altitudeMSL(5000) 
    });
    const ac2 = createMockAircraft({ 
      position: { x: meters(3000), y: 0 }, // ~1.6 NM away
      altitude: altitudeMSL(5300)          // Only 300 ft difference
    });
    
    const checker = new SafetyChecker();
    let violationEmitted = false;
    
    checker.on('SEPARATION_VIOLATION', () => { violationEmitted = true; });
    checker.checkPairSeparation(ac1, ac2);
    
    expect(violationEmitted).toBe(true);
  });
  
  it('does not emit warning when properly separated', () => {
    const ac1 = createMockAircraft({ position: { x: 0, y: 0 } });
    const ac2 = createMockAircraft({ position: { x: meters(6000), y: 0 } }); // > 3 NM
    
    const checker = new SafetyChecker();
    let warningEmitted = false;
    
    checker.on('SEPARATION_WARNING', () => { warningEmitted = true; });
    checker.checkPairSeparation(ac1, ac2);
    
    expect(warningEmitted).toBe(false);
  });
});
```

### Integration Tests for Runway Conflicts

```typescript
describe('Runway conflict detection', () => {
  it('detects mixed operation conflict (landing + departing)', () => {
    const engine = createSimulationEngine();
    
    // Spawn aircraft on final approach
    engine.spawnAircraft({ id: 'AC001', phase: 'FINAL_APPROACH', assignedRunway: 'RWY34R' });
    
    // Spawn aircraft beginning takeoff roll
    engine.spawnAircraft({ id: 'AC002', phase: 'TAKEOFF_ROLL', assignedRunway: 'RWY34R' });
    
    const conflict = engine.getRunwayController().detectConflict('RWY34R');
    
    expect(conflict).not.toBeNull();
    expect(conflict.type).toBe('MIXED_OPERATION_CONFLICT');
    expect(conflict.severity).toBe('SEVERE');
  });
});
```

---

## Appendix B: Safety Metrics Dashboard (Development)

For debugging and tuning, display real-time safety metrics:

```
┌─────────────────────────────────────────┐
│ SAFETY MONITOR                          │
├─────────────────────────────────────────┤
│ Active Warnings: 2                      │
│   • AC001/AC002: 2.8 NM (WARNING)      │
│   • AC003: Unstable approach            │
│                                         │
│ Violations This Session: 1              │
│   • 14:32:15 - AC004/AC005 (MODERATE)  │
│                                         │
│ Runway Status:                          │
│   • RWY 34R: OCCUPIED (JAL123 landing) │
│   • Est. vacate: 45 sec                 │
└─────────────────────────────────────────┘
```

This helps developers understand when safety systems trigger and why.

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement safety checker in Phase 4, validate through integration tests and playtesting