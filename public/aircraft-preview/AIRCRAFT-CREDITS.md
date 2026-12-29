# Aircraft model credits

The tower and aircraft viewer share these FlightGear-derived models:

| Game aircraft | Model file | Source |
| --- | --- | --- |
| Boeing 737-800 (B738) | `models/b738.glb` | [Boeing 737-800](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/b738.glb) |
| Boeing 787-8 (B788) | `models/b788.glb` | [Boeing 787-8](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/b788.glb) |
| Boeing 777-300ER (B77W) | `models/ac_b77w-421528fd.glb` | [Skytrails / FlightGear 777-300ER](https://github.com/stagworksde/skytrails-aircraft-models/tree/v0.2.0/sources/fgdata/777) |
| Embraer E170 | `models/e170.glb` | [Embraer E170](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/e170.glb) |
| Bombardier Dash 8 Q400 (DH8D) | `models/q400.glb` | [Dash 8 Q400](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/models/q400.glb) |

The models are from [Flightradar24/fr24-3d-models](https://github.com/Flightradar24/fr24-3d-models), which credits FlightGear and FGMEMBERS. That repository states these aircraft models are licensed under [GNU GPL version 2](https://github.com/Flightradar24/fr24-3d-models/blob/dd53267690c6a4ecbb290a3acf0284333a5d68a9/LICENSE). The full license is included in [GPL-2.0.txt](./GPL-2.0.txt). The tower adjusts the scale and position at runtime and batches compatible parts for rendering.

## Additional aircraft viewer liveries

The Boeing 777-300ER textures in `liveries/b77w/` are unchanged PNGs from the [FlightGear 777 texture library](https://gitlab.com/flightgear/fgdata/-/tree/d96d5702c3bdeab4befb57b07079c3b4fad2dcce/AI/Aircraft/777/Textures), distributed under [GPL-2.0](./GPL-2.0.txt). They use the same FlightGear texture layout as the [Skytrails 777-300ER model](https://github.com/stagworksde/skytrails-aircraft-models/blob/v0.2.0/sources/fgdata/777/AUTHORS.md). The original file path, pinned revision, and local file path are recorded for each paint in [catalog.json](./catalog.json).

Additional textures are loaded from the pinned source revisions in the catalog. They come from [Bombbird2001/A320Family](https://github.com/Bombbird2001/A320Family), [FGMEMBERS/787](https://github.com/FGMEMBERS/787), [YV3399/737-800YV](https://github.com/YV3399/737-800YV), [naviat-dev/FG-Liveries](https://github.com/naviat-dev/FG-Liveries), and [Pilot2938/Pilot2938-FG-liveries](https://github.com/Pilot2938/Pilot2938-FG-liveries). Airline names and marks identify the aircraft liveries.

The game now applies these same UV-matched textures from the viewer to each scheduled aircraft: ANA and JAL on the B737-800, ANA and JAL on the B787-8, ANA Wings on the Q400, and J-AIR on the E170. The B737-800 ANA/JAL textures are bundled unchanged from their pinned source revisions. The B787-8 uses a B788-specific texture of ANA's current standard paint and its adapted JAL paint. The Q400 ANA Wings and E170 J-AIR textures are the adaptations described below. The viewer catalog points to these local files so it no longer needs to fetch these paints at runtime.

The E170 J-AIR texture is adapted to the FlightGear E170 paintkit atlas. It uses the blank E170 paintkit from the pinned [FGMEMBERS E-jet-family](https://github.com/FGMEMBERS/E-jet-family/tree/45be9f83c479c5df6a03b117513aae740ffe9cc3/Models), the J-AIR wordmark from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:J-AIR_logo_2011.svg) (public-domain text logo), and the JAL tail mark isolated from the bundled [B737-800 JAL texture](https://github.com/YV3399/737-800YV/blob/2bc7d18907d4b9037d6e2eb38df6e1ab6e217abe/Models/Liveries-800/JAL.png). Rebuild it from the repository root with `node scripts/create-e170-jair-livery.mjs`.

The Q400 ANA Wings and 787-8 Japan Airlines liveries are adapted from [FlightGear's AI aircraft library](https://gitlab.com/flightgear/fgdata/-/tree/d96d5702c3bdeab4befb57b07079c3b4fad2dcce/AI/Aircraft). The adaptation projects the original markings onto the viewer models using the [FGMEMBERS Q400 paintkit](https://github.com/FGMEMBERS/Q400/blob/ccf6336558a19e18b60e916ad1eb0f2fb2faa26f/Models/Q400_Paintkit.png) and the [FGMEMBERS 787 blank texture](https://github.com/FGMEMBERS/787-9/blob/f58fce9fa08517f2fb1c19fc39bbb11773d4473c/Models/Liveries/Blank.png). The B787-8 ANA standard texture projects the current ANA B787-9 paint onto B788 fuselage and tail surfaces, then restores the B788 model's own windows. The viewer and game hide B788's bright window-light layer so its dark painted windows remain visible. The adapted textures are distributed under [GPL-2.0](./GPL-2.0.txt). Rebuild the base adaptations with `node scripts/reproject-aircraft-liveries.mjs`, then restore the B788 windows with `node scripts/repair-b788-window-textures.mjs`.

The J-AIR E170 texture is adapted from the pinned GPL E170 paintkit and the bundled GPL B737-800 JAL texture. Its J-AIR wordmark is from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:J-AIR_logo_2011.svg), marked public domain as a text logo. The resulting livery texture is distributed under [GPL-2.0](./GPL-2.0.txt).
