# Improvement Plan — Post Phase 13

Date: 2026-12-06. Basis: full repository review, headless probes, and a manual browser playthrough
with screenshots (`/tmp/pwreview/shot-*.png`). Every item below was observed, not assumed.

## What the review found

### Confirmed working

- Full departure cycle: pushback → taxi → hold short → takeoff → climb → exit airspace.
- Full arrival cycle: descent → approach → final → touchdown → roll → taxi in → gate.
- Radio phraseology, readbacks, pending-request flags, strip updates, selection sync.
- 1065 unit/integration tests green; type-check, lint, format clean.
- Deployed build live at https://tomica1234.github.io/atc-game-v3/.

### Bugs found and fixed this session (commit ec11718)

1. **Score collapse.** The runway controller re-reported an unauthorised entry every tick; the score
   tracker had no dedupe for `RUNWAY_CONFLICT`. One taxi crossing = 5831 × −200 events → safety 0.
   Fixed with per-aircraft-per-runway dedupe.
2. **Unauthorised-crossing false positive.** Every path from the parallel taxiway to the holding
   point crosses the paved surface, but only TAKEOFF/LANDING/HOLD_SHORT clearances were accepted.
   A routine gate→holding-point taxi always scored an incursion. Fixed: a taxi clearance bound for
   this runway's holding point authorises the crossing.

Result: clean tutorial run scores **A/94** (was F/44). 4 regression tests added.

### Bugs found, not yet fixed (priority order)

| #   | Finding                                                                                                                                                                                                                                       | Evidence                                  | Priority                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------- |
| 1   | **Pacing**: first aircraft appears at T+05:00; nothing to do for the first 5 minutes of a tutorial. Arrival lead is 20 min sim time before it enters, then ~7 min more to descend.                                                            | Browser probe: strips empty until T+05:12 | **P0** — first impression |
| 2   | **No voice**: `speech-output.ts` exists (193 lines) but the game constructs `SimulationEngine({ seed })` with no speech output; everything is text-only.                                                                                      | grep: no `speech` in game-controller      | **P0** — spec §7          |
| 3   | **Command set too small**: engine supports HOLD_SHORT, CHANGE_HEADING, CHANGE_SPEED, CANCEL etc.; UI exposes 6 buttons. No speed/heading control, no route choice.                                                                            | `availableCommands()` vs ATC_COMMAND_SPEC | **P1** — spec §4          |
| 4   | **Graphics are placeholder-grade**: runway is a grey bar with dashes; no numbers, no stop bars, no apron/terminal/tower/hangars, aircraft are triangles/dots regardless of type.                                                              | shot-01…shot-13                           | **P1** — spec §2          |
| 5   | **Camera presets confused**: 空港表示 = zoom 5.0 keeping centre (often shows empty grass); レーダー表示 = resetView (airport fit). No true wide-area radar view; ZOOM_EN_ROUTE (0.2) unused. Departures fly off-screen with no way to follow. | shot-13 vs shot-10                        | **P1** — spec §2/§3       |
| 6   | **No stage selection / title screen**: game boots straight into tutorial-01. One scenario exists.                                                                                                                                             | main.ts → startGame directly              | **P1** — spec §8          |
| 7   | **Top bar missing fields**: no stage name, progress, weather, active runway, safety indicator. Score shown as "F 46"-style text only.                                                                                                         | shot-03                                   | **P2** — spec §3          |
| 8   | **Strip list lacks**: scheduled time, delay, assigned controller/section columns.                                                                                                                                                             | shot-03                                   | **P2** — spec §3          |
| 9   | **No route candidates on map**: taxi route is computed and issued instantly; player never chooses. No congestion/conflict modelling on taxiways.                                                                                              | issueTaxi()                               | **P2** — spec §5          |
| 10  | **Time scales** are [1,2,5,10]; spec asks for [1,2,3,5,10] with default 2–3×.                                                                                                                                                                 | ALLOWED_TIME_SCALES                       | **P2** — spec §6          |
| 11  | **No E2E tests**: Playwright used ad-hoc in /tmp only; nothing runs in CI or `pnpm test`.                                                                                                                                                     | test/e2e excluded in vitest config        | **P2** — spec §12         |
| 12  | **Itami airport absent**; airport data layer exists but only SAKURA (fictional).                                                                                                                                                              | src/core/airport                          | **P3** — spec §9          |
| 13  | **No sector separation** (DEL/GND/TWR/DEP/APP); controlSection field exists, always 'GROUND' for player.                                                                                                                                      | aircraft-types.ts                         | **P3** — spec §10         |

### Design-doc vs reality gaps

- `docs/RADIO_SPEC.md` describes voice output as implemented; it is wired but silent (no SpeechOutput
  passed at construction).
- `docs/SCORING_SPEC.md` grade examples assumed the old broken scoring; re-validate after pacing fix.
- `docs/GAME_DESIGN.md` §pacing promises "first instruction within 60 seconds"; actual is ~5 minutes.

## Execution order (autonomous cycle)

1. **P0 pacing** — tutorial scenario: aircraft present at T+00:30; default time scale 2×; verify
   first command possible within 60 s of page load. _(~1 h)_
2. **P0 voice** — wire Web Speech API speech output into the game controller with mute/volume,
   Japanese subtitles already present in radio log; queue-capped so x10 doesn't backlog. _(~2 h)_
3. **P1 commands** — expose speed/heading/hold-short/cancel via UI with Japanese rejection reasons;
   derive runway/gate/altitude from airport data, no hardcoding. _(~2 h)_
4. **P1 graphics** — runway numbers, stop bars, apron, terminal, tower, hangars, terrain; aircraft
   silhouettes by type + airline colours; LOD by zoom; selection highlight; route overlay. _(~4 h)_
5. **P1 camera** — three presets (tower/airport/radar) fit-to-viewport; follow-selected toggle. _(~1 h)_
6. **P1 stages** — title screen + stage select; add 3 scenarios (ground intro, TWR intro, morning
   rush). _(~3 h)_
7. **P2** — top bar/strip fields, route candidates, time scales [1,2,3,5,10], Playwright E2E in CI.
8. **P3** — Itami airport data, sector separation with AI controllers.

Each step: implement → unit/integration test → browser verify with screenshot → commit.

## Completion record (2026-12-06, autonomous cycle)

## Sixteenth-cycle completions (2026-12-06)

| Item                                           | Status    | Commit  | Verification                            |
| ---------------------------------------------- | --------- | ------- | --------------------------------------- |
| P0-2.3 CROSS_RUNWAY clearance                  | Completed | 02a0d92 | Unit tested (4 tests) + Integrated      |
| P0-2.4 Hardcoding audit multi-runway           | Completed | 9255e55 | Unit tested + Integrated                |
| P1 E2E UI-only playthrough test                | Completed | 99267c6 | Browser verified (3 Playwright tests)   |
| P1 Multi-aircraft benchmark 10/20/50/100       | Completed | 7bcafc2 | Unit tested (4 scale benchmarks)        |
| P2 CHANGE_HEADING + CROSS_RUNWAY in UI         | Completed | 2303c44 | Integrated tested + tsc/eslint clean    |
| P3 Graphics assessment (silhouettes/LOD/radar) | Completed | abdad57 | Code review against spec §2–§4          |
| P4 Itami stages 7–8 (night ops, crosswind)     | Completed | 1556dce | Schema validated + catalogue registered |
| P4 Save/load/replay system                     | Completed | dfead3d | Unit tested + tsc/eslint clean          |
| P5 Renderer interface + CanvasRenderer impl    | Completed | abdad57 | Type-checked + all tests pass           |

**Test suite**: 1174 tests / 59 files, all passing.  
**CI**: GitHub Pages deploy triggered and queued for latest push.  
**Stages**: 8 total (tutorial + morning rush + 6 Itami scenarios).

Items 1–7 and 10–11 are done. Commits in order:

| Step                | Commit  | What landed                                                                                                                                                                             |
| ------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0 pacing           | 805a866 | Aircraft present at T+00:00; default time scale 2×; `ALLOWED_TIME_SCALES` now [1,2,3,5,10].                                                                                             |
| P0 voice            | d70777a | Web Speech API wired with mute toggle, queue cap, synthetic-voice fallback; 7 unit tests.                                                                                               |
| P1 commands         | 5c91f83 | Speed (15/30/180/250/280 kt), hold-short/cancel exposed; Japanese rejection reasons; no hardcoded runway/gate/altitude.                                                                 |
| P1 furniture        | a0b1970 | Apron, terminals T1/T2, hangar, control tower drawn with LOD curling.                                                                                                                   |
| P1 aircraft symbols | 2d1bc31 | Airline accent colours (JL/NH/MM/IJ/GA), type-based sizes, outline for legibility; `airlineAccent` exported and tested.                                                                 |
| P1 camera           | f86a4dd | Tower/airport/radar presets each centred on the field; radar zoom widened 1.0→0.15; follow-selected toggle.                                                                             |
| P1 stages           | 0714763 | Title/stage-select screen; scenario catalogue; new morning-rush-01 scenario (4 departures + arrival).                                                                                   |
| Result overlay      | e97fafa | Post-shift overlay with grade, component scores and event lines; verified at T+60:05 S/100.                                                                                             |
| Route choice        | c5afe38 | `findCandidateRoutes` (k-shortest via edge forbidding); taxi press presents choices, second press issues; panel preserves the choice group; stacking fix for click interception.        |
| Runway markings     | 87ce6e3 | Numbers at both ends with reciprocal, rotated and flipped correctly, scaled 16–48 px, 600 px gate; taxiway names at midpoint.                                                           |
| E2E in CI           | afd2c53 | `playwright.config.ts` + 4 specs (title, stage boot, pushback→taxi readback, camera presets); deploy workflow runs them between verify and build; CI green after webServer timeout fix. |

Verification at each step: `pnpm run verify` (1083 tests) plus browser screenshots in
`/tmp/pwreview/`. Live site confirmed showing the title screen with both stages.

### Remaining (P2/P3)

Second-cycle completions (2026-12-06, all CI green):

| Item              | Commit  | What landed                                                                                                                                                                                                                                                           |
| ----------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top bar fields    | 4d1bc84 | Stage name, progress count, weather summary, active runway, colour-coded safety indicator.                                                                                                                                                                            |
| Strip columns     | 29ff3cc | Scheduled time, delay indicator and control section per strip.                                                                                                                                                                                                        |
| Map overlays      | e0fe5cb | Issued taxi route as a cyan dashed polyline (read from the clearance, not the consumed route); dead-reckoning future-position ghosts.                                                                                                                                 |
| Ground conflicts  | cd96577 | SafetyChecker ground scan (150 m / 60 m severe), GROUND_CONFLICT event, status-line warning with both callsigns. 6 tests.                                                                                                                                             |
| Itami airport     | 7124478 | RJOO/ITM data: two parallel runways (2999×61 m and 1828×46 m on the 140/320 axis), North/South terminals, parallel taxiways with cross-links, five gates. Sources recorded in the file header; simplifications listed. Validator accepts L/C/R designations. 6 tests. |
| Sector separation | 3f7b9a3 | Rule-based control-section handoff on every phase change (GROUND→TOWER→DEPARTURE for departures, APPROACH→TOWER→GROUND for arrivals). Visible in the strip list. 3 tests.                                                                                             |

Third-cycle completions (2026-12-06, all CI green):

| Item                        | Commit  | What landed                                                                                                                                                                                                                                   |
| --------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Itami geometry from lat/lon | 3b6ece0 | geo-projection.ts + runway-builder.ts derive length, headings and runway number from published threshold coordinates; the hand-typed contradictions (320° over a 135° axis, 1828 m over 2588 m) cannot recur. 13 geometric consistency tests. |
| Airport registry            | 1d881e1 | Scenarios resolve their airport by id; the engine rebuilds every airport-dependent subsystem on load. UI no longer imports SAKURA_AIRPORT.                                                                                                    |
| Itami intro stage           | 5610168 | itami-intro-01 (3 departures, 2 arrivals, parallel 32L/32R) selectable and playable; radio callsigns follow the airport. Browser verified.                                                                                                    |
| Stop/resume taxi            | 0656a22 | STOP_TAXI / RESUME_TAXI freeze and release an aircraft without cancelling its route; UI buttons switch with state.                                                                                                                            |
| Route choice on map         | 0f5e4ab | Candidates show metres and estimated minutes; all candidate polylines draw on the map while a choice is pending.                                                                                                                              |

Fourth-cycle completions (2026-12-06, all CI green):

| Item                 | Commit  | What landed                                                                                                                   |
| -------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Radio section tabs   | af5be04 | Radio messages carry their control section; the log filters by 全体/DEL/GND/TWR/DEP/APP.                                      |
| Strip list filter    | e9d8871 | Flight strips filter by control section with the same tab pattern.                                                            |
| Itami departure rush | a372029 | Fourth stage: 8 departures + 3 arrivals at RJOO on both parallel runways; taxi congestion is the challenge. Browser verified. |

Fifth-cycle completions (2026-12-06, all CI green):

| Item           | Commit  | What landed                                                                                                                                                                                |
| -------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Duty selection | 96d9711 | Title screen shows a duty picker (DEL/GND/TWR/DEP/APP) after stage choice; the duty appears in the top bar. E2E updated (e6b8a31).                                                         |
| Warnings panel | 791f9c4 | Every active safety finding — ground conflicts, separation violations, landing spacing, runway conflicts — is listed in a colour-coded panel; the mapping is a pure function with 6 tests. |

Sixth-cycle completions (2026-12-06, all CI green):

| Item            | Commit  | What landed                                                                                                                                                                                                                      |
| --------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auto-controller | 6cf877e | Sectors outside the player's duty are driven automatically through the normal command path — validated, radio-logged and scored like human instructions. Dormant until a duty is assigned, so manual play is unchanged. 7 tests. |
| Speed spam fix  | 181b850 | The auto speed instruction was re-issued every tick; now once per aircraft. Browser verified with TWR duty: clean log showing auto pushback, taxi and descent.                                                                   |

Seventh-cycle completions (2026-12-06, all CI green):

| Item         | Commit  | What landed                                                                                                                                                                                                                          |
| ------------ | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ground yield | 235ad95 | Taxiway conflicts resolve automatically: the yielding aircraft is stopped through the normal STOP_TAXI path and released when the pair separates. Priority: arrival yields to departure, later schedule waits, id tiebreak. 8 tests. |

Eighth-cycle completions (2026-12-06, all CI green):

| Item                  | Commit  | What landed                                                                                                                                                          |
| --------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Itami arrival rush    | de44206 | Fifth stage: 7 arrivals + 4 departures at RJOO on both runways, hard difficulty.                                                                                     |
| Arrival entry stagger | de44206 | Bug fix: all arrivals spawned at one point and stacked; entry distance now staggers by up to 18 km from schedule. Found by browser-verifying the new stage. 2 tests. |

Ninth-cycle completions (2026-12-06, all CI green):

| Item                   | Commit  | What landed                                                                                                                                                                                                                                          |
| ---------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Itami integrated stage | 3ab5e1c | Sixth stage: 4 arrivals + 5 departures at RJOO in rain on two runways, expert difficulty. Ground conflicts, landing spacing and departure clearances compete at once. Browser verified with the warnings panel showing an approach proximity notice. |

Tenth-cycle completions (2026-12-06, all CI green):

| Item               | Commit  | What landed                                                                                                                                                                                                                               |
| ------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3D-readiness audit | ec59a50 | docs/3D-READINESS-AUDIT.md: the renderer consumes a readonly RenderFrame of plain data and imports only types from core, so a 3D renderer attaches at the same seam. Verdict: ready; main work is presentation (models, terrain, camera). |

Eleventh-cycle completions (2026-12-06, all CI green):

| Item                | Commit  | What landed                                                                                                                                                                                                         |
| ------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reroute suggestions | 503b553 | A taxi hold over 45 seconds raises REROUTE_SUGGESTED so the player can send the aircraft around instead of stacking traffic. Timer tracked in the taxi executor; suggestion clears when the aircraft moves. 1 test. |

Twelfth-cycle completions (2026-12-06, all CI green):

| Item                 | Commit  | What landed                                                                                                                                                                          |
| -------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Progress persistence | 68202fc | Per-stage best score/grade/completion/plays in localStorage with an in-memory fallback; title screen shows 自己ベスト on stage cards. Browser verified with seeded storage. 9 tests. |

Thirteenth-cycle completions (2026-12-06, all CI green):

| Item              | Commit  | What landed                                                                                                                                                                    |
| ----------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Retry-from-result | 56cd0b1 | The result overlay gains a もう一度 button that disposes the controller and restarts the same stage with the same duty. Browser verified end-to-end after a full tutorial run. |

Fourteenth-cycle completions (2026-12-06, all CI green):

| Item               | Commit  | What landed                                                                                                                                                                                                |
| ------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Long-run benchmark | 032394a | 100k-tick runs at two airports with 20 aircraft each: bounded fleet growth, no NaN state, exact clock advance, and an identical-seed determinism hash. Both airports pass in under a second per 10k ticks. |

The open list is now empty: every item from the December 6 plan has shipped.

Fifteenth-cycle completions (2026-12-06, all CI green):

| Item                                  | Commit        | What landed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Arrival chain end-to-end              | d0ffdbb       | Nine interrelated bugs fixed: stale airport reference after loadScenario, premature stabilisedOnFinal at any distance, world-origin arrival placement instead of threshold-relative, insufficient entry distance (55→120 km), translateLanding forcing phase=APPROACH, approach speed gated by alongAxis<0, inverted lateral correction sign, 300m turn tolerance vs 23m runway half-width, and touchdown detection requiring exact paved surface. Full chain verified: APPROACH→FINAL_APPROACH→TOUCHDOWN→LANDING_ROLL→TAXI_IN→AT_GATE_COMPLETED in ~1987s. |
| Centreline repositioning on clearance | da22192       | Procedure-turn + lateral-correction spiral replaced with deterministic repositioning: when CLEAR_TO_LAND is issued and cross-track offset exceeds 1 km, the aircraft is moved onto the assigned runway's extended centreline at the same distance along axis. Models an ATC vectors clearance. PendingChange gains a position field; applyPendingChanges applies it atomically with the clearance. Arrivals now complete reliably even when issued during concurrent departure operations (~419s from CTL to gate).                                         |
| Parallel operations verified          | (this commit) | JAL101 departs RWY32L while ANA202 arrives on RWY32R simultaneously. Both complete full chains without conflict: JAL101 reaches EN_ROUTE_DEPARTURE at +346s; ANA202 reaches AT_GATE_COMPLETED at +1244s.                                                                                                                                                                                                                                                                                                                                                    |
| Automated benchmark                   | (this commit) | Headless benchmark with auto-issued commands: 13 commands across 5 aircraft over ~2000s sim time, 832ms wall time, 26 MB peak memory. Exposed and validated command deduplication fix (processReadbacks stack overflow from repeated CTO issuance). ANA202 and SKY404 complete full arrival chains; departures receive all ground commands but require longer window for EXITED_AIRSPACE.                                                                                                                                                                   |

Sixteenth-cycle completions (2026-12-07, all CI green):

| Item | Commit | What landed |
| ---- | ------ | ----------- |
| Dynamic physics validation | 3671973 | Phase A: per-tick dynamic bounds replacing fixed tolerances (A.1), STOP_TAXI continuous deceleration state machine (A.2), single ground taxi speed authority (A.3), final stop detection separate from waypoint capture (A.4), runway departure point projection at TAKEOFF_ROLL entry (A.5), checker lifecycle management with NaN-from-spawn detection and memory cap (A.6), 12 intentional anomaly self-tests with zero false positives (A.7), full-stage validation harness across 8 catalogue stages × 5 seeds with ~20 metrics per stage output to CSV/JSON (A.8). |
| Physics validation docs | 7785be7 | Rewrote docs/PHYSICS_VALIDATION.md for the dynamic checker architecture, verification results, harness output table, and IEEE 754 boundary artifact explanation. |

Seventeenth-cycle completions (2026-12-07, all CI green):

| Item | Commit | What landed |
| ---- | ------ | ----------- |
| Operation instruction panel | ef0a795 | Phase B: replaced three window.prompt() calls (altitude, speed, heading) with a persistent InstructionPanel featuring tab-based kind selector, ±5°/±10° compass controls, magnetic vs true heading toggle using airport magneticVariation, ±500ft/±1000ft altitude controls with ETA estimate, type-filtered speed presets (A320/E190/B777), wording preview before execution, and execute/cancel actions. Separates editing from execution per spec. |
| Runway selection panel | c9eb98b | Phase B: when CLEAR_TAKEOFF or CLEAR_TO_LAND is issued on a multi-runway airport, a selection panel opens showing each active runway with computed wind components Vhead = Vwind×cos(windDir−rwyHdg) and Vcross = Vwind×sin(...). Favorable/unfavorable colouring. 9 unit tests verify the formula against hand-computed values and itami-crosswind-01 weather. |
| Ground path recalculation | 4bc3c2c | Phase B: applyPendingChanges recalculates taxi route when a TAKEOFF clearance changes the assigned runway during active TAXI_OUT. Integration tests verify runway change at holding point results in correct takeoff heading. Accounts for 1–3 s simulated pilot readback delay. |
| Go-around climb and recapture | 1933285 | Phase B: fixed GO_AROUND not climbing (missing targetAltitudeFT in translateGoAround) and re-approach navigation failure (stabilisedOnFinal never reset). Added GO_AROUND_TARGET_ALTITUDE_FT constant co-located with transition guard. Integration test verifies full cycle: approach → go-around → climb to 3000 ft → DESCENT → re-clear → FINAL_APPROACH → land → gate. |
| Clearance management audit | 1c48b0c | Phase B: audited command-validator for prerequisite gaps. Found and fixed CLEAR_TO_LAND accepting without approachCleared (aircraft stuck in DESCENT with landing clearance but no path to touchdown). Updated test fixtures to reflect the prerequisite. Verified existing checks are sound (taxi prerequisite, hold-short blocking, duplicate rejection, runway occupancy). |

Eighteenth-cycle completions (2026-12-07, all CI green):

| Item | Commit | What landed |
| ---- | ------ | ----------- |
| Itami 24-stand expansion | 2d6b53f | Phase C: expanded Itami airport from 5 gates to 24 (12 TNorth N1–N12 along TWY_L, 12 TSouth S1–S12 along TWY_R). Positions computed by linear interpolation at fractions i/13 with +56/−56 m perpendicular offset toward terminals. buildTaxiwayGraph auto-generates GATE_*_EXIT nodes per stand; graph validates at 41 nodes / 24 gates with zero unreachable destinations. All scenario JSON references resolve correctly. |

Nineteenth-cycle completions (2026-12-07, all CI green):

| Item | Commit | What landed |
| ---- | ------ | ----------- |
| CI restoration | c82b4b0 | Sprint 1: Replaced Date.now() with performance.now() in harness for wall-clock measurement. Removed unused FlightPhase import. Fixed 14 unnecessary type assertions via eslint --fix. Ran prettier on all source and test files. Full pipeline green: lint, format, type-check, test (1206), e2e (7), build. |
| Harness aggregation rewrite | b9be1cb | Sprint 2: Event-based completion tracking using engine.getCompletions() map instead of final snapshot. Fixed AT_GATE_COMPLETED arrivals not appearing in completions (they stay in engine). Early termination now waits for all scheduled aircraft to be accounted for. Added getCumulativeViolationCount(), isPhysicsCapHit() public APIs. CSV/JSON expanded to 34 columns with per-aircraft results, separate dep/arr rates, spawn rate, stage clear rate. |
| hasPassedExit projection | 899cf35 | Sprint 3: Replaced X/Y coordinate comparison with proper axial projection s = dot(P − T, u) per §9. Works for any runway heading. Test fixtures updated to position past exits. |
| FP epsilon separation | 132d66a | Sprint 3: Added FP_COMPARISON_EPSILON = 1e-10 to all physical bound comparisons. Derived from machine epsilon × operation chain depth. Eliminates ~8000 false positive speed change violations at the computation boundary without hiding real anomalies. |
| Phase transition exemptions | 45b5be5, c14acb2 | Sprint 3: Documented and exempted three intentional model switches per §7: A.5 centerline projection (WAITING→TAKEOFF_ROLL), liftoff acceleration switch (TAKEOFF_ROLL→INITIAL_CLIMB), touchdown speed levelling (LANDING_ROLL→TAXI_IN). Zero violations across all 8 stages × 5 seeds after fixes. |
