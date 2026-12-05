# Phase 13 Summary — Presentation Layer

## Objective

Make the simulation visible. Phases 0–12 built a working, tested simulation core with no way to see or
play it; every claim in those summaries came from Vitest probes rather than from watching anything. This
phase adds the renderer, the UI shell and the input wiring that turn it into a game.

## What Was Built

### Renderer (`src/rendering/`)

| File                    | Responsibility                                                          |
| ----------------------- | ----------------------------------------------------------------------- |
| `palette.ts`            | All colours and fonts in one place                                      |
| `2d/draw-airport.ts`    | Terrain, taxiways, runways, gates, holding positions, airspace boundary |
| `2d/draw-aircraft.ts`   | Aircraft symbols, heading ticks, data tags, highlight rings             |
| `2d/canvas-renderer.ts` | Canvas ownership, camera state, frame composition, hit-testing          |

The coordinate transform already existed in `src/core/math/coordinate-transform.ts` and was tested; it
gained read-only `camera` and `viewport` accessors so the draw layer can size marks that are not
polylines without recomputing scale from screen deltas.

### UI (`src/ui/`)

| File                 | Responsibility                                                          |
| -------------------- | ----------------------------------------------------------------------- |
| `layout.ts`          | Builds the DOM shell: top bar, strips, canvas, radio log, command panel |
| `panels.ts`          | Renders panel contents from simulation state                            |
| `styles.ts`          | Injected stylesheet — dark theme per the design doc                     |
| `game-controller.ts` | Frame loop, input handling, command dispatch                            |

Plain DOM rather than React. React is not installed, the component count is small, and the engine
already pushes state through a subscription — a framework would add a build dependency and a
reconciliation layer without removing much here.

### Entry point

`src/main.ts` now boots the game. The nine core smoke checks moved to `src/smoke-checks.ts` rather than
being deleted: they verify the simulation in a real browser context, which the Node-based Vitest suite
cannot do. Open the page with `?smoke=1` to run them instead of starting the game.

## Design Decisions Worth Recording

**Shape coding alongside colour.** The design doc is explicit that colour must never carry meaning
alone, so departures are triangles pointing along track and arrivals are circles with a ring plus a
heading tick. Distinguishable in greyscale.

**Commands filtered by phase.** Most commands are invalid in most phases. Rather than greying out
everything, only plausible commands are shown — the validator still has the final word, so this is a
usability choice rather than a safety one.

**Rejections are displayed, not swallowed.** A command that did nothing with no explanation is
indistinguishable from a bug. The status line shows the validator's own reason text.

**Radio log renders only the tail.** Sixty messages. A long shift would otherwise grow the DOM without
bound, and the player reads recent traffic rather than the whole hour.

**Canvas backing store matches CSS size × devicePixelRatio.** Without this everything draws blurred on
high-density displays. The context transform is set once at resize so all drawing stays in CSS pixels.

## Browser Verification, And Six Bugs It Found

The claim in this summary's first draft — that the renderer had never executed — turned out to be a gap
I could close. Playwright can fetch a headless Chromium here, so the game was driven in a real browser
and screenshotted. Six defects surfaced that no amount of Vitest would have found, because each one
lives in the seam between layers rather than inside any layer:

1. **The frame loop died on frame one.** `lastFrameTime` was seeded from `performance.now()` while
   `requestAnimationFrame` supplies a timestamp from navigation start, so the first delta was negative
   and the fixed-timestep loop threw. Nothing ever spawned; the clock sat at T+00:00 forever. Fixed by
   seeding from the first callback's own timestamp and clamping the delta at both ends.

2. **The default zoom showed 880 m of a 3000 m airport.** At `ZOOM_RADAR_VIEW` (1 px/metre) every gate
   and both runway ends fell outside the viewport, so parked aircraft were invisible — the canvas looked
   correct and empty. Replaced with `ZOOM_AIRPORT_FIT`, which fits the field with margin.

3. **Panels were rebuilt every frame, detaching the element under the cursor.** A click could land on a
   node that no longer existed and be silently dropped, making selection luck-dependent. Added signature
   comparison so the DOM is only touched when content differs.

4. **`hasPendingRequest` was declared, set to false at spawn, and never touched again.** The alert dot
   in the strip list could never appear, so the player had no signal that a pilot was waiting. Now
   derived from the radio system's pending list each tick, written only on change.

5. **`resolveRequest` was never called.** A granted request stayed outstanding forever: the aircraft kept
   its waiting marker and the pilot re-asked every retry window for the rest of the scenario, reading as
   a controller who never answered. Now resolved when a command lands.

6. **Two phraseology leaks.** `describeNode` extracted runway digits with `/RWY(\w+)/`, which captures
   `27_HOLDING_RIGHT` because `\w` includes underscore; the lookup missed and the raw fragment went on
   the air. And the "via" list included the route's first node, telling a departing aircraft to taxi via
   the stand it was leaving.

Each fix has a regression test in `test/integration/ui-wiring.test.ts`. Every one was checked by
temporarily restoring the bug and confirming the test fails — two of them initially passed against the
buggy code, which is worth recording: one asserted on an empty message array (the command had been
rejected for an unconnected hand-built route), so it proved nothing. Tests that pass vacuously are worse
than no tests.

## Two More Bugs From Watching An Arrival Land

The landing sequence had never been observed end to end. Driving ANA456 from spawn to gate found two
further defects, one of which was a regression I introduced the previous turn:

7. **`CLEAR_TO_LAND` was offered in a phase where it is invalid.** The validator accepts that clearance
   only from `DESCENT` onward, and `EN_ROUTE_ARRIVAL → DESCENT` happens when an altitude is assigned.
   The command panel listed both buttons together with landing first, so the player's natural action was
   a rejection with nothing on screen explaining why. Each phase now offers only what it permits:
   `EN_ROUTE_ARRIVAL` shows the descent clearance, `DESCENT` shows landing.

8. **A regression from my own change-detection fix.** Quantising the strip signature to 100 ft and 5 kt
   stopped most rebuilds but not all — an arriving aircraft descends every tick, so the _detail_ panel's
   signature still used exact altitude and rebuilt the command panel every frame. Clicks were dropped
   again, exactly the bug fix 3 was meant to remove. Both signatures are now quantised.

The arrival does land correctly once given clearances in order: `EN_ROUTE_ARRIVAL → DESCENT → APPROACH →
FINAL_APPROACH → TOUCHDOWN → LANDING_ROLL → TAXI_IN → AT_GATE_COMPLETED`, touchdown at t=1330s and gate
at t=1643s. That whole path is now asserted by a test in `test/integration/ui-wiring.test.ts`, along with
the rejection that fix 7 prevents.

## What Is Verified And What Is Not

Verified: **1046 tests / 38 files**, type-check, lint and format clean, build 199.96 kB (59.27 kB
gzipped). The dev server serves the page and all modules resolve over HTTP.

**Now verified: the game renders and plays.** Driven in headless Chromium — airport draws, aircraft
appear with data tags, strips populate, radio messages flow, selecting an aircraft offers commands, and
pushback then taxi clearance both go through end to end with correct phraseology.

What is tested without a browser:

- `test/unit/renderer-geometry.test.ts` — world↔screen mapping, Y-axis inversion, zoom scaling, anchor-
  fixed wheel zoom, pan-follows-cursor, zoom clamping. A mistake here would put every aircraft in the
  wrong place while leaving the code looking correct.
- `test/unit/ui-logic.test.ts` — every flight phase has a Japanese label (a missing entry falls back to
  the raw identifier on screen, visible only when a scenario reaches that phase), no label is an
  untranslated English fragment, and command availability matches each phase.

The remaining gap is human judgement rather than correctness: whether the zoom range feels right, whether
tags collide when several aircraft are close, and whether the command set reads clearly during a busy
period. Those need someone at the keyboard.

## A Second Bug: Taxi Origin Was Guessed, Not Derived

The controller built its taxi route origin by concatenating the aircraft's assigned stand onto `_EXIT`,
falling back to `GATE_1_EXIT` when no stand was assigned. Two problems with that:

- The fallback fires silently. An aircraft with neither `initialGate` nor `arrivalGate` in its schedule
  would be routed from gate 1 regardless of where it actually stood, with no error and nothing on screen
  to suggest the route started in the wrong place.
- It was correct only by coincidence of naming. Gate ids are `GATE_1` and node ids are `GATE_1_EXIT`, so
  the concatenation happened to line up — but the graph builds those ids from `gate.number`, not
  `gate.id`. Any airport whose gate id did not follow that pattern would break with no warning.

The fix derives the origin from the aircraft's actual position via a new `resolveTaxiOrigin` in the
taxiway graph module, which also returns null when the aircraft is off the network rather than guessing.
That handles an aircraft pushed clear of its stand correctly, which the stand-name approach could not.

The four regression tests were checked against the buggy behaviour by temporarily restoring it: all four
fail, so they test the fix rather than merely passing alongside it.

## A Bug Found While Testing

The UI fixture I wrote for `ui-logic.test.ts` returned `PUSHBACK_APPROVED` for every phase regardless of
input — because `makeAircraft` never spread `...overrides`. Every command test failed identically, which
is what caught it. Worth noting because the same omission in an existing fixture would have made tests
pass while testing nothing: the default phase is `AT_GATE`, so a fixture that ignores its overrides still
looks plausible. The existing fixtures in this project all spread correctly; this was checked.

## Open Items

- **Camera feel** — zoom and pan work but have not been judged by a human at speed, and data tags may
  overlap under dense traffic.
- Grade curve tuning (flagged in Phase 12): a clean shift scores F/46 because punctuality dominates and
  aircraft are flown as soon as they spawn rather than on schedule.
- Audio: `src/audio/` is still empty. The radio system produces text; nothing speaks it.
- Persistence: `src/persistence/` is still empty. No save/load, no replay.
- Coverage gaps carried from earlier phases: fuel branches in `spawn-factory.ts`, `runway-controller.ts`
  at 78% branch coverage.

## Verification

```
pnpm run verify   # type-check, lint, format:check, test — all clean
                  # 1046 tests / 38 files
vite build        # 199.96 kB (59.27 kB gzipped)
vite --port 5173  # serves at http://127.0.0.1:5173/atc-game-v3/
```
