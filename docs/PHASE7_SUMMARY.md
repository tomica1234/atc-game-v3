# Phase 7 — ATC Command Handling: Implementation Record

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **936 tests across 33 files** all pass.
**Build:** `vite build` succeeds. Bundle 169.6 kB (gzip 49.5 kB).
**Coverage:** 92.46% statements / 92.09% branches / 98.3% functions. Command layer: 89.82%.

---

## 1. What was built

Three modules under `src/core/commands/`, plus engine integration.

| File                   | Purpose                                                          |
| ---------------------- | ---------------------------------------------------------------- |
| `atc-command.ts`       | The command catalog — 11 instructions as a discriminated union   |
| `command-validator.ts` | Phase-compatibility matrix and the four-step validation chain    |
| `command-bus.ts`       | Validates, translates to state changes, and produces phraseology |

Engine integration adds `issueCommand()`, `getCommandBus()`, and `applyPendingChanges()` as
pipeline stage 2 — before physics, so a clearance issued this tick affects this tick's movement.

### The instruction set

| Instruction                                           | Valid in                                  |
| ----------------------------------------------------- | ----------------------------------------- |
| `PUSHBACK_APPROVED`                                   | AT_GATE                                   |
| `TAXI_CLEARANCE`                                      | PUSHBACK, TAXI_OUT, LANDING_ROLL, TAXI_IN |
| `HOLD_SHORT` / `CANCEL_HOLD_SHORT`                    | TAXI_OUT, WAITING_BEFORE_RUNWAY           |
| `CLEAR_TAKEOFF` / `LINE_UP_AND_WAIT`                  | WAITING_BEFORE_RUNWAY                     |
| `CLEAR_TO_LAND`                                       | APPROACH, FINAL_APPROACH                  |
| `GO_AROUND`                                           | APPROACH, FINAL_APPROACH                  |
| `CHANGE_HEADING` / `CHANGE_ALTITUDE` / `CHANGE_SPEED` | Airborne phases only                      |

---

## 2. Design decisions

### 2.1 Commands are validated synchronously, applied asynchronously

The spec (§5.1) prescribes this split and it is the right one. Validation reads state and
returns immediately, so the UI learns at once whether an instruction was accepted and a
rejected one changes nothing. Application happens at the next tick boundary, which keeps
every state change on a tick edge — that is what makes replays reproducible.

### 2.2 The bus never mutates aircraft state

`issue()` returns a `PendingChange` record; the engine applies it. This keeps validation and
execution cleanly separated, and means the whole command layer is testable without running
physics. `AircraftState` fields are readonly, so each change builds a complete replacement
object rather than mutating a copy — the immutability guarantee the rest of the simulation
relies on stays intact.

### 2.3 Phraseology delegates to the radio layer

My first draft hand-rolled ICAO digit reading inside the bus. That was wrong: `phraseology.ts`
already exports `speakRunway`, `speakHeading`, `speakAltitude`, `speakSpeed`, `speakWind` and
`speakTaxiway`, all of which handle flight levels above 18000 ft and the "niner" convention.
Duplicating them meant two sources of truth for how a number is read. The bus now calls those
functions, so phraseology changes in one place.

### 2.4 Rejections name a concrete place, not an abstract phase

`INVALID_PHASE` on `CLEAR_TAKEOFF` at the gate originally said "only valid when the aircraft
is waiting before runway" — technically true, useless to a player. It now says "wait until
TEST01 reaches the runway holding point", which is actionable without decoding phase names.

---

## 3. Bugs found and fixed during this phase

### 3.1 Takeoff accepted without any taxi clearance

The `hasTaxied` check treated _any_ `WAITING_BEFORE_RUNWAY` phase as proof the aircraft had
taxied. But an aircraft can be sitting at a holding point because a scenario placed it there,
or because it was towed — never having been cleared. The check now requires an actual taxi
clearance or a recorded route. Without this fix an aircraft could depart from a position it
was never instructed to reach.

### 3.2 Hold-short reported the wrong reason

An aircraft holding short usually _does_ have a taxi clearance on file, so the generic
"missing taxi clearance" check fired first and masked the real problem. The hold-short check
now runs before it, so the player is told "still holding short — cancel the hold-short" rather
than being sent to issue a clearance they already hold.

### 3.3 `occupant()` returns an id, not an aircraft

The validator used `occupant.callsign` on what is actually an `AircraftId`. Fixed by looking up
the callsign through the manager, falling back to the raw id when the aircraft has despawned —
a message reading "runway occupied by AC_7" beats a crash.

### 3.4 Duplicated phraseology helpers

See §2.3. Six hand-rolled digit-mapping blocks replaced by calls to the existing functions.

### 3.5 `exactOptionalPropertyTypes` on optional phraseology (twice)

Both the bus and the engine tried to set `phraseology: string | undefined` into an optional
field. Under `exactOptionalPropertyTypes` that is not assignable. Both now branch: the field is
set only when there is something to say.

### 3.6 Test-side: `updateOccupancy` takes a fleet, not one aircraft

My integration test passed a single aircraft where the signature wants `readonly AircraftState[]`.
The error surfaced as "aircraft is not iterable" from deep inside the runway controller. Fixed by
passing `manager.getAll()`.

---

## 4. What the smoke check proves

`runCommandSmokeCheck()` in `src/main.ts` issues a pushback, confirms the clearance lands on the
next tick, then confirms a takeoff clearance is **refused** while the aircraft is still pushing
back:

```
[command] smoke check passed {
  issuedCommands: 2,
  accepted: 1,
  rejected: 1,
  firstPhraseology: 'SMOKE01, pushback approved, turn left.'
}
```

The rejection is the important half. An instruction set that accepts everything is not a
constraint system, and the gate-to-airspace jump it would allow is exactly the kind of bug the
MVP definition calls out.

---

## 5. Current state

The command layer is complete and the tutorial scenario is now _flyable_ — every instruction
needed for a full departure and arrival cycle exists, validates correctly, and produces correct
ICAO phraseology.

What remains between here and a `SUCCESS` verdict on the tutorial:

- **Autonomous taxi execution.** The clearance is stored and validated, but aircraft do not yet
  follow their route node-by-node through the taxi graph. The ground movement layer (Phase 4's
  `TaxiwayGraph`) has pathfinding but no executor.
- **Takeoff/landing phase transitions driven by clearance.** The engine's transition table moves
  `WAITING_BEFORE_RUNWAY` → `TAKEOFF_ROLL` when the runway is clear, but nothing yet checks that
  a TAKEOFF clearance exists before allowing it.
- **Readback gating.** Phase 5 simulates pilot readbacks; nothing yet holds execution until the
  pilot reads back correctly.

---

## 6. Next phase

**Phase 8 — Ground movement execution and UI.** The taxi executor is the highest-value next step:
it turns stored clearances into actual motion along taxiway centerlines, which is what makes the
game playable rather than merely configurable. Alongside it, the React UI (Zustand store, command
buttons with live validation state, radio log) so a human can issue these instructions at all.

Per the approval gate, I will check in before starting it.
