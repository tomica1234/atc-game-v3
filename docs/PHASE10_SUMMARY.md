# Phase 10 — Readback Gating and Runway Coordination

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **1016 tests across 36 files** all pass.
**Build:** `vite build` succeeds. Bundle 180.7 kB (gzip 52.5 kB).

---

## 1. What was built

### 1.1 Readback gating

A takeoff or landing clearance is now transmitted over the radio when issued, then **held** until
the pilot reads it back. Only once confirmed does it take effect:

```
t=1s phase=WAITING_BEFORE_RUNWAY clearance=TAXI    awaiting=1
t=2s phase=WAITING_BEFORE_RUNWAY clearance=TAXI    awaiting=1
t=3s phase=TAKEOFF_ROLL        clearance=TAKEOFF  awaiting=0
```

The Phase 5 `ReadbackSimulator` already had every piece — expectations, fuzzy matching, timeouts.
What was missing was the engine calling it. The change is small because the machinery existed:

| Piece                     | Behaviour                                        |
| ------------------------- | ------------------------------------------------ |
| `awaitingReadback` queue  | Holds changes whose clearance needs confirmation |
| `transmitInstruction()`   | Puts the instruction on the air immediately      |
| `processReadbacks()`      | Releases confirmed changes, drops timed-out ones |
| `readbackTransmitted` set | Stops the same clearance going out twice         |

A readback that times out leaves the clearance **unexecuted**. That is the safe outcome: an
instruction nobody confirmed should not move an aircraft.

### 1.2 The tutorial now plays

With scripted instructions the scenario reaches `TIME_EXPIRED` with "criteria satisfied" — both
arrivals land and park at their gates:

```
ANA456 phase=AT_GATE_COMPLETED x=-800 y=400    // GATE_2_EXIT
SKR001 phase=AT_GATE_COMPLETED x=0   y=400     // GATE_3_EXIT
```

---

## 2. The runway geometry contradiction, resolved

Phase 9 recorded that `RWY34` declared `physicalHeadingTrue: 345` while its threshold and departure
end ran due east. That was flagged as an undocumented inconsistency and left alone. It turned out to
be the root cause of every arrival failure, so it is now fixed rather than worked around.

The runway is **RWY27**: heading 270, designation `27`, magnetic 265.2. Three things followed from
getting this right:

### 2.1 The threshold was on the wrong end

For a runway landed facing west, arrivals reach the **east** end first. The threshold was at
x=−1500, so an aircraft on final flew over the paved surface without ever being "over the runway" in
the landing direction. Touchdown could not fire. The threshold is now at x=+1500.

### 2.2 Holding positions were at the departure end

They sat at x=−1400, which for runway 27 is where aircraft _leave_, not where they line up. Moved to
x=+1400.

### 2.3 `runwayCenterlineBearing` returned negative bearings

`atan2` gives −π..π, so a runway pointing west reported −90° instead of 270°. Now normalised to
0–360.

---

## 3. Bugs found — six, all pre-existing

### 3.1 Arrivals flew straight over the field

`CLEAR_TO_LAND` set a clearance but no phase, and nothing ever moved an aircraft into `APPROACH`.
The arrival descended to field elevation and continued past the airport at 100 ft.

### 3.2 `approachCleared` and `stabilisedOnFinal` did not exist on `AircraftState`

Both were declared as optional fields on `AircraftLike` — the transition table's _input_ type — but
never existed on the state itself. The guards could therefore never fire. Added to `AircraftState`
and patched into 20 fixture files.

### 3.3 `CLEAR_TO_LAND` required a phase nothing could reach

The validator demanded `APPROACH`, but the only thing that sets `APPROACH` is that same clearance —
a deadlock. It now also accepts `DESCENT`, which is where an arrival actually is when cleared.

### 3.4 `CHANGE_ALTITUDE` discarded its own clearance

The transition table moves an arrival from `EN_ROUTE_ARRIVAL` to `DESCENT` on exactly this clearance,
but the command set `clearance: null`. The aircraft could never leave en route.

### 3.5 Nothing flew the approach

No code turned an aircraft onto final or tracked a glide path. Added `flyApproach()` to the manager:
turns onto the final track when off-centre, follows the glide path down, slows to 140 kt, and reports
itself stabilised once aligned and on path. Slowing matters — a 3° path at 280 kt needs about
1,500 fpm, beyond what these profiles allow; at 140 kt it needs roughly 750 fpm, which every profile
holds.

### 3.6 The approach speed target survived into the rollout

`flyApproach` sets a 140 kt target to hold the glide path. `LANDING_ROLL` reads `targetSpeed`, so the
aircraft held approach speed down the runway and **rolled off the far end**. Now cleared on entering
the rollout.

---

## 4. Design decisions

### 4.1 Transmission is separated from application

Splitting these is what makes a misheard clearance recoverable rather than fatal. The pilot hears the
instruction, confirms it, and only then does anything change state.

### 4.2 The aircraft flies its own approach

The controller issues the clearance; the aircraft does the flying. This matches how ATC actually
works and keeps the autonomy layer out of the command layer.

### 4.3 Slowing on approach is modelled, not assumed

Rather than raising descent rates to cover a 280 kt approach, the aircraft slows to 140 kt as it
closes. That is both physically correct and what a pilot does.

---

## 5. What still does not work

- **Departures stall in `TAXI_OUT`.** Both tutorial departures taxi but never reach the holding
  point. The taxi graph's exit-to-taxiway edges were built against the old geometry, so routes now
  lead away from the field. This is the same root cause as §2 and needs the same treatment.
- **Runway occupancy release.** An aircraft that vacates via an exit still reads as occupying until
  it reaches a gate, so a following aircraft could be cleared onto an occupied surface.

---

## 6. Next phase

**Phase 11 — Taxi graph geometry and runway coordination.** The departures are blocked on the taxi
graph being rebuilt against the corrected runway, which is also what unblocks occupancy release.

Per the approval gate, I will check in before starting.
