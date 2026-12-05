# Phase 9 — Landing Sequence: Implementation Record

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **1016 tests across 36 files** all pass.
**Build:** `vite build` succeeds. Bundle 177.2 kB (gzip 51.7 kB).
**Coverage:** 91.67% statements / 91.37% branches / 96.67% functions.

---

## 1. What was built

Aircraft now complete a full arrival cycle: approach → touchdown → rollout → gate assignment →
taxi-in → parked at the stand. The smoke check confirms it end to end:

```
[landing] smoke check passed {
  ticks: 13380,
  finalPosition: { x: -800, y: 400 },   // exactly GATE_2_EXIT
  gateArrived: true,
  vacatedRunway: true
}
```

| Change                               | Effect                                                  |
| ------------------------------------ | ------------------------------------------------------- |
| `landing-coordinator.ts` (new)       | Assigns a gate route once an aircraft leaves the runway |
| `AircraftState.touchdownDetected`    | New field; the transition table already waited on it    |
| `AircraftState.assignedGate`         | New field; arrivals now carry their stand               |
| `detectTouchdown()` in the manager   | Sets the flag from altitude and runway geometry         |
| `beginLandingRoll()`                 | Advances the instantaneous TOUCHDOWN phase              |
| `arrivalGate` in the scenario schema | Arrivals can name a stand                               |

---

## 2. Bugs found — all four were pre-existing, not introduced here

This phase was mostly archaeology. Each of these meant a feature that _looked_ implemented could
never actually run:

### 2.1 Touchdown was never detected

`checkTouchdown()` existed in the physics layer with **zero callers**, and `touchdownDetected` was
declared on `AircraftLike` but assigned nowhere. The transition table waited for a flag that no
code ever set, so landings could not complete under any circumstances. Detection now runs between
physics and transitions, using height above field elevation rather than MSL so an airport at
elevation does not require negative altitude.

### 2.2 TOUCHDOWN was a dead end

The transition from `TOUCHDOWN` to `LANDING_ROLL` declares `condition: () => false` with the comment
"handled by the engine on entry" — but no such code existed. The aircraft would have parked at
130 kt on the centreline. It now advances immediately, since contact is an instant rather than a
condition that becomes true over time.

### 2.3 Every gate was an isolated island

`TaxiwayGraph.adjacency` was keyed by `fromNode` only. The gate edges are declared
`gate → taxiway`, so a bidirectional edge was traversable in **one direction**: an aircraft on the
parallel taxiway could never be routed _to_ a stand. Every arrival would have stopped on the runway.

The fix indexes bidirectional edges at both endpoints. `canTraverseEdge` already enforces direction
at search time, so this does not make one-way edges two-way. A test now asserts every exit can
reach every gate.

### 2.4 Every runway exit connected to the same taxiway end

`parallelNode` was computed as `TWY_A_${exit.name === 'C' ? 'END' : 'START'}` — a fixed mapping that
sent exits A and B both to `TWY_A_START`. An aircraft leaving exit C at x=+800 had to taxi two
kilometres west and then back east to reach an eastern stand. It now picks the nearer end by
position.

---

## 3. A bug I introduced and fixed

`stoppedOnRunway` recorded that the rollout had finished, which is true on the runway but misleading
once the aircraft moves again: it left the flag set while taxiing at 25 kt, so the aircraft reported
itself stopped at taxi speed. The gate assignment now clears it.

Worth noting because it cost real time to diagnose — the symptom looked like a frozen aircraft, and
the actual cause was a stale status flag.

---

## 4. A physics bug found along the way

`updateVerticalSpeed()` applied the descent rate for `DESCENT`, `APPROACH` and `FINAL_APPROACH`
**unconditionally**, ignoring whether the assigned altitude was above or below the aircraft. An
approach cleared to climb would keep descending and drive into the runway — the opposite of what a
go-around clearance means. The branch now checks the sign of the difference.

This is exactly the class of bug the spec's anti-pattern list warns about: physics driven by phase
name rather than by the actual commanded state.

---

## 5. Design decisions

### 5.1 Gate assignment lives in the engine, not physics

Which exit an aircraft came off at and which stand it is bound for are airport facts, not
kinematics. The coordinator takes the graph and airport as injected dependencies and stays stateless,
so results depend only on inputs.

### 5.2 Failures are silent

An aircraft with no assigned gate simply stays put rather than the engine throwing mid-tick. The
player can still issue a taxi clearance manually. Crashing the simulation over missing scenario data
is worse than degrading gracefully.

### 5.3 Exit selection by proximity, not instruction

Real controllers assign an exit taxiway explicitly. For a single-runway airport the nearest exit
after rollout is both realistic and what a player would expect, so the coordinator picks it rather
than requiring a command that does not exist yet.

---

## 6. What still does not work

- **Readback gating.** Phase 5 simulates pilot readbacks; nothing holds execution until one arrives.
  `requiresReadback()` already identifies which instructions need one, so this is wiring rather than
  new machinery.
- **Holding-point transition.** An aircraft that completes its taxi route relies on the geometry
  guard to reach `WAITING_BEFORE_RUNWAY` rather than the route completing cleanly.
- **Runway occupancy release.** Nothing tells the runway controller an aircraft has vacated, so a
  following aircraft could be cleared to land onto an occupied surface.

---

## 7. Next phase

**Phase 10 — Readback gating and runway coordination.** Readback gating is the smaller piece and
completes the command layer; occupancy release is the safety-critical one and should follow it.

Per the approval gate, I will check in before starting.
