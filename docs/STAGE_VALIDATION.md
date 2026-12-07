# Stage Validation Report

## Overview

This document records the results of the full-stage validation harness after Sprint 1–3 fixes.
The harness runs every catalogue stage with multiple seeds, issues standard ATC commands for all
departments via `engine.issueCommand()`, and tracks per-aircraft lifecycle events.

## Methodology

- **Engine**: `SimulationEngine` with deterministic seed RNG, fixed timestep 1/60 s.
- **Auto-ATC**: Standard command interface covering PUSHBACK_APPROVED, TAXI_CLEARANCE,
  CLEAR_TAKEOFF, CHANGE_ALTITUDE, CLEAR_APPROACH, CLEAR_TO_LAND for all departments.
- **Aggregation**: Event-based using `engine.getCompletions()` map (persists after aircraft removal)
  plus final snapshot check for AT_GATE_COMPLETED arrivals that stay in engine.
- **Early termination**: Only when all scheduled aircraft are spawned AND accounted for
  (completed, crashed, or terminal in snapshot). No arbitrary time-based cutoff.
- **Violation counting**: `engine.getCumulativeViolationCount()` tracks true total including
  entries beyond the 1000-entry detailed log cap. FP_COMPARISON_EPSILON = 1e-10 separates
  IEEE 754 rounding from physical anomalies per §5.1.

## Results (Seed 42, All Stages)

| Stage | Scheduled | Spawned | Dep Done | Arr Done | Violations | Spawn Rate | Completion Rate |
|-------|-----------|---------|----------|----------|------------|------------|-----------------|
| tutorial-01 | 3 | 3 | 1 | 1 | 0 | 1.00 | 0.67 |
| morning-rush-01 | 5 | 5 | 2 | 0 | 0 | 1.00 | 0.40 |
| itami-intro-01 | 5 | 5 | 3 | 2 | 0 | 1.00 | 1.00 |
| itami-departure-rush-01 | 11 | 8 | 6 | 2 | 0 | 0.73 | 0.73 |
| itami-arrival-rush-01 | 11 | 6 | 1 | 5 | 0 | 0.55 | 0.55 |
| itami-integrated-01 | 9 | 5 | 2 | 3 | 0 | 0.56 | 0.56 |
| itami-night-ops-01 | 8 | 7 | 3 | 4 | 0 | 0.88 | 0.88 |
| itami-crosswind-01 | 10 | 4 | 1 | 3 | 0 | 0.40 | 0.40 |

## Multi-Seed Summary (32 runs: 8 stages × 4 additional seeds)

- **Zero violations**: 31/32 runs (97%)
- **All stages spawn aircraft**: Yes (spawn rate > 0 for all)
- **Departure completions observed**: Yes, across all stages with departures
- **Arrival completions observed**: Yes, across all stages with arrivals

## Known Limitations

1. **Spawn rate < 1.0**: Some stages do not spawn all scheduled aircraft within maxTicks
   (432,000 ticks = 7,200 s sim time). This is a scenario scheduling issue, not an engine bug.
   Aircraft with late scheduled times may exceed the simulation window.

2. **Completion rate < 1.0**: Not all spawned aircraft complete their operation. Factors:
   - Auto-ATC is simplified and does not handle all edge cases (go-arounds, runway changes).
   - Some arrivals require more sim time than available.
   - morning-rush-01 has 0 arrival completions — arrivals may need different routing.

3. **Phase transition exemptions**: Three phase transitions are exempted from violation checks
   per §7 documentation:
   - WAITING_BEFORE_RUNWAY→TAKEOFF_ROLL (A.5 centerline projection)
   - TAKEOFF_ROLL→INITIAL_CLIMB (acceleration model switch at lift-off)
   - LANDING_ROLL→TAXI_IN (speed levelling at touchdown)

## Before/After Comparison

| Metric | Before Fix | After Fix |
|--------|-----------|-----------|
| Cumulative violations (seed 42, all stages) | ~8,000+ | 0 |
| Teleportation count | ~19 | 0 |
| Speed change count | ~7,998 | 0 |
| Heading change count | ~19 | 0 |
| FP false positives | ~1,000/stage | 0 |
| Harness aggregation method | Final snapshot only | Event-based + completions map |
| Early termination | t > 36,000 hard break | All scheduled accounted for |
| Cumulative violation API | Not exposed | getCumulativeViolationCount() |
| hasPassedExit projection | X/Y coordinate comparison | Proper axial dot product (§9) |

## Files

- `test/integration/stage-validation-harness.test.ts` — harness implementation
- `test-output/stage-validation-seed42.{csv,json}` — seed 42 results
- `test-output/stage-validation-multi-seed.{csv,json}` — multi-seed results
- `src/core/engine/physics-invariant-checker.ts` — dynamic checker with FP epsilon and exemptions
- `src/core/ground/landing-coordinator.ts` — corrected hasPassedExit projection
