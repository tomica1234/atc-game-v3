# Aircraft model credits

The tower and aircraft viewer share these FlightGear-derived models:

| Game aircraft | Model file | Source |
| --- | --- | --- |
| Boeing 737-800 (B738) | `models/b738.glb` | [Boeing 737-800](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/b738.glb) |
| Boeing 787-8 (B788) | `models/b788.glb` | [Boeing 787-8](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/b788.glb) |
| Embraer E170 | `models/e170.glb` | [Embraer E170](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/e170.glb) |
| Bombardier Dash 8 Q400 (DH8D) | `models/q400.glb` | [Dash 8 Q400](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/q400.glb) |

The models are from [Flightradar24/fr24-3d-models](https://github.com/Flightradar24/fr24-3d-models), which credits FlightGear and FGMEMBERS. That repository states these aircraft models are licensed under [GNU GPL version 2](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/LICENSE). The full license is included in [GPL-2.0.txt](./GPL-2.0.txt). The tower adjusts the scale and position at runtime and batches compatible parts for rendering.

## Additional aircraft viewer liveries

The Boeing 777-300ER textures in `liveries/b77w/` are unchanged PNGs from the [FlightGear 777 texture library](https://gitlab.com/flightgear/fgdata/-/tree/d96d5702c3bdeab4befb57b07079c3b4fad2dcce/AI/Aircraft/777/Textures), distributed under [GPL-2.0](./GPL-2.0.txt). They use the same FlightGear texture layout as the [Skytrails 777-300ER model](https://github.com/stagworksde/skytrails-aircraft-models/blob/v0.2.0/sources/fgdata/777/AUTHORS.md). The original file path, pinned revision, and local file path are recorded for each paint in [catalog.json](./catalog.json).

Additional textures are loaded from the pinned source revisions in the catalog. They come from [Bombbird2001/A320Family](https://github.com/Bombbird2001/A320Family), [FGMEMBERS/787](https://github.com/FGMEMBERS/787), [YV3399/737-800YV](https://github.com/YV3399/737-800YV), [naviat-dev/FG-Liveries](https://github.com/naviat-dev/FG-Liveries), and [Pilot2938/Pilot2938-FG-liveries](https://github.com/Pilot2938/Pilot2938-FG-liveries). Airline names and marks identify the aircraft liveries.

The game now applies these same UV-matched textures from the viewer to each scheduled aircraft: ANA and JAL on the B737-800, ANA and JAL on the B787-8, and ANA Wings on the Q400. The B737-800 ANA/JAL textures and B787-8 ANA texture are bundled at the paths in `catalog.json`, copied unchanged from their pinned source revisions. The B787-8 JAL and Q400 ANA Wings textures are the adaptations described below. The viewer catalog has been pointed to those same local files so it no longer needs to fetch these paints at runtime.

The viewer catalog currently has no J-AIR paint for the E170, so that aircraft keeps the viewer model's supplied base texture until a compatible, UV-verified J-AIR texture is available.

The Q400 ANA Wings, 787-8 Japan Airlines, and 787-9 ANA liveries are adapted from [FlightGear's AI aircraft library](https://gitlab.com/flightgear/fgdata/-/tree/d96d5702c3bdeab4befb57b07079c3b4fad2dcce/AI/Aircraft). The adaptation projects the original markings onto the viewer models using the [FGMEMBERS Q400 paintkit](https://github.com/FGMEMBERS/Q400/blob/ccf6336558a19e18b60e916ad1eb0f2fb2faa26f/Models/Q400_Paintkit.png) and the [FGMEMBERS 787 blank texture](https://github.com/FGMEMBERS/787-9/blob/f58fce9fa08517f2fb1c19fc39bbb11773d4473c/Models/Liveries/Blank.png). The adapted textures are distributed under [GPL-2.0](./GPL-2.0.txt). Rebuild them from the repository root with `node scripts/reproject-aircraft-liveries.mjs`.
