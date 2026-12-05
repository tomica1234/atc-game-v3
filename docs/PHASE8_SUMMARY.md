# Phase 8 — Ground Movement Execution: Implementation Record

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **989 tests across 35 files** all pass.
**Build:** `vite build` succeeds. Bundle 173.9 kB (gzip 50.8 kB).
**Coverage:** 91.72% statements / 92.24% branches / 97.29% functions. Ground layer: 91.54%.

---

## 1. What was built

`src/core/ground/taxi-executor.ts` — a waypoint follower that moves aircraft along their assigned
taxi route, plus engine wiring so a taxi clearance produces actual motion.

| Change                            | Effect                                                               |
| --------------------------------- | -------------------------------------------------------------------- |
| `TaxiExecutor` class              | Steers an aircraft toward its next node, respecting ground turn rate |
| `AircraftManager.onTaxiStep` hook | Injected so the domain layer never imports the ground layer          |
| `TAXI_OUT` / `TAXI_IN` physics    | Speed only; position is now owned by the executor                    |
| `PUSHBACK` physics                | Actually moves the aircraft backwards along its heading              |
| `translateTaxi`                   | Sets phase to `TAXI_OUT`, which is what releases the aircraft        |

### Two departures from docs/GROUND_MOVEMENT_SPEC.md §4.1

**1. Waypoint arrival tests against the node being flown toward, not the one just passed.** The
spec measures distance to `nodeIds[0]` — the node already behind the aircraft. An aircraft that
overshoots therefore never registers arrival and circles the waypoint indefinitely. Here the route
is trimmed of reached leading nodes before steering, so "start on the route" behaves identically to
"arrive at the first node".

**2. The capture radius is sized to the turn radius, not fixed.** This was the bug that mattered
most; see §3.1.

---

## 2. Design decisions

### 2.1 The executor is injected, not imported

`AircraftManager` takes an `onTaxiStep` callback rather than importing `TaxiExecutor`. The domain
layer stays independent of the ground layer, and without the hook taxiing aircraft simply hold
still — a safer failure than sliding down an uncommanded heading.

### 2.2 Physics sets speed; the executor owns position

The original `TAXI_OUT` branch integrated position along the current heading. Once the executor
existed, that meant **two position integrations per tick**, which sent aircraft drifting off the
centerline. Both ground branches now return speed only.

### 2.3 Pushback moves the aircraft

Pushback previously set `position: state.position` — a no-op. That left every taxi route starting
from the gate even though the tug had pushed the aircraft clear of the stand, so the first leg was
flown from the wrong place. It now integrates backwards along the heading at crawl speed.

---

## 3. Bugs found and fixed

### 3.1 The orbiting bug: capture radius smaller than turn radius

The most instructive failure of the phase. My first capture radius was a flat `15 m + 0.25 m/kt`,
about 21 m at taxi speed. But an A320 at 25 kt with a 15°/s nosewheel limit has a **turn radius of
49 m** — so the target was geometrically unreachable and the aircraft orbited forever.

The fix sizes the capture radius to `groundTurnRadius × 1.1`. The invariant is now asserted in
tests: the capture radius must exceed the turn radius, or arrival is impossible.

Finding this took several wrong turns. I first suspected the graph, then A\*, then the steering
order — each time convinced by a probe that was itself too short to reveal the orbit. The lesson
is that a waypoint follower needs a **long-horizon** test; thirty seconds looks correct right up
until it doesn't terminate.

### 3.2 Double position integration per tick

See §2.2. Symptom was an aircraft drifting off the centerline while its heading looked stable,
which is why the isolated executor tests passed while engine integration failed.

### 3.3 Empty route left as `[]` instead of `null`

When the skip loop consumed every node, the executor returned `arrived: true` but left an empty
array. Callers testing `=== null` for "no route" would miss it. Now consistent with the other
arrival path.

### 3.4 Capture multiplier was too generous at first

My initial 1.5× multiplier made the radius ~74 m, which swallowed the approach to close-in
waypoints: an aircraft 60 m from a holding point registered as already arrived and never applied
the reduced approach speed — exactly when that limit matters most. Reduced to 1.1× (~54 m), which
still guarantees reachability.

### 3.5 Test-side: passing a node where a position was expected

`distance(aircraft.position, graph.getNode(id)!)` passes the whole `TaxiwayNode`, so `.x`/`.y` read
as `undefined` and the result is `NaN`. Three tests failed with "expected NaN to be less than NaN"
before I traced it. Worth noting because the brand type made the NaN look like a conversion problem.

---

## 4. What the smoke check proves

`runGroundMovementSmokeCheck()` taxis an aircraft from gate 1 to the runway holding point:

```
[ground-movement] smoke check passed {
  routeNodes: 4,
  finalPosition: { x: -1371, y: 24 },
  speedKnots: 25,
  phase: 'TAXI_OUT'
}
```

It also asserts the reached leading node is dropped on the first tick — the specific behaviour that
prevents the orbiting bug. Eight smoke checks now run on module import.

---

## 5. Current state

Aircraft now **move**. The full departure sequence works end to end: pushback moves the aircraft,
a taxi clearance releases it and it follows taxiway centerlines node by node, slowing near the
holding point, and a takeoff clearance produces `TAKEOFF_ROLL` → `INITIAL_CLIMB` at 140 kt.

Verified behaviours:

- Taxi speed respects each type's limit (A320 25 kt, B777 20 kt, E190 25 kt)
- Approach speed drops to 10 kt within 100 m of a holding point, 8 kt near a gate
- Airborne aircraft with a stale route are not dragged back to the surface
- Ground movement is deterministic and independent of both seed and tick batching

---

## 6. Remaining gaps

Three things stand between here and a `SUCCESS` verdict on the tutorial:

- **Landing sequence.** Arrival still needs an aircraft to taxi from the runway to a gate after
  vacating; the reverse route exists in the graph but nothing drives it yet.
- **Readback gating.** Phase 5 simulates pilot readbacks; nothing holds execution until the pilot
  reads back correctly. `requiresReadback()` already identifies which instructions need one.
- **Automatic phase transition at the holding point.** The aircraft arrives, but reaching
  `WAITING_BEFORE_RUNWAY` relies on the transition table's geometry guard rather than the taxi
  route completing. Tests currently set the phase explicitly in one case.

---

## 7. Next phase

**Phase 9 — Landing sequence and readback gating.** Completing the arrival cycle is the smaller,
higher-value step: it closes the loop so a scenario can both depart and arrive aircraft, which is
what the tutorial's success criteria actually require. Readback gating then adds the pilot-response
layer on top.

Per the approval gate, I will check in before starting it.
