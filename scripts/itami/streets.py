"""Small road and river network for the Itami approach. Derived from OSM.
Run from the repo root with the same Kansai extract as airport.py.
"""

import json
import sys
from collections import defaultdict
from pathlib import Path

import osmium as osm
from airport import project
from shapely.geometry import LineString, MultiLineString, Polygon, box
from shapely.ops import linemerge, unary_union

dest = Path("public/itm")
extent = box(-2910, -1610, 4150, 1930)
close = box(-1910, -870, 3660, 1340)
airside = unary_union(
    [box(-159, -113, 3150, 253), box(936, 186, 3500, 480), box(1375, 431, 3380, 870)]
)
widths = {
    "motorway": 12,
    "trunk": 11,
    "primary": 10,
    "secondary": 9,
    "tertiary": 8,
    "residential": 5,
    "unclassified": 6,
    "service": 4,
    "motorway_link": 6,
    "trunk_link": 6,
    "primary_link": 5,
    "secondary_link": 5,
}


def features(source):
    ways = (
        osm.FileProcessor(source)
        .with_locations()
        .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
        .with_filter(osm.filter.KeyFilter("waterway", "highway", "landuse"))
    )
    for w in ways:
        if len(w.nodes) < 2:
            continue
        a = w.nodes[0].location
        if a.valid() and 34.714 < a.lat < 34.845 and 135.362 < a.lon < 135.518:
            yield (
                w.id,
                dict(w.tags),
                [[n.lon, n.lat] for n in w.nodes if n.location.valid()],
            )


def lines(geo):
    if isinstance(geo, LineString):
        if geo.length > 4:
            yield geo
    elif hasattr(geo, "geoms"):
        for sub in geo.geoms:
            yield from lines(sub)


def path(line):
    return [(round(x, 1), round(z, 1)) for x, z in line.simplify(0.55).coords]


def write(features):
    parts = defaultdict(list)
    river = []
    park = []
    for i, t, pts in features:
        if len(pts) < 2:
            continue
        kind = t.get("highway")
        if t.get("waterway") == "river" and t.get("name") == "千里川":
            curve = LineString([project(*v) for v in pts])
            river.extend(lines(curve.intersection(box(-408, -443, 420, 492))))
        if i == 234962044:
            park = path(Polygon([project(*v) for v in pts]).exterior)
        if (
            kind not in widths
            or t.get("tunnel") in ("yes", "building_passage")
            or t.get("area") == "yes"
        ):
            continue
        width = widths[kind]
        x, z = project(*pts[0])
        if x > 5200 or x < -4100 or z < -3000 or z > 3000:
            continue
        if kind == "service" and not (-1580 < x < -212 and -724 < z < 832):
            continue
        if kind == "service" and t.get("service") in ("driveway", "parking_aisle"):
            continue
        if t.get("oneway") == "yes" and width >= 8:
            width = max(6, width - 2)
        curve = (
            LineString([project(*v) for v in pts])
            .intersection(extent if width > 6 else close)
            .difference(airside)
        )
        parts[(width, 1 if t.get("bridge") == "yes" else 0)].extend(lines(curve))
    road = []
    for (width, elevated), segs in sorted(parts.items()):
        if not segs:
            continue
        for line in lines(linemerge(MultiLineString(segs))):
            if line.length >= 10:
                road.append([width, elevated, path(line)])
    route = max(lines(linemerge(MultiLineString(river))), key=lambda l: l.length)
    if route.coords[0][1] < route.coords[-1][1]:
        route = route.reverse()
    assert route.length > 1000 and park
    print(len(road), "street sections,", round(route.length), "m of the Senri river")
    (dest / "streets.json").write_text(
        json.dumps(
            {"road": road, "river": path(route), "park": park}, separators=(",", ":")
        )
    )


if __name__ == "__main__":
    source = sys.argv[1]
    if source.endswith(".jsonl"):
        with Path(source).open() as f:
            write(map(json.loads, f))
    else:
        write(features(source))
