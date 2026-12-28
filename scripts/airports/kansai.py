"""Build Kansai geometry, radar coastline and photo atlases from OSM XML, Overpass and GSI seamlessphoto.
Run from project root with python scripts/airports/kansai.py /path/to/rjbb.osm [--photos] [--radar].
See public/kix/SOURCES.md for source URLs, coordinates and licences.
"""
import concurrent.futures
import json
import math
from pathlib import Path
import struct
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as et

out = Path("public/kix")
flags = set(sys.argv[2:])
osm_path = Path(sys.argv[1])
root = et.parse(osm_path)
nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.findall("node")}


def xy(pt):
    lon, lat = pt
    x = (lon - 135.2061511) * 91900
    y = (lat - 34.4285336) * 110930
    return [round(.7769 * x + .6296 * y, 1), round(.6296 * x - .7769 * y, 1)]


def tags(item):
    return {i.get("k"): i.get("v") for i in item.findall("tag")}


data = dict(
    islands=[],
    taxi=[],
    terminal=[],
    apron=[],
    parking=[],
    rail=[],
    roads=[],
    buildings=[],
    hold=[],
    gates={},
)
for w in root.findall("way"):
    t = tags(w)
    p = [xy(nodes[n.get("ref")]) for n in w.findall("nd") if n.get("ref") in nodes]
    if len(p) < 2:
        continue
    kind = t.get("aeroway")
    if t.get("natural") == "coastline":
        data["islands"].append(p[:-1])
    elif kind in ("apron", "terminal"):
        data[kind].append(p[:-1])
    elif kind in ("parking_position", "taxiway"):
        data["taxi" if kind == "taxiway" else "parking"].append([t.get("ref", ""), p])
    elif t.get("railway") == "rail":
        data["rail"].append(p)
    elif "building" in t and p[0] == p[-1]:
        levels = float(t.get("building:levels", 3))
        height = float(t["height"].rstrip(" m")) if t.get("height", "").replace(".", "", 1).isdigit() else levels * 4
        data["buildings"].append([round(height, 1), p[:-1]])
    elif t.get("highway") in (
        "service",
        "motorway",
        "motorway_link",
        "trunk",
        "primary",
        "unclassified",
        "secondary",
    ):
        data["roads"].append([4 if t["highway"] == "service" else 9, p])

for n in root.findall("node"):
    t = tags(n)
    ref = t.get("ref", "")
    kind = t.get("aeroway")
    if kind == "holding_position" and n.get("id") in nodes:
        data["hold"].append([xy(nodes[n.get("id")])])
    if ref.isdigit() and 10 <= int(ref) <= 32 and kind in ("parking_position", "gate"):
        x, z = xy(nodes[n.get("id")])
        if 1790 < z < 1800:
            data["gates"][ref] = [x, z]
assert len(data["gates"]) == 23
Path("src/content/airports/rjbb-gates.json").write_text(
    json.dumps(data["gates"], indent=2) + "\n"
)
(out / "airport.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")


def simplify_rdp(points, epsilon):
    if len(points) <= 2:
        return points
    ax, az = points[0]
    bx, bz = points[-1]
    dx, dz = bx - ax, bz - az
    denom = math.hypot(dx, dz)
    best_d, best_i = -1.0, 0
    for i in range(1, len(points) - 1):
        px, pz = points[i]
        if denom < 1e-6:
            d = math.hypot(px - ax, pz - az)
        else:
            d = abs(dz * px - dx * pz + bx * az - bz * ax) / denom
        if d > best_d:
            best_d, best_i = d, i
    if best_d > epsilon:
        left = simplify_rdp(points[: best_i + 1], epsilon)
        right = simplify_rdp(points[best_i:], epsilon)
        return left[:-1] + right
    return [points[0], points[-1]]


def merge_chains(ways):
    by_start = {}
    used = [False] * len(ways)
    for idx, w in enumerate(ways):
        by_start.setdefault(tuple(w[0]), []).append(idx)
    merged = []
    for idx, w in enumerate(ways):
        if used[idx]:
            continue
        used[idx] = True
        chain = list(w)
        while True:
            nxt = [j for j in by_start.get(tuple(chain[-1]), []) if not used[j]]
            if not nxt:
                break
            j = nxt[0]
            used[j] = True
            chain.extend(ways[j][1:])
        merged.append(chain)
    return merged


def build_radar():
    query = """
[out:json][timeout:30];
(
  way["natural"="coastline"](34.18,134.82,34.72,135.58);
  way["waterway"="river"]["name"~"紀ノ川|大和川|淀川|男里川|樫井川|大津川"](34.18,135.05,34.72,135.58);
  node["railway"="station"]["name"~"^(りんくうタウン|泉佐野|岸和田|貝塚|尾崎|みさき公園|和歌山市|堺|羽衣|鳳|和泉府中|神戸空港|岩屋|明石)$"](34.18,134.82,34.72,135.58);
  node["place"~"^(city|town)$"]["name"~"^(洲本市|洲本|泉南市|泉南|阪南市|阪南)$"](34.18,134.82,34.72,135.58);
);
out geom;
"""
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
        headers={"User-Agent": "skyport-kix-radar-builder/1.0"},
    )
    with urllib.request.urlopen(req, timeout=35) as resp:
        raw = json.loads(resp.read().decode("utf-8"))
    coast_raw, river_raw, places = [], [], {}
    for el in raw.get("elements", []):
        t = el.get("tags", {})
        if el["type"] == "node":
            name = t.get("name", "").rstrip("市")
            if name:
                p = xy((el["lon"], el["lat"]))
                places.setdefault(name, [round(p[0], 1), round(p[1], 1)])
        elif el["type"] == "way" and len(el.get("geometry", [])) >= 2:
            pts = [[round(c[0]), round(c[1])] for c in (xy((g["lon"], g["lat"])) for g in el["geometry"])]
            if t.get("natural") == "coastline":
                coast_raw.append(pts)
            elif t.get("waterway") == "river":
                river_raw.append(pts)
    coast = []
    for chain in merge_chains(coast_raw):
        simp = simplify_rdp(chain, 38)
        length = sum(math.hypot(simp[i][0] - simp[i - 1][0], simp[i][1] - simp[i - 1][1]) for i in range(1, len(simp)))
        if length > 420:
            coast.append(simp)
    for isl in data["islands"]:
        ring = [[round(p[0]), round(p[1])] for p in (isl + [isl[0]])]
        coast.append(simplify_rdp(ring, 14))
    river = []
    for chain in merge_chains(river_raw):
        simp = simplify_rdp(chain, 42)
        length = sum(math.hypot(simp[i][0] - simp[i - 1][0], simp[i][1] - simp[i - 1][1]) for i in range(1, len(simp)))
        if length > 500:
            river.append(simp)
    radar_data = {"axis": [0.7769, 0.6296], "places": places, "coast": coast, "river": river}
    (out / "radar.json").write_text(
        json.dumps(radar_data, separators=(",", ":"), ensure_ascii=False) + "\n"
    )


if "--radar" in flags or not (out / "radar.json").exists():
    build_radar()


def tile(args):
    z, x, y = args
    url = f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"
    try:
        with urllib.request.urlopen(url, timeout=15) as response:
            return response.read()
    except OSError as e:
        print(x, y, e)
        return b""


if "--photos" in flags or not (out / "photo16.bin").exists():
    for zoom, x, y, width, height in [(16, 57380, 26078, 13, 12), (12, 3583, 1627, 8, 7)]:
        with (
            concurrent.futures.ThreadPoolExecutor(4) as pool,
            (out / f"photo{zoom}.bin").open("wb") as f,
        ):
            f.write(struct.pack("<5I", zoom, x, y, width, height))
            for blob in pool.map(
                tile, ((zoom, x + i, y + j) for j in range(height) for i in range(width))
            ):
                f.write(struct.pack("<I", len(blob)))
                f.write(blob)
