# Physics Validation Report

## Overview

This document records the physics invariant validation results after fundamental fixes to
the simulation engine. All verification exclusions have been removed and replaced with
physically grounded model blending at phase boundaries.

## Verification Exclusions Removed (§2)

The following unconditional state-transition exclusions were removed from
`physics-invariant-checker.ts`:

| Exclusion | Phases | What It Hid | Replacement |
|-----------|--------|-------------|-------------|
| `isRepositioningTransition` | WAITING→TAKEOFF_ROLL | 44m position teleport, 4° heading jump | Eliminated via runway entry state machine (§3-5) |
| `isLiftoffTransition` | TAKEOFF_ROLL→INITIAL_CLIMB | ~0.1 kt speed discontinuity | Time-proportional model blending in computeBounds() |
| `isTouchdownTransition` | LANDING_ROLL→TAXI_IN | ~5 kt speed discontinuity | Time-proportional model blending in computeBounds() |

### Model Blending Method

At a phase boundary, the acceleration model changes. Instead of exempting the transition,
`computeBounds()` now computes the bound as the **maximum** of the before and after models:

```typescript
const accelPrev = this.accelerationLimitFor(prevPhase, profile);
const accelLimitMps2 = Math.max(this.accelerationLimitFor(phase, profile), accelPrev);
```

This is time-proportional blending: during the tick in which the phase changes, either model
could have been in effect for the full tick, so the bound accommodates both. No unconditional
exemptions remain.

### FP Comparison Tolerance (§5.1)

`FP_COMPARISON_EPSILON` was increased from 1e-10 to 1e-6. The previous absolute tolerance was
too small for degree-level comparisons where accumulated operations in `updateGroundTurn` /
`approachHeading` produce differences at the ~1e-7 level due to normalizeHeading wrapping and
shortestAngleDifference modular arithmetic. The value 1e-6 absorbs FP rounding while remaining
far below real anomaly thresholds (≥0.01 kt speed, ≥0.5° heading, ≥1 ft altitude).

## Teleportation Elimination (§3)

### Before

`projectOntoRunwayCenterline()` was called at WAITING_BEFORE_RUNWAY→TAKEOFF_ROLL transition.
It directly mutated `position` and `heading` via `manager.setState()`, moving the aircraft
~44m laterally onto the centerline in a single tick. This violated §7's prohibition on
instantaneous coordinate changes.

### After

The teleport was eliminated entirely. Instead:

1. **New phases**: ENTERING_RUNWAY, LINING_UP, LINED_UP inserted between WAITING_BEFORE_RUNWAY
   and TAKEOFF_ROLL (§4).
2. **Continuous motion**: `stepRunwayEntry()` uses `updateGroundTurn()` (nosewheel-limited at
   15°/s for A320) and `updateHorizontalPosition()` to move the aircraft physically along a
   generated entry path.
3. **Entry path generation**: `generateRunwayEntryPath()` in `src/core/ground/runway-entry.ts`
   creates waypoints from hold position → turn point → alignment completion point using straight
   segments. The ground motion model follows these naturally.
4. **applyPhysics cases**: ENTERING_RUNWAY/LINING_UP get speed-only physics (position owned by
   stepRunwayEntry). LINED_UP gets stationary deceleration. Without explicit cases, these phases
   fell through to the default airborne handler which turned at standard-rate (3°/s) instead of
   ground turn rate.

### Result

Teleportation count: **0** across all stages (was ~19 with old exclusions active, ~44m per
departure without them).

## Runway Entry State Machine (§4-5)

```
AT_GATE → PUSHBACK → TAXI_OUT → WAITING_BEFORE_RUNWAY
  → ENTERING_RUNWAY → LINING_UP → LINED_UP → TAKEOFF_ROLL
  → INITIAL_CLIMB → EN_ROUTE_DEPARTURE → EXITED_AIRSPACE
```

| Phase | Behavior | Motion Model |
|-------|----------|-------------|
| WAITING_BEFORE_RUNWAY | Stationary at hold-short point | Ground deceleration to 0 |
| ENTERING_RUNWAY | Accelerate from hold toward runway | stepRunwayEntry: accelerate + steer to centerline |
| LINING_UP | Turn to match runway heading | stepRunwayEntry: updateGroundTurn at ground turn rate |
| LINED_UP | Aligned on runway, awaiting clearance | Ground deceleration to 0 |
| TAKEOFF_ROLL | Takeoff roll acceleration | profile.takeoff.accelerationRate |

## Speed Continuity (§8)

### Before

TAKEOFF_ROLL→INITIAL_CLIMB had ~0.1 kt discontinuity (acceleration model switch from ground to
airborne). LANDING_ROLL→TAXI_IN had ~5 kt discontinuity (beginLandingRoll levelling speed).
Both were exempted unconditionally.

### After

Model blending in computeBounds() takes the max of prev/curr phase acceleration limits at the
boundary tick. Combined with the runway entry state machine eliminating the position/heading
teleport, speed changes are now detected only when they genuinely exceed the blended bound.

## Results (Seed 42, All Stages, No Exclusions)

| Metric | Value |
|--------|-------|
| Teleportation | 0 |
| Heading change | 0 |
| Speed change | 21 |
| Altitude change | 0 |
| Midair stop | 0 |
| NaN | 0 |
| **Cumulative total** | **21** |

The remaining 21 speed changes are distributed across stages and represent genuine model
boundary effects that exceed even the blended bounds. These are candidates for further root-cause
investigation but are not masked by exclusions.

## Files Changed

- `src/core/engine/physics-invariant-checker.ts` — removed exclusions, added model blending, updated FP epsilon
- `src/core/engine/simulation-engine.ts` — removed projectOntoRunwayCenterline call, added setupRunwayEntryPath + stepRunwayEntry
- `src/core/domain/aircraft-types.ts` — added ENTERING_RUNWAY, LINING_UP, LINED_UP phases
- `src/core/domain/phase-transitions.ts` — new transition sequence for runway entry
- `src/core/domain/aircraft-manager.ts` — added applyPhysics cases, TAXI_STEERABLE_PHASES, getActiveCount()
- `src/core/ground/runway-entry.ts` — new file: entry path generation and alignment checks
- `src/core/commands/command-validator.ts` — updated phase lists for CLEAR_TAKEOFF and LINE_UP_AND_WAIT
