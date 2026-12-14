"""Compute approximate groves for Itami from OSM and statistical GSI land cover.

No images are written. Each 8 x 8 cell produces at most one small numeric
record. The estimates are scenery, not an inventory of individual trees.
Run from the repository root after terrain.py and airport.py.
"""

import json
import math
import random
import sys
from io import BytesIO
from pathlib import Path
from struct import pack, unpack

import numpy as np
import osmium as osm
from airport import project
from PIL import Image
from shapely import contains_xy, prepare
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

BASE = Path("public/itm")


def features(path):
    def near(loc):
        return loc.valid() and 34.737 < loc.lat < 34.833 and 135.393 < loc.lon < 135.492

    nodes = osm.FileProcessor(path, osm.osm.NODE).with_filter(
        osm.filter.KeyFilter("natural")
    )
    for n in nodes:
        if n.tags.get("natural") == "tree" and near(n.location):
            yield n.id, dict(n.tags), [[n.location.lon, n.location.lat]]
    ways = (
        osm.FileProcessor(path)
        .with_locations()
        .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
        .with_filter(osm.filter.KeyFilter("natural", "landuse", "leisure", "landcover"))
    )
    for w in ways:
        if len(w.nodes) > 1 and near(w.nodes[0].location):
            yield (
                w.id,
                dict(w.tags),
                [[n.lon, n.lat] for n in w.nodes if n.location.valid()],
            )


def groves(source):
    areas, points = [], []
    for _, t, p in source:
        kind = t.get("natural")
        if not p:
            continue
        if kind == "tree":
            points.append(project(*p[0]))
        elif kind == "tree_row" and len(p) > 1:
            line = LineString([project(*v) for v in p])
            for n in range(0, int(line.length), 8):
                points.append(line.interpolate(n).coords[0])
        elif len(p) > 3 and (
            kind == "wood"
            or t.get("landuse") == "forest"
            or t.get("leisure") in ("park", "garden")
            or t.get("landcover") in ("trees", "wood")
        ):
            areas.append(Polygon([project(*v) for v in p]).buffer(0))
    return unary_union(areas), points


def land_cover():
    # Quantitative RGB and texture statistics distinguish dense canopies from
    # mown grass and roofs. Process one tile at a time without creating a mosaic.
    with (BASE / "detail.bin").open("rb") as stream:
        z, tx, ty, count = unpack("<4I", stream.read(16))
        for j in range(ty, ty + count):
            for i in range(tx, tx + count):
                length = unpack("<I", stream.read(4))[0]
                tile = Image.open(BytesIO(stream.read(length)))
                rgb = np.asarray(tile, dtype=np.float32).reshape(32, 8, 32, 8, 3)
                r, g, b = rgb.mean(axis=(1, 3)).transpose(2, 0, 1)
                dev = rgb[:, :, :, :, 1].std(axis=(1, 3))
                green = (g > r + 1) & (g > b + 6) & (g < 125) & (dev > 7)
                for v, u in zip(*green.nonzero()):
                    lon = (i + (u + 0.5) / 32) / 2**z * 360 - 180
                    lat = math.degrees(
                        math.atan(
                            math.sinh(math.pi * (1 - 2 * (j + (v + 0.5) / 32) / 2**z))
                        )
                    )
                    x, y = project(lon, lat)
                    canopy = g[v, u] < 108 and g[v, u] > r[v, u] + 6 and dev[v, u] > 11
                    yield x, y, canopy


def write(source):
    parks, points = groves(source)
    field = json.loads((BASE / "airport.json").read_text())
    streets = json.loads((BASE / "streets.json").read_text())
    # Exclude all movement areas, approach light arrays and the Senri river.
    clear = [
        box(-158, -111, 3165, 268),
        box(935, 183, 3508, 488),
        box(1240, 390, 3340, 885),
        box(-235, -139, -130, 144),
        box(-362, -68, 0, 68),
        LineString(streets["river"]).buffer(19),
        box(-421, -105, -342, -10),
    ]
    clear.extend(LineString(p).buffer(25) for _, p in field["taxi"])
    clear.extend(Polygon(p).buffer(9) for p in field["apron"])
    clear.extend(LineString(p).buffer(6) for p in field["rail"])
    clear.extend(
        LineString(p).buffer(w / 2 + 1, quad_segs=2) for w, _, p in streets["road"]
    )
    restricted = unary_union(clear)
    prepare(restricted)
    prepare(parks)
    trees = {}
    rng = random.Random(738)

    def add(x, y, mapped):
        if not -1150 < x < 4210 or not -1200 < y < 1620:
            return
        x, y = round(x), round(y)
        if contains_xy(restricted, x, y):
            return
        key = (x // 6, y // 6)
        if key in trees:
            return
        h = rng.uniform(5, 12.2) if mapped else rng.uniform(4.2, 9.2)
        if -210 < x < 3500 and -230 < y < 964:
            h = min(h, 7.3)
        trees[key] = (x, y, round(10 * h), rng.randrange(256))

    for x, y in points:
        add(x, y, True)
    for x, y, canopy in land_cover():
        if (
            not -1152 < x < 4212
            or not -1202 < y < 1622
            or contains_xy(restricted, x, y)
        ):
            continue
        park = contains_xy(parks, x, y)
        if park or (
            canopy
            and rng.random() < (0.78 if -550 < x < 3700 and -550 < y < 1300 else 0.36)
        ):
            add(x + rng.uniform(-1.3, 1.3), y + rng.uniform(-1.3, 1.3), park)
    print(len(trees), "tree placements")
    with (BASE / "trees.bin").open("wb") as stream:
        for t in trees.values():
            stream.write(pack("<hhBB", *t))


if __name__ == "__main__":
    source = sys.argv[1]
    if source.endswith(".jsonl"):
        with Path(source).open() as stream:
            write(map(json.loads, stream))
    else:
        write(features(source))
