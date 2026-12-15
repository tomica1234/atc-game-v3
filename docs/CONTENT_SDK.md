# Airport and aircraft content SDK (migration phase 1)

Existing 3D Itami visuals and gameplay remain the baseline. This is an incremental
migration, not yet a multi-airport playable game.

- `src/content/airports/types.ts`: reusable airport metadata, runway topology,
  asset paths, tile projection and validation. A runway need not have a parallel.
- `src/content/airports/rjoo.ts`: existing runway geometry, stands, signs, scenarios
  and routes, extracted without redesigning the Itami routes.
- `src/content/airports/index.ts`: registry with strict lookup.
- `src/content/aircraft/catalog.ts`: dimensions, family, gear/engine stations,
  wing flex and light placement. Existing visual geometry uses these definitions.
- `scripts/airports/terrain.py`: configurable offline terrain and photo tile packer.
  The original Itami command still works.

## Contributor workflow (including coding agents)

1. Create an airport profile and record public sources, dates and licenses.
2. Generate a terrain tile manifest and assets. Keep local metric coordinates
   consistent across map, terrain, runway and buildings.
3. Build/validate a taxiway graph using the existing core airport primitives.
4. Add a terminal and tower model, parking stands and camera presets. Do not
   infer operational procedures or use copyrighted assets without permission.
5. For aircraft, add manufacturer dimensions to the catalog, then implement or
   adapt mesh sections, wing surfaces, gear, animation, livery and flight performance.
6. Run type-check, lint, formatting, unit tests and browser screenshot comparison.
   Check side, front and top views against manufacturer reference dimensions.

## Remaining migration before adding a playable second airport

The current tower still uses an Itami compatibility adapter, two parallel
runways, fixed route phases, stand assignment, airport-specific terminal/lighting,
camera positions and scenario selection. No new airport is advertised as
playable yet. The next phase must introduce per-session airport configuration,
graph-based ground routes with explicit runway crossing clearances, generic
runway poses for arbitrary headings, scene hooks and airport-scoped saves.
Move OSM/PLATEAU import bounds into the airport manifest; the terrain packer
alone does not replace those airport-specific importers. Aircraft mesh families
still contain type-specific geometry and animation branches. A new catalog
entry alone is not sufficient to add a fully working aircraft.

## Phase 2

The active renderer now uses a generic inverse terrain projection, shared ground
curve sampling and reusable fuselage mesh generator. For new airports, use
`GroundRouter` with explicitly connected, surveyed paths: it preserves path
vertices, restricts wingspan and one-way edges, and excludes runway crossings
without an explicit clearance. `runway-frame.ts` supports arbitrary headings.
These two primitives are tested independently; the existing Itami command/state
machine is not yet replaced by them.

Use `python scripts/airports/osm.py <config.json> <pbf-or-jsonl>` and
`python scripts/airports/plateau.py <config.json> <cache>` for the supported
OSM/PLATEAU data formats. The example `rjoo-geodata.json` captures the original
Itami projection, geographic bounds, runway footprints, widths and dataset URLs.
Original commands remain wrappers. PLATEAU import requires compatible Draco
mesh and feature-ID formats; other releases may require a decoder adapter.

Fuselage and wing generators now live in `src/content/aircraft`, with separate
cross-section data and independent flap, spoiler and flex morph targets. Existing
engine, tail, gear and livery assembly still has model-specific branches. City
mesh packing settings must match the importer configuration.

## Tower engine extraction

`src/tower/engine.ts` owns the shared clock, command processing, flight state,
scoring and replay reset. It accepts typed runway and entry identifiers and an
`EngineRules` policy; the existing Itami policy remains in operations.ts. No
new airport or aircraft has been added. This does not yet replace the legacy
Itami-specific phase vocabulary or rendering/route adapters.

The headless single-runway fixture verifies departures, arrivals, runway reversal,
physical-runway inspection, and deterministic reset without adding airport content.
Crossing runway selection can be supplied by the policy per aircraft.

## Aircraft geometry profiles and model viewer

The visual model registry is separate from the operational fleet catalog. Each
JSON profile under `src/content/aircraft/models` defines the fuselage stations,
wing and tail sections, fin outline, gear hinges and wheel axles, engine placement,
flap fairings and cabin window rows. All five profiles use `airliner()` to assemble
actual Three.js meshes. The previous aircraft retain their original livery artwork
and component dimensions. A388 is a visual prototype, not an Itami schedule type.
Use `?model=A388` (or B738, B788, E170, DH8D) in the game URL to inspect the same
renderer with orbit and orthographic views. Its geometry is an approximation, not
manufacturer CAD. Preview CI publishes actual WebGL screenshots as artifacts.

## Private external aircraft import

Run `python scripts/aircraft/import_external.py --liveries` to import the five
pilot models and their matching upstream paint textures. Use `--all` for all
39 GLB candidates. Legacy glTF 1 binary assets are converted to glTF 2 while
retaining geometry, UVs and embedded textures. Source FlightGear animation XML
is not converted. Models and paint textures remain in ignored .aircraft-cache,
served by the Vite dev server only; they are never bundled in the Pages build.
Run `pnpm dev` and open `http://localhost:5173/atc-game-v3/?external=A388`.
Select a model and airline or upload a matching UV-layout image into a named
paint slot. Each instance shares geometry but uses independent materials. The
catalog records upstream revisions; texture registration is explicit per model.
This is a static private preview, not yet the operational fleet renderer.

External model preview CI can validate imports on the public repository without uploading the imported assets or screenshots. Run the Playwright private-aircraft spec locally to inspect screenshots in test-results. Real-world airline liveries are the intended design target, including for a non-commercial Pages preview. Before distributing third-party meshes or paint files, record the applicable asset-level redistribution terms, credits and corresponding source. Until that review, imported binaries and livery files stay out of Pages and Git history.
