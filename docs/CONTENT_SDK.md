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
