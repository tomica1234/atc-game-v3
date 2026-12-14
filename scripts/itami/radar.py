"""Make an ODbL overview of Osaka's coastline, rivers and stations for the game.
Run from the repository root using the Kansai .osm.pbf used for airport.py.
"""

import json
import sys
from pathlib import Path

import osmium as osm
from airport import c, project, s
from shapely.geometry import LineString, MultiLineString, box
from shapely.ops import linemerge

STATIONS = {
    "大阪",
    "三ノ宮",
    "伊丹",
    "豊中",
    "千里中央",
    "新大阪",
    "京橋",
    "天王寺",
    "西宮",
    "尼崎",
    "鶴橋",
    "堺",
    "枚方市",
    "東花園",
    "八尾",
    "茨木",
}
extent = box(-33500, -32000, 15000, 33000)


def extract(source):
    stations = {}
    nodes = osm.FileProcessor(source, osm.osm.NODE).with_filter(
        osm.filter.KeyFilter("railway")
    )
    for n in nodes:
        if n.tags.get("railway") != "station":
            continue
        name = n.tags.get("name")
        if (
            name in STATIONS
            and 34.5 < n.location.lat < 34.95
            and 135.1 < n.location.lon < 135.75
        ):
            stations.setdefault(name, project(n.location.lon, n.location.lat))
    lines = {"coast": [], "river": []}
    ways = (
        osm.FileProcessor(source)
        .with_locations()
        .with_filter(osm.filter.EntityFilter(osm.osm.WAY))
        .with_filter(osm.filter.KeyFilter("natural", "waterway"))
    )
    for w in ways:
        shore = w.tags.get("natural") == "coastline"
        if not shore and w.tags.get("waterway") != "river":
            continue
        if len(w.nodes) < 2:
            continue
        loc = w.nodes[0].location
        if not loc.valid() or not (34.3 < loc.lat < 35.2 and 134.85 < loc.lon < 136.1):
            continue
        path = [project(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(path) < 2:
            continue
        segment = LineString(path).intersection(extent)
        if segment.is_empty:
            continue
        for p in getattr(segment, "geoms", [segment]):
            if p.geom_type == "LineString" and p.length > 1:
                lines["coast" if shore else "river"].append(p)
    data = {"axis": [round(c, 7), round(s, 7)], "places": stations}
    for key, paths in lines.items():
        merged = linemerge(MultiLineString(paths))
        data[key] = [
            [[round(x), round(z)] for x, z in path.simplify(46).coords]
            for path in getattr(merged, "geoms", [merged])
            if path.length > 560
        ]
    return data


if __name__ == "__main__":
    data = extract(sys.argv[1])
    out = Path("public/itm/radar.json")
    out.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    print(
        data["axis"],
        data["places"],
        len(data["river"]),
        len(data["coast"]),
        out.stat().st_size,
    )
