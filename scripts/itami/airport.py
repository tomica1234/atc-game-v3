"""Rebuild the two ODbL data files, not needed to play or build the game.

Run from repository root with Python 3.12 and osmium, shapely and pyproj.
Input: Geofabrik Kansai OpenStreetMap extract. For development the filtered
features can be cached in a local JSONL file outside the source tree.
"""

import json
import math
import sys
from pathlib import Path

import osmium as osm
from pyproj import Transformer
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union


def read_osm(path):
    nodes = osm.FileProcessor(path, osm.osm.NODE).with_filter(
        osm.filter.KeyFilter("aeroway")
    )
    for n in nodes:
        if 34.767 < n.location.lat < 34.8 and 135.42 < n.location.lon < 135.458:
            yield n.id, dict(n.tags), [[n.location.lon, n.location.lat]]
    ways = (
        osm.FileProcessor(path)
        .with_locations()
        .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
        .with_filter(osm.filter.KeyFilter("railway", "building", "aeroway", "highway"))
    )
    for w in ways:
        if len(w.nodes) < 2:
            continue
        loc = w.nodes[0].location
        if loc.valid() and 34.752 < loc.lat < 34.819 and 135.404 < loc.lon < 135.482:
            yield (
                w.id,
                dict(w.tags),
                [[n.lon, n.lat] for n in w.nodes if n.location.valid()],
            )


# UTM 53N. Origin at RWY 32L. First axis toward 14R, second toward the terminal.
transform = Transformer.from_crs(4326, 32653, always_xy=True).transform
x0, y0 = transform(135.451887, 34.772184)
ex, ny = transform(135.4279054, 34.7919837)
sx, sy = transform(135.4526895, 34.7715243)
angle = math.atan2(ny - sy, ex - sx)
c, s = math.cos(angle), math.sin(angle)


def project(lon, lat):
    x, y = transform(lon, lat)
    x -= x0
    y -= y0
    return round((x * c + y * s) * 1.00038, 1), round((x * s - y * c) * 1.00038, 1)


def edge_markings(taxi, apron):
    """Inferred shoulders, not survey data. Dissolve all junctions BEFORE
    insetting the edge, to avoid running yellow bars across a taxi route.
    Half widths mirror the pavement strips in src/tower/apron.ts.
    """
    paved = []
    bounded = []
    for ref, path in taxi:
        width = 17 if ref.startswith(("R", "S")) else 26 if ref in ("A1", "A2") else 24
        # Round caps seal the sub-centimetre wedges between separately
        # surveyed paths. Keep paint only on the actual rendered pavement.
        path = LineString(path)
        paved.append(path.buffer(width / 2))
        bounded.append(path.buffer(width / 2, cap_style="flat"))
    paved.extend(Polygon(p).buffer(0) for p in apron)
    runway = [box(0, -30, 3000, 30), box(1485, 285.5, 3313, 330.5)]
    surface = unary_union(paved + runway)
    keep_clear = unary_union([*runway, *(Polygon(p).buffer(0) for p in apron)]).buffer(
        2
    )
    outside = (
        surface.buffer(-0.61)
        .boundary.difference(keep_clear)
        .intersection(unary_union(bounded))
    )
    lines = []
    for part in getattr(outside, "geoms", [outside]):
        if part.length < 7:
            continue
        lines.append(
            [(round(x, 2), round(y, 2)) for x, y in part.simplify(0.13).coords]
        )
    return lines


def write(raw):
    data = {
        k: []
        for k in ["apron", "terminal", "bridge", "taxi", "parking", "hold", "rail"]
    }
    blocks = []
    for i, t, pts in raw:
        if not pts:
            continue
        k = t.get("aeroway")
        ref = t.get("ref", "")
        x, z = project(*pts[0])
        if k and -400 < x < 3650 and -150 < z < 1120:
            p = [project(*xy) for xy in pts]
            if k in ("apron", "terminal"):
                data[k].append(p)
            elif k == "holding_position":
                data["hold"].append(p)
            elif k == "jet_bridge":
                data["bridge"].append(p)
            elif k == "taxiway" and len(p) > 1:
                data["taxi"].append([ref, p])
            elif k == "parking_position" and len(p) > 1:
                data["parking"].append([ref, p])
            continue
        if (
            t.get("railway") == "monorail"
            and -600 < x < 4300
            and 500 < z < 2300
            and len(pts) >= 2
        ):
            data["rail"].append(
                list(LineString([project(*a) for a in pts]).simplify(1.2).coords)
            )
        if "building" not in t or t["building"] == "roof" or len(pts) < 4:
            continue
        if x < -2000 or x > 5500 or z < -2400 or z > 2950:
            continue
        if (x > -220 and x < 3540 and -100 < z < 465) or (
            1490 < x < 3250 and 465 < z < 810
        ):
            continue
        poly = Polygon([project(*xy) for xy in pts])
        area = poly.area
        dist = max(0, abs(x - 1575) - 1750, abs(z - 330) - 500)
        if area < 60 + dist * 0.4 and (dist > 610 or i % 4):
            continue
        if area < 45 or (area < 1350 and dist > 1200 and i % 3):
            continue
        box = poly.minimum_rotated_rectangle
        if not box.area:
            continue
        (a, b), (d, e), (f, g) = list(box.exterior.coords)[:3]
        w, h = math.hypot(a - d, b - e), math.hypot(f - d, g - e)
        if w < 3 or h < 3 or w > 400 or h > 400:
            continue
        height = 8 + i % 4 if area < 300 else 10 + i % 11
        try:
            height = float(
                t.get("height", float(t.get("building:levels", height / 3.3)) * 3.3)
            )
        except ValueError:
            pass
        blocks.append(
            [
                round((a + f) / 2),
                round((b + g) / 2),
                round(w),
                round(h),
                round(min(125, max(4, height))),
                round(math.degrees(math.atan2(e - b, d - a))),
            ]
        )
    data["edges"] = edge_markings(data["taxi"], data["apron"])
    dest = Path("public/itm")
    for name, obj in [("airport", data), ("city", blocks)]:
        (dest / (name + ".json")).write_text(json.dumps(obj, separators=(",", ":")))
    print({k: len(v) for k, v in data.items()}, "buildings", len(blocks))


if __name__ == "__main__":
    source = sys.argv[1]
    if source.endswith(".jsonl"):
        with Path(source).open() as stream:
            write(map(json.loads, stream))
    else:
        write(read_osm(source))
