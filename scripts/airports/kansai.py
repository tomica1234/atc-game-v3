"""Build Kansai geometry and photo atlases from OSM XML and GSI seamlessphoto.
Run from project root with python scripts/airports/kansai.py /path/to/rjbb.osm.
See public/kix/SOURCES.md for source URLs, coordinates and licences.
"""
import concurrent.futures
import json
from pathlib import Path
import struct
import sys
import urllib.request
import xml.etree.ElementTree as et

out = Path("public/kix")
root = et.parse(sys.argv[1])
nodes = {n.get("id"): (float(n.get("lon")), float(n.get("lat"))) for n in root.findall("node")}


def xy(pt):
    lon, lat = pt
    x = (lon - 135.2061511) * 91900
    y = (lat - 34.4285336) * 110930
    return [round(.7769*x+.6296*y, 1), round(.6296*x-.7769*y, 1)]


def tags(item):
    return {i.get("k"): i.get("v") for i in item.findall("tag")}


data = dict(islands=[], taxi=[], terminal=[], apron=[], parking=[], rail=[], roads=[], buildings=[], gates={})
for w in root.findall("way"):
    t = tags(w)
    p = [xy(nodes[n.get("ref")]) for n in w.findall("nd")]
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
        data["buildings"].append([float(t.get("building:levels", 3))*4, p[:-1]])
    elif t.get("highway") in ("service", "motorway", "motorway_link", "trunk", "primary", "unclassified", "secondary"):
        data["roads"].append([4 if t["highway"] == "service" else 9, p])

for n in root.findall("node"):
    t = tags(n)
    ref = t.get("ref", "")
    if ref.isdigit() and 10 <= int(ref) <= 32 and t.get("aeroway") in ("parking_position", "gate"):
        x, z = xy(nodes[n.get("id")])
        if 1790 < z < 1800:
            data["gates"][ref] = [x, z]
assert len(data["gates"]) == 23
Path("src/content/airports/rjbb-gates.json").write_text(json.dumps(data["gates"], indent=2)+"\n")
(out / "airport.json").write_text(json.dumps(data, separators=(",", ":"))+"\n")


def tile(args):
    z, x, y = args
    url = f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"
    try:
        with urllib.request.urlopen(url, timeout=15) as response:
            return response.read()
    except OSError as e:
        print(x, y, e)
        return b""


for zoom, x, y, width, height in [(16, 57380, 26078, 13, 12), (12, 3583, 1627, 8, 7)]:
    with concurrent.futures.ThreadPoolExecutor(4) as pool, (out / f"photo{zoom}.bin").open("wb") as f:
        f.write(struct.pack("<5I", zoom, x, y, width, height))
        for blob in pool.map(tile, ((zoom, x+i, y+j) for j in range(height) for i in range(width))):
            f.write(struct.pack("<I", len(blob)))
            f.write(blob)
