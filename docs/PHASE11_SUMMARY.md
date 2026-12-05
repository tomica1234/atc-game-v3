# Phase 11 — Departure Flow and Runway Occupancy Release

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **1020 tests across 36 files** all pass.
**Build:** `vite build` succeeds. Bundle 180.8 kB (gzip 52.6 kB). All nine smoke checks pass.

---

## 1. What was fixed

Phase 10 left two known defects. Both are now closed, and the tutorial scenario plays end to end:

```
JAL123 phase=INITIAL_CLIMB        // departure airborne
ANA456 phase=AT_GATE_COMPLETED    // arrival parked at GATE_2
JAL789 phase=INITIAL_CLIMB        // departure airborne
SKR001 phase=AT_GATE_COMPLETED    // arrival parked at GATE_3

status: {"complete":true,"kind":"TIME_EXPIRED","reason":"Scenario time expired; criteria satisfied"}
```

---

## 2. Departures stalled in `TAXI_OUT`

### 2.1 The cause was not the taxi graph

Phase 10's summary blamed the graph for being built against the old geometry. That was wrong — the
graph was intact, and a gate-to-holding-point path resolved fine:

```
GATE_1_EXIT -> TWY_A_START -> RWY27_EXIT_B -> RWY27_HOLDING_RIGHT
```

The real cause was one level up. The transition into `WAITING_BEFORE_RUNWAY` waits on
`taxiRouteExhausted`, and **nothing in the codebase ever set that flag**. It was declared as an
optional field on `AircraftLike` — the transition table's input type — but never existed on
`AircraftState`.

This is the same defect class as Phase 10's `approachCleared` and `stabilisedOnFinal`: a guard
written against a field that was never populated, so it could not fire. Three instances now, which
suggests the pattern is worth watching for.

### 2.2 The fix

Two changes:

| Change                                        | Where                               |
| --------------------------------------------- | ----------------------------------- |
| Added `taxiRouteExhausted` to `AircraftState` | `aircraft-types.ts`                 |
| Set it when the executor reports arrival      | `simulation-engine.ts` `onTaxiStep` |

The taxi executor signals arrival by clearing the route and returning `arrived: true`. The hook that
bridges executor to manager discarded that flag. It now carries it across:

```ts
onTaxiStep: (state, dt) => {
  const result = this.taxiExecutor.update(state, dt);
  return result.arrived ? { ...result.aircraft, taxiRouteExhausted: true } : result.aircraft;
},
```

The flag cannot simply be derived from `taxiRouteNodeIds === null`, because an aircraft parked at a
gate legitimately has no route. Arrival has to be stated, not inferred.

### 2.3 Verified behaviour

A departure now runs the full cycle:

```
t=345s taxi accepted=true
t=600s phase=WAITING_BEFORE_RUNWAY x=1378 exhausted=true   // at the holding point
t=592s TO OK phase=TAKEOFF_ROLL                            // after clearance and readback
```

---

## 3. Runway occupancy was never released

### 3.1 The bug

`findOccupant` decided occupancy from **phase alone**. An aircraft in `LANDING_ROLL` held the runway
whether or not it was still on the pavement, so one that had rolled out through an exit and was
taxiing clear kept every following movement blocked. A probe confirmed it: an aircraft 3 km past the
runway end still read as occupying.

### 3.2 The fix

Geometry is now the authority on whether pavement is taken:

```ts
if (ac.vacatedRunway) continue;
if (!isPositionOverRunway(ac.position, runway)) continue;
return ac.id;
```

An aircraft flagged as vacated is not an occupant even if a stale position still projects onto the
surface. `RUNWAY_VACATED` now fires at the moment the aircraft leaves the pavement rather than when
it reaches a gate.

### 3.3 Test fixtures had to move

Occupancy being geometry-driven exposed six tests whose fixtures sat off the centreline — most at
y=400, well outside the 45 m runway width. They were never really testing occupancy; they were
passing because phase alone was sufficient. Fixtures now sit on the surface at (0, 0).

---

## 4. Tests added

Four regression tests:

- `runway-controller.test.ts` — releases once clear of the pavement; honours the vacated flag; lets a
  follower through.
- `ground-movement.test.ts` — advances to `WAITING_BEFORE_RUNWAY`, not merely clearing the route.

Suite went from 1016 to **1020 tests**, all passing.

---

## 5. What still does not work

- **The tutorial ends in `TIME_EXPIRED`, not `SUCCESS`.** Criteria are satisfied but the completion
  tracker reports time expiry rather than success, so the player is graded on a technicality. The
  objective logic needs checking against what actually happened.
- **Departures stall at the holding point without a takeoff clearance**, which is correct behaviour —
  but there is no automated check that the scenario can be completed by playing it well rather than
  merely surviving it.

---

## 6. Next phase

**Phase 12 — Completion tracking and scoring correctness.** The scenario plays; the grading does not
yet reflect it.

Per the approval gate, I will check in before starting.
