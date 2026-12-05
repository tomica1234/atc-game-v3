# Scoring System Specification

**Project:** Air Traffic Control Simulation Game  
**Date:** 2026-12-05  
**Status:** Phase 0 - Draft for Review  
**Version:** 0.1.0

---

## Table of Contents

1. [Scoring Philosophy](#1-scoring-philosophy)
2. [Score Components](#2-score-components)
3. [Safety Scoring](#3-safety-scoring)
4. [Efficiency Scoring](#4-efficiency-scoring)
5. [Punctuality Scoring](#5-punctuality-scoring)
6. [End-of-Scenario Summary](#6-end-of-scenario-summary)
7. [Grade Calculation](#7-grade-calculation)

---

## 1. Scoring Philosophy

### 1.1 Core Principles

| Principle | Description | Rationale |
|-----------|-------------|-----------|
| **Safety First** | Safety violations dominate score | Real ATC prioritizes safety above all |
| **Learning Over Perfection** | Partial credit for correct intent | Encourage experimentation, not fear of failure |
| **Appropriate Caution Rewarded** | Safe go-arounds don't tank score | Don't punish good judgment |
| **Unnecessary Caution Penalized** | Excessive holds reduce efficiency | Reward optimal decision-making |
| **Transparent Feedback** | Clear breakdown of what affected score | Players learn from mistakes |

### 1.2 What We're Measuring

The scoring system evaluates three dimensions:

```
Overall Score = (Safety × 0.50) + (Punctuality × 0.25) + (Efficiency × 0.15) + (Procedure × 0.10)
```

**Weight rationale:**
- **Safety (50%)**: Collisions and separation violations are catastrophic in real ATC
- **Punctuality (25%)**: Schedule adherence matters but secondary to safety
- **Efficiency (15%)**: Route optimization, fuel burn, taxi time matter for realism
- **Procedure Compliance (10%)**: Correct phraseology, proper sequencing shows learning

---

## 2. Score Components

### 2.1 Component Breakdown

```typescript
interface ScenarioScore {
  overall: number;              // 0-100 scale
  grade: 'S' | 'A' | 'B' | 'C' | 'D' | 'F';
  
  components: {
    safety: ScoreComponent;
    punctuality: ScoreComponent;
    efficiency: ScoreComponent;
    procedure: ScoreComponent;
  };
  
  statistics: {
    aircraftHandled: number;
    departuresCompleted: number;
    arrivalsCompleted: number;
    goAroundsIssued: number;
    separationViolations: number;
    runwayIncursions: number;
    averageDelayMinutes: number;
    maxDelayMinutes: number;
    totalHoldingTimeMinutes: number;
  };
  
  events: ScoredEvent[];        // Chronological list of scored incidents
}

interface ScoreComponent {
  rawScore: number;             // Calculated score before weighting
  weightedScore: number;        // After applying weight (0-100)
  maxPossible: number;          // Theoretical maximum
  details: string[];            // Human-readable explanation
}

interface ScoredEvent {
  timestamp: number;
  type: 'SEPARATION_VIOLATION' | 'RUNWAY_INCURSION' | 'GO_AROUND' | 'DELAY' | 'EFFICIENCY_BONUS';
  aircraftId?: AircraftId;
  points: number;               // Positive or negative impact
  description: string;
}
```

---

## 3. Safety Scoring

### 3.1 Safety Events and Penalties

| Event | Penalty | Rationale | Frequency Expected |
|-------|---------|-----------|-------------------|
| **Collision** | -500 (game over) | Catastrophic failure | Never (shouldn't happen) |
| **Runway Incursion** | -200 | Serious safety breach | Rare for competent players |
| **Separation Violation (< 3 NM)** | -100 per incident | Loss of controlled separation | Occasional during learning |
| **Near-Miss Warning Ignored** | -50 | Poor situational awareness | Uncommon |
| **Unsafe Go-Around Decision** | -30 | Continued unstable approach | Rare |

### 3.2 Separation Violation Details

```typescript
interface SeparationViolation {
  aircraft1: AircraftId;
  aircraft2: AircraftId;
  lateralDistanceNM: number;
  verticalDistanceFT: number;
  severity: 'MINOR' | 'MODERATE' | 'SEVERE';
}

function calculateSeparationPenalty(violation: SeparationViolation): number {
  let penalty = -100; // Base penalty
  
  // Adjust based on severity
  if (violation.lateralDistanceNM < 1.5) {
    penalty -= 50; // Very close call
  }
  
  if (violation.verticalDistanceFT < 500) {
    penalty -= 30; // Minimal vertical buffer
  }
  
  // Reduce penalty if player corrected quickly
  const correctionTime = getCorrectionTime(violation);
  if (correctionTime < 30) { // Corrected within 30 seconds
    penalty += 30; // Partial credit for quick response
  }
  
  return penalty;
}
```

### 3.3 Runway Incursion Detection

```typescript
function detectRunwayIncursion(
  aircraft: AircraftState,
  runway: RunwayData,
  occupiedBy: AircraftId | null
): boolean {
  // Aircraft taxiing onto active runway without clearance?
  const isOnRunway = isOverRunway(aircraft.position, runway);
  const hasLandingOrTakeoffClearance = 
    aircraft.clearance?.type === 'LANDING' || 
    aircraft.clearance?.type === 'TAKEOFF';
  
  if (isOnRunway && !hasLandingOrTakeoffClearance) {
    return true; // Incursion!
  }
  
  // Two aircraft on same runway simultaneously?
  if (occupiedBy && occupiedBy !== aircraft.id) {
    const otherAircraft = getAircraft(occupiedBy);
    if (otherAircraft.phase === 'TAKEOFF_ROLL' || otherAircraft.phase === 'LANDING_ROLL') {
      return true; // Conflict!
    }
  }
  
  return false;
}
```

---

## 4. Efficiency Scoring

### 4.1 Efficiency Metrics

| Metric | Ideal Value | Penalty Formula | Max Penalty |
|--------|-------------|-----------------|-------------|
| **Total Holding Time** | < 5 min | -1 per minute over | -50 |
| **Route Deviations** | 0 NM excess | -10 per aircraft with > 5 NM deviation | -50 |
| **Taxi Time** | Within 120% of optimal | -5 per aircraft exceeding | -30 |
| **Unnecessary Go-Arounds** | 0 | -30 per avoidable go-around | -60 |

### 4.2 Holding Time Calculation

```typescript
function calculateHoldingPenalty(totalHoldingMinutes: number): number {
  const IDEAL_HOLDING_MINUTES = 5;
  
  if (totalHoldingMinutes <= IDEAL_HOLDING_MINUTES) {
    return 0; // No penalty within ideal range
  }
  
  const excessMinutes = totalHoldingMinutes - IDEAL_HOLDING_MINUTES;
  return Math.max(-50, -excessMinutes); // Cap at -50
}
```

### 4.3 Route Efficiency Tracking

```typescript
interface RouteEfficiencyRecord {
  aircraftId: AircraftId;
  plannedRouteDistanceMeters: number;
  actualRouteDistanceMeters: number;
  deviationNM: number;
}

function calculateRouteEfficiency(records: RouteEfficiencyRecord[]): number {
  let totalPenalty = 0;
  
  for (const record of records) {
    const excessDistance = record.actualRouteDistanceMeters - record.plannedRouteDistanceMeters;
    const excessNM = metersToNauticalMiles(meters(excessDistance));
    
    if (excessNM > 5) {
      totalPenalty -= 10; // Penalty for significant deviation
    }
  }
  
  return Math.max(-50, totalPenalty);
}
```

### 4.4 Go-Around Classification

Not all go-arounds are penalized equally:

| Go-Around Type | Penalty | Rationale |
|----------------|---------|-----------|
| **Safety-Motivated** (unstable approach) | 0 | Good judgment rewarded |
| **Traffic-Motivated** (runway occupied) | 0 | Necessary for separation |
| **Weather-Motivated** (below minimums) | 0 | Appropriate response |
| **Unnecessary** (could have landed safely) | -30 | Poor decision-making |

```typescript
function classifyGoAround(aircraft: AircraftState, context: SimulationContext): 'SAFETY' | 'TRAFFIC' | 'WEATHER' | 'UNNECESSARY' {
  // Check approach stability at time of go-around
  const wasStable = checkApproachStability(aircraft);
  
  if (!wasStable) return 'SAFETY';
  
  // Check if runway was occupied
  const runwayOccupied = context.runwayController.isOccupied(aircraft.assignedRunway);
  if (runwayOccupied) return 'TRAFFIC';
  
  // Check weather conditions (future feature)
  // if (weather.belowMinimums) return 'WEATHER';
  
  // If none of above, classify as unnecessary
  return 'UNNECESSARY';
}
```

---

## 5. Punctuality Scoring

### 5.1 Delay Measurement

Delays measured against scheduled times defined in scenario:

```typescript
interface AircraftSchedule {
  aircraftId: AircraftId;
  scheduledDeparture: number;   // Simulation time
  scheduledArrival: number;     // Simulation time
  actualDeparture?: number;     // Filled when departure occurs
  actualArrival?: number;       // Filled when arrival completes
}

function calculateDelay(schedule: AircraftSchedule): number {
  if (schedule.actualDeparture && schedule.actualArrival) {
    const departureDelay = schedule.actualDeparture - schedule.scheduledDeparture;
    const arrivalDelay = schedule.actualArrival - schedule.scheduledArrival;
    
    // Return maximum of departure/arrival delay (worst case)
    return Math.max(departureDelay, arrivalDelay);
  }
  
  return 0; // Not yet completed
}
```

### 5.2 Delay Penalties

| Delay Range | Penalty Per Aircraft | Rationale |
|-------------|---------------------|-----------|
| **On-time (±2 min)** | +10 bonus | Reward good planning |
| **Slight delay (2-5 min)** | 0 | Acceptable variance |
| **Moderate delay (5-10 min)** | -20 | Noticeable impact |
| **Severe delay (> 10 min)** | -40 | Significant problem |

```typescript
function calculateDelayPenalty(delaySeconds: number): number {
  const delayMinutes = delaySeconds / 60;
  
  if (Math.abs(delayMinutes) <= 2) {
    return +10; // On-time bonus
  } else if (delayMinutes <= 5) {
    return 0; // Acceptable range
  } else if (delayMinutes <= 10) {
    return -20; // Moderate penalty
  } else {
    return -40; // Severe penalty
  }
}
```

### 5.3 On-Time Performance Rate

Track percentage of aircraft within ±2 minutes:

```typescript
function calculateOnTimeRate(schedules: AircraftSchedule[]): number {
  const completed = schedules.filter(s => s.actualDeparture && s.actualArrival);
  
  if (completed.length === 0) return 0;
  
  const onTime = completed.filter(s => Math.abs(calculateDelay(s)) <= 120).length; // 120 sec = 2 min
  
  return (onTime / completed.length) * 100;
}
```

---

## 6. End-of-Scenario Summary

### 6.1 Summary Display Format

```
╔══════════════════════════════════════════════════════════╗
║           SCENARIO COMPLETE: Rush Hour Operations         ║
╠══════════════════════════════════════════════════════════╣
║ Overall Grade: A (92/100)                                ║
║                                                          ║
║ SAFETY                                    ★★★★★ 95/100  ║
║   • Zero separation violations                          ║
║   • Zero runway incursions                             ║
║   • Excellent situational awareness                     ║
║                                                          ║
║ PUNCTUALITY                              ★★★★☆ 85/100   ║
║   • Average delay: 3.2 minutes                         ║
║   • On-time rate: 67% (8 of 12 aircraft)               ║
║   • Max delay observed: 8 minutes (JAL456)             ║
║                                                          ║
║ EFFICIENCY                                ★★★☆☆ 75/100  ║
║   • Total holding time: 8 minutes                      ║
║   • Route deviations: 2 aircraft                       ║
║   • Taxi time efficiency: 92%                          ║
║                                                          ║
║ PROCEDURE COMPLIANCE                    ★★★★☆ 88/100    ║
║   • Correct phraseology usage: 95%                     ║
║   • Proper sequencing: 90%                             ║
║                                                          ║
╠══════════════════════════════════════════════════════════╣
║ STATISTICS                                               ║
║   • Aircraft handled: 12                               ║
║   • Departures: 6 / Arrivals: 6                        ║
║   • Go-arounds: 1 (safety-motivated, no penalty)       ║
║   • Total scenario time: 22:34                         ║
╠══════════════════════════════════════════════════════════╣
║ IMPROVEMENT SUGGESTIONS                                 ║
║   • Reduce departure delays by clearing aircraft sooner ║
║     after preceding aircraft lands                      ║
║   • Consider alternative taxiways to avoid congestion   ║
║     on Bravo taxiway during peak periods                ║
╚══════════════════════════════════════════════════════════╝
```

### 6.2 Event Timeline Visualization

Show chronological list of scored events:

```typescript
interface EventTimelineEntry {
  timestamp: number;           // Simulation time (MM:SS format)
  icon: string;                // Visual indicator (⚠️, ✅, ❌)
  description: string;         // What happened
  pointsImpact: number;        // How it affected score
}

const timeline: EventTimelineEntry[] = [
  { timestamp: '02:15', icon: '✅', description: 'JAL123 departed on time', pointsImpact: +10 },
  { timestamp: '05:30', icon: '⚠️', description: 'Separation warning: ANA789 / JAL123 (3.2 NM)', pointsImpact: 0 },
  { timestamp: '08:45', icon: '❌', description: 'Runway incursion: NH321 taxied onto active runway', pointsImpact: -200 },
  { timestamp: '12:20', icon: '✅', description: 'Go-around executed safely (unstable approach)', pointsImpact: 0 },
  // ... more entries
];
```

---

## 7. Grade Calculation

### 7.1 Grade Thresholds

| Grade | Score Range | Description |
|-------|-------------|-------------|
| **S** | 95-100 | Outstanding - Near-perfect execution |
| **A** | 85-94 | Excellent - Minor improvements needed |
| **B** | 75-84 | Good - Solid performance with some issues |
| **C** | 65-74 | Adequate - Passed but room for improvement |
| **D** | 50-64 | Marginal - Significant problems detected |
| **F** | Below 50 | Failed - Critical errors or incomplete scenario |

### 7.2 Grade Calculation Algorithm

```typescript
function calculateGrade(overallScore: number): 'S' | 'A' | 'B' | 'C' | 'D' | 'F' {
  if (overallScore >= 95) return 'S';
  if (overallScore >= 85) return 'A';
  if (overallScore >= 75) return 'B';
  if (overallScore >= 65) return 'C';
  if (overallScore >= 50) return 'D';
  return 'F';
}
```

### 7.3 Overall Score Formula

```typescript
function calculateOverallScore(components: {
  safety: number;      // 0-100
  punctuality: number; // 0-100
  efficiency: number;  // 0-100
  procedure: number;   // 0-100
}): number {
  const weighted = 
    components.safety * 0.50 +
    components.punctuality * 0.25 +
    components.efficiency * 0.15 +
    components.procedure * 0.10;
  
  return Math.round(Math.max(0, Math.min(100, weighted)));
}
```

### 7.4 Component Score Normalization

Each component normalized to 0-100 scale:

```typescript
function normalizeSafetyScore(events: ScoredEvent[]): number {
  // Start at 100, subtract penalties
  let score = 100;
  
  for (const event of events) {
    if (event.type === 'SEPARATION_VIOLATION' || event.type === 'RUNWAY_INCURSION') {
      score += event.points; // Points are negative for violations
    }
  }
  
  return Math.max(0, score);
}

function normalizePunctualityScore(schedules: AircraftSchedule[]): number {
  const onTimeRate = calculateOnTimeRate(schedules);
  const avgDelay = calculateAverageDelay(schedules);
  
  // Combine on-time rate and average delay into single score
  const rateComponent = onTimeRate; // 0-100
  const delayComponent = Math.max(0, 100 - avgDelay * 2); // Penalty for each minute of average delay
  
  return (rateComponent + delayComponent) / 2;
}

function normalizeEfficiencyScore(metrics: EfficiencyMetrics): number {
  let score = 100;
  
  score += calculateHoldingPenalty(metrics.totalHoldingMinutes);
  score += calculateRouteEfficiency(metrics.routeRecords);
  score += calculateTaxiEfficiency(metrics.taxiTimes);
  score += calculateGoAroundPenalty(metrics.goArounds);
  
  return Math.max(0, score);
}
```

---

## Appendix A: Scoring Testing Strategy

### Unit Tests for Score Calculations

```typescript
describe('Safety scoring', () => {
  it('applies correct penalty for separation violation', () => {
    const violation: SeparationViolation = {
      aircraft1: 'AC001',
      aircraft2: 'AC002',
      lateralDistanceNM: 2.5,
      verticalDistanceFT: 800,
      severity: 'MODERATE',
    };
    
    const penalty = calculateSeparationPenalty(violation);
    expect(penalty).toBe(-100); // Base penalty
  });
  
  it('reduces penalty for quick correction', () => {
    // Simulate violation corrected within 30 seconds
    const penalty = calculateSeparationPenaltyWithCorrectionTime(violation, 20);
    expect(penalty).toBe(-70); // -100 + 30 bonus
  });
});

describe('Grade calculation', () => {
  it('assigns correct grade for score ranges', () => {
    expect(calculateGrade(98)).toBe('S');
    expect(calculateGrade(88)).toBe('A');
    expect(calculateGrade(78)).toBe('B');
    expect(calculateGrade(68)).toBe('C');
    expect(calculateGrade(55)).toBe('D');
    expect(calculateGrade(40)).toBe('F');
  });
});
```

### Integration Tests for Full Scenario Scoring

```typescript
describe('Complete scenario scoring', () => {
  it('produces expected score for tutorial scenario', () => {
    const engine = createSimulationEngine({ seed: 42, scenario: 'tutorial' });
    
    // Execute perfect gameplay sequence
    executePerfectTutorialSequence(engine);
    
    const score = engine.getScenarioScore();
    
    expect(score.overall).toBeGreaterThanOrEqual(90);
    expect(score.grade).toMatch(/[SA]/);
    expect(score.components.safety.rawScore).toBe(100); // No violations
  });
});
```

---

## Appendix B: Future Scoring Enhancements

Planned additions for later phases:

| Feature | Description | Phase |
|---------|-------------|-------|
| **Fuel Efficiency** | Track actual vs planned fuel burn | Phase 7+ |
| **Passenger Satisfaction** | Simulated passenger impact of delays | Phase 8+ |
| **Environmental Impact** | Carbon emissions based on routing/climb profiles | Phase 8+ |
| **Multi-Session Ranking** | Leaderboards comparing players globally | Phase 9+ |
| **Adaptive Difficulty Adjustment** | Suggest easier/harder scenarios based on performance | Phase 7+ |

---

**Document Status:** ✅ Draft Complete - Ready for Implementation  
**Next Action:** Implement scoring logic in Phase 5, validate through playtesting and automated tests