# Phase 12 Summary — Completion Tracking and Scoring Correctness

## Objective

Make the tutorial scenario report `SUCCESS` rather than `TIME_EXPIRED` when its criteria are actually
satisfied, verify the completion tracker's objective logic against real play, and ensure scoring
reflects what happened in the shift.

## Outcome

The tutorial now reports:

```json
{"complete": true, "kind": "SUCCESS", "reason": "All objectives completed"}
```

with all three objectives derived from what actually happened:

```json
["OBJ_DEPART", "OBJ_ARRIVE", "OBJ_CLEAN"]
```

Full verification passes: **1028 tests / 36 files**, type-check, lint and format clean, build 182.76 kB
(53.03 kB gzipped).

## What Was Wrong

Five separate defects stood between a working simulation and an honest verdict. Each was found by
probing real play rather than by reading the tracker in isolation, which is the only way this class of
bug shows up: the tracker itself was largely correct, but everything feeding it was not.

### 1. Success was checked after time expiry

`checkCompletion` tested for a running-out clock *before* testing whether the scenario had been won. A
shift that met every criterion on the final tick was reported as `TIME_EXPIRED`, grading a good shift on
a technicality.

**Fix:** success is now step 1 of the evaluation, ahead of the time check.

### 2. Objectives were never evaluated in production

`ScenarioManager.markObjectiveComplete` existed but nothing in the engine ever called it — an objective
could only be completed by a test. `completedObjectiveIds` was therefore always empty.

**Fix:** added `evaluateObjectives(definition, inputs)`, which derives objectives from fleet state and
merges with anything marked by hand. One authority for "what counts as done", reproducible from a
snapshot.

### 3. The success gate required the whole schedule

The gate compared against `definition.aircraftSchedule.length` instead of
`successCriteria.minimumAircraftCompleted`. A tutorial asking for two of four aircraft was unwinnable
unless the player happened to fly all of them.

**Fix:** both success gates now use the scenario's own criterion.

### 4. Departures never left `INITIAL_CLIMB`

Three linked omissions kept departures on the ground forever:

- **No climb target.** A departure spawned with `targetAltitude: null` and nothing set one at rotation,
  so an aircraft that reached `INITIAL_CLIMB` had nowhere to climb to. It levelled off just above the
  runway. Now `TAKEOFF_ROLL` sets the climb target the instant Vr is reached.
- **`climbOutComplete` was never set.** The transition table waited on this flag; it was declared on
  `AircraftLike` and read by a guard, but no code assigned it. This is the same defect class that broke
  `approachCleared`, `stabilisedOnFinal` and `taxiRouteExhausted` in earlier phases — a guard written
  against an input type whose field never reaches `AircraftState`.
- **The boundary check did not exist.** `EN_ROUTE_DEPARTURE → EXITED_AIRSPACE` declared its guard as
  `() => false` with a comment saying the engine's boundary check drives it. No such check existed; the
  engine only removed aircraft already in that phase.

**Fix:** added `AircraftManager.advanceClimbOut`, which advances the climb at the transition altitude
and moves the aircraft out past the controlled airspace radius.

One subtlety worth recording: the altitude controller eases in inside its 100 ft capture band and
approaches its target asymptotically, so an aircraft can settle just short of 10,000 ft and never cross
it exactly. Requiring exact equality left departures stuck at 9,984 ft forever. The climb-out now fires
within the capture band.

### 5. Takeoff clearances were never confirmed

`transmitInstruction` looked the runway up on `aircraft.assignedRunway`, which is still null at the
moment the instruction goes out because the clearance has not been applied yet. With no runway,
`expectedReadbackFor` returned null, no readback was ever expected, and the clearance never released —
departures sat at the holding point for the rest of the shift.

**Fix:** the runway is read from the clearance itself for takeoff and landing clearances.

This bug was invisible in unit tests because they called `radio.expectReadback` directly with an
explicit runway, bypassing the engine's lookup. It only appeared when a full scenario was played.

### 6. The completion tally collapsed identical departures

Departed aircraft are removed from the fleet once they leave controlled airspace, so anything derived
from the live list forgets them. A tally was added to outlive removal — but keyed on
`` `${operation}:${phase}` ``, which collapsed both tutorial departures into a single entry. A scenario
asking for two departures could never satisfy it.

**Fix:** keyed by aircraft id, which is unique per flight, and the operation is recovered from the
schedule when counting. The tally also had to be placed on `CompletionInputs` itself, not only inside
the objective derivation — the required-completed count reads it separately.

### 7. Schedules were never registered with the score tracker

`ScoreTracker.registerSchedule` existed and `ingest` handled departure and arrival events, but nothing
registered the *scheduled* times. The tracker had no baseline to compare against and reported zero delay
for every aircraft, making on-time performance a free score.

**Fix:** `SimulationEngine.spawn` registers the schedule alongside adding the aircraft.

## Scoring Observation

A successful tutorial run scores **grade F, overall 46.0**, with an average delay of 0.32 minutes and
zero separation violations. The grade is low despite a clean shift because punctuality dominates the
score and the probe flies each aircraft as soon as it appears rather than on its scheduled time. This is
the scoring working as designed — completing a scenario is not the same as doing it well — but it does
mean the grade curve deserves tuning before real scenarios ship.

## Tests Added

- `test/unit/scenario-manager.test.ts` — departed aircraft count toward the required total; departure
  objectives derive from the tally; success is reported rather than time expiry when criteria are met at
  the end of the shift.
- `test/integration/scenario-integration.test.ts` — a departure flies the whole chain to controlled
  airspace exit and is removed; every departure counts separately rather than collapsing; schedules are
  registered so punctuality is measurable.
- `test/integration/radio-integration.test.ts` — a takeoff clearance issued to an aircraft with no
  assigned runway still registers its readback, gets confirmed, applies, and clears the queue.

## Probe Discipline Notes

Several apparent bugs during this phase were probe artifacts rather than product defects, and are worth
recording so they are not re-investigated:

- **Horizon too short.** A probe looping `60 * 30` ticks covers 30 seconds of scenario time, but the
  first aircraft spawns at t=300 s. The loop never ran. Epoch labels must come from the tick counter.
- **Re-issuing every tick.** A clearance issued on every tick replaces its own readback expectation and
  is never confirmed. Commands must be issued once and remembered.
- **`get()` returning undefined at t=0.** The aircraft has not spawned yet; that is not a removal.
- **Vitest's default timeout.** A departure needs roughly 23 minutes of scenario time to cross the
  boundary, which exceeds the default per-test budget. Long probes need an explicit `timeout`.

## Verification

```
pnpm run verify   # type-check, lint, format:check, test — all clean
                 # 1028 tests / 36 files
vite build        # 182.76 kB (53.03 kB gzipped)
```

## Inherited Open Items

Unchanged from Phase 11 and still outstanding:

- Browser-only code in `src/main.ts` is untested.
- The `LOW`/`EMERGENCY` fuel branch in `spawn-factory.ts` has no test coverage.
- Two blocks in `simulation-engine.ts` (around lines 603–604 and 713–714) remain unread.
- Audio injection lines in `radio-system.ts` are unexercised.
- Coverage: branch 84% / 87% overall; `runway-controller.ts` at 78%.