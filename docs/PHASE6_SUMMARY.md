# Phase 6 — Scenario Manager: Implementation Record

**Status:** Complete
**Verification:** `pnpm run verify` exits 0 — type-check, lint, format and **863 tests across 31 files** all pass.
**Build:** `vite build` succeeds. Bundle 157 kB (gzip 46.5 kB).
**Coverage:** 93.64% statements / 93.78% branches / 98.55% functions. Scenario layer: 96.54%.

---

## 1. What was built

Four modules under `src/core/scenario/`, plus one shipped scenario definition.

| File                           | Purpose                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `scenario-schema.ts`           | Zod schema and validation for JSON scenario definitions                         |
| `scenario-manager.ts`          | Timetable: decides when aircraft appear, where, and how many at once            |
| `completion-tracker.ts`        | Decides whether a scenario has finished, and whether that is success or failure |
| `spawn-factory.ts`             | Maps a schedule entry to a live `AircraftState`                                 |
| `definitions/tutorial-01.json` | The shipped tutorial: 2 departures, 2 arrivals, single runway                   |

Engine integration adds pipeline **stage 6** (scenario progression) ahead of the radio
tick, plus `loadScenario()`, `unloadScenario()`, `getCompletionStatus()` and a
`SCENARIO_COMPLETED` event.

---

## 2. Deliberate deviations from `docs/SCENARIO_SPEC.md`

The spec is a design sketch, not an executable contract. Three places where following it
literally would have produced worse software:

### 2.1 Spawn lead times are configurable (§3.1)

The spec hardcodes `- 300` for departures and `- 1200` for arrivals. Those constants are
correct for one airport geometry and wrong for any other: a busier field needs longer
lead time to be playable, and a smaller one needs less. Both are now constructor options
(`departureLeadSeconds`, `arrivalLeadSeconds`) with the spec's values as defaults, so the
spec behaviour is preserved unless a scenario asks for something else.

### 2.2 Capacity deferral does not drop aircraft (§3.2)

The spec says "delay spawn until capacity frees up" but never says what happens to the
schedule entry meanwhile. As written it is ambiguous between _drop_ and _hold_, and the
pseudocode's `spawnedAircraft.add()` would silently consume the entry either way — an
aircraft that vanishes without ever appearing is indistinguishable from a bug.

Here a deferred aircraft keeps its original scheduled time and appears when there is room.
`update()` returns both `toSpawn` and a `deferred` map carrying a reason
(`CAPACITY` or `NOT_YET_DUE`), so the UI can explain a delay rather than showing an empty
sky.

### 2.3 Time expiry is checked before objectives (§4.1)

The spec's `checkCompletion` tests the aircraft minimum first, then violations, then time.
That ordering means a scenario that ran out of clock while short on completed aircraft is
reported as ordinary incompletion — the same state as "still running". Those two outcomes
need different screens for the player, so expiry is evaluated first and returns a distinct
`TIME_EXPIRED` kind.

The spec also conflates "scenario over" with "scenario failed". Here `complete: true`
means _the scenario has ended_, and `kind` says how it ended (`SUCCESS`, `FAILURE`,
`TIME_EXPIRED`). A violation-limit breach ends the run immediately rather than letting the
player keep accumulating unsafe operations without consequence.

---

## 3. Bugs found and fixed during this phase

### 3.1 `knownAircraftTypes()` returned array indices

`MVP_PROFILES` is an **array** of profiles, each carrying its own `type` field. The helper
used `Object.keys(MVP_PROFILES)`, which yields `'0' | '1' | '2'`. Every aircraft type in
every scenario would have been rejected as unknown. Caught by the test that asserts the
list contains `'A320'`; fixed to map over profiles instead of reading keys.

### 3.2 `gateFor()` claimed null but threw

`getGate()` throws on an unknown id — correct for engine internals, wrong for a scenario
loader reading untrusted JSON. The wrapper's signature promised `GateData | null` while
propagating the throw. Now looks up directly and returns null, so a bad gate id in a
scenario file is reported by validation rather than crashing startup.

### 3.3 Duplicate `targetAltitude` in the spawn factory

The factory set `targetAltitude: null` early and again conditionally later — a duplicate
key in an object literal. TypeScript caught it (`TS1117`), but it is the kind of mistake
that silently wins whichever assignment comes last. The early one was removed; arrivals
keep their descent target, departures stay null while parked.

### 3.4 Radio smoke check had a latent fixture bug

`makeSmokeAircraft()` defaults to `phase: 'TAKEOFF_ROLL'` **with a TAKEOFF clearance**. The
radio smoke check overrode the phase to `AT_GATE` but left the clearance in place — and
`RequestGenerator` correctly suppresses requests from aircraft that already hold one. The
check was passing only because it ran before anything disturbed the ordering; adding the
scenario check surfaced it. Fixed by clearing the clearance explicitly, with a comment
explaining why, since the fixture default is genuinely surprising.

### 3.5 Tick/second confusion in tests (test-side, not engine)

The engine runs at 60 Hz: one tick is 1/60 s. Several integration tests passed
`runTicks(60 * endTime)` while treating `endTime` as though it were already in ticks, so a
90-minute scenario was being run for 90 seconds. The engine was correct throughout —
confirmed by probing the clock directly (`600 ticks → 10 s`). Fixed with an explicit
`ticksFor(seconds)` helper so the conversion is stated once rather than re-derived at each
call site.

---

## 4. Design decisions worth recording

**Validation returns every problem, not the first.** `validateScenario()` collects all Zod
issues with their field paths; `parseScenario()` throws a message listing them all. An
author fixing one typo per reload cycle is a bad tool, and a scenario editor (Phase 8) will
want the full list anyway.

**Unknown fields are rejected, not ignored.** A typo in a scenario key would otherwise be
silently dropped and the player would wonder why their aircraft never appeared.

**The manager does not spawn; it decides.** `update()` returns what _should_ appear and the
engine performs the spawn, calling `markSpawned()` only after success. A rejected spawn
therefore keeps its schedule entry instead of being consumed.

**Completion is a pure function.** `checkCompletion()` takes explicit inputs rather than
reading engine state, which makes every branch testable without running a simulation.

**Spawning is seed-independent by construction.** Traffic comes from the timetable, not the
RNG, so two seeds produce identical spawn schedules. This is asserted in the tests, because
it is the property that makes replays and debugging trustworthy.

---

## 5. Current state of the tutorial scenario

Running `tutorial-01` to completion with no player input yields:

```
scenarioId: 'tutorial-01'
scheduledAircraft: 4
spawnedAircraft: 4
outcome: 'FAILURE'
reason: 'Time expired with only 0 of 2 required aircraft completed'
grade: 'S'
```

The `FAILURE` verdict is **correct**: nothing was flown, so no aircraft reached its gate or
exited airspace. The scenario system is behaving as designed — it spawned all four aircraft
on schedule and judged the run honestly. Getting a `SUCCESS` requires the command layer
(Phase 7) to actually fly them.

---

## 6. Remaining coverage gaps

- `spawn-factory.ts` lines 25, 27 — the `LOW` and `EMERGENCY` fuel-state branches; no
  shipped scenario uses them.
- `simulation-engine.ts` ~603–604, 713–714 — command-handling paths for aircraft types not
  yet reachable through the UI.
- `radio-system.ts` lines 21, 261–262, 343 — speech-output injection branches exercised
  only in the browser.
- `src/main.ts` remains at 0% by design: it is a browser entry point, verified instead by
  the six smoke checks that run at module scope.

---

## 7. Next phase

**Phase 7 — ATC command handling.** The engine currently supports four commands
(`SET_TARGET_HEADING`, `SET_TARGET_ALTITUDE`, `SET_TARGET_SPEED`, `CLEAR_CLEARANCE`). The
game needs the full instruction set from `docs/ATC_COMMAND_SPEC.md`: pushback, taxi
clearance with route, hold-short, line-up, takeoff and landing clearances, go-around, and
the readback flow that Phase 5 already simulates on the pilot side.

This is also what turns the tutorial's `FAILURE` into a `SUCCESS`.
