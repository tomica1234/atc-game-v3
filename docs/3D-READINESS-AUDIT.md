# 3D Readiness Audit

Date: 2026-12-06
Scope: confirm the simulation/render separation holds for a future 3D renderer.

## Findings

### 1. The renderer is already decoupled from the engine

`CanvasRenderer.render(frame: RenderFrame)` receives only:

- `aircraft: readonly AircraftState[]` — plain data, no engine reference
- `taxiRoutes`, `candidateRoutes`, `futurePositions` — `ReadonlyMap<string, WorldPosition[]>`
- `highlights` — optional display hints

It imports **types only** from core (`AirportData`, `AircraftState`, `WorldPosition`) plus the
coordinate-transform math. No import of `SimulationEngine`, `ScenarioManager`, or safety code.
A 3D renderer can consume the same `RenderFrame` shape unchanged.

### 2. The frame is built in the UI, not the engine

`GameController.updatePanels` (src/ui/game-controller.ts:300-338) assembles the frame from
engine state each tick. This is the seam a 3D renderer would attach to: replace
`CanvasRenderer` with a `ThreeSceneRenderer` implementing the same `render(frame)` contract,
and the engine never notices.

### 3. What must change for 3D

| Concern           | Current state                              | 3D impact                                                                                   |
| ----------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Coordinate system | ENU metres, X=East Y=North, Z unused       | Maps directly to 3D (X=East, Z=North or Y-up with conversion)                               |
| Altitude          | `AltitudeFeetMSL` brand, feet              | Convert to metres for the vertical axis; no logic change                                    |
| Heading           | `HeadingDegrees` 0-360 true                | Standard yaw; magnetic variation already separated in runway-builder                        |
| Aircraft visual   | 2D triangle + callsign label               | Replace with a model; position/heading/altitude come from the same frame                    |
| Terrain/airport   | Flat rectangles drawn by `draw-airport.ts` | Needs an elevation model or imported mesh; airport geometry data is already lat/lon-derived |
| Camera            | `CoordinateTransformer` 2D pan/zoom        | A 3D camera with the same target/follow semantics can reuse `CameraState` ideas             |

### 4. What must NOT change

- The fixed-step deterministic simulation (60 Hz, seeded PRNG) — 3D is presentation only.
- The command/validation/safety pipeline — all in core, renderer-agnostic.
- `RenderFrame` as the contract; extend it additively (e.g. `readonly weather?: WeatherState`)
  rather than mutating existing fields.

### 5. Recommended first step for a future 3D milestone

1. Extract a `Renderer` interface (`render(frame: RenderFrame): void`) that both
   `CanvasRenderer` and a future `ThreeSceneRenderer` implement.
2. Move frame assembly out of `GameController` into a small `RenderFrameBuilder` so the
   engine→frame path is testable without DOM.
3. Add an optional `elevation?: number` to aircraft rendering data when terrain arrives.

## Verdict

**Ready.** The separation is clean: the renderer sees data, not the engine; the frame is a
plain readonly structure; and every 3D concern (coordinates, altitude, heading) already has a
branded-type representation in core. The main work for 3D is presentation (models, terrain,
camera), not architecture.
