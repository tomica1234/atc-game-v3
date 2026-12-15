# Aircraft livery corrections

- All entries are selectable; validation failures are reported rather than concealed.
- Chromium audit 49502289440, shard 0, found 58 failed livery applications out of 69 model/livery checks, largely due to slot matching. Observed slots: A318 image1; A343 House_png_001…004; B736 _37-600_png_001; B752 FIN_png_001; B773 paint1_png and paint1_png_001; CRJ7 CRJ700-Blank_png_001/002.
- Apply a source atlas to all matching material slots, preserving their individual UV transforms. Do not apply a mismatched aspect-ratio atlas automatically.
- Replaced projected ANA Flying Honu Lani, Kai, La with Pilot2938's FlightGear livery PNGs, whose XML names identify each scheme. Replaced ANA 737-700 and JAL A350 with naviat texture candidates; ANA A320 with Bombbird A320-family texture candidate. Restored Air Canada 787-8 with Pilot2938's explicit ACA PNG.
- Actual UV compatibility and appearance still require the new audit and visual review. Government and other unavailable schemes remain explicitly approximate, not verified.
