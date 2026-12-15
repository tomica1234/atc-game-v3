"""Rebuild the surrounding streets from Japanese municipal 3D Tiles releases.

From the repo root, use Python 3.12 with DracoPy, numpy, pyproj, requests and shapely.
The argument is a tile cache directory, outside the site. Only the resulting
urban.bin and skyline.bin (untextured meshes) ship. See public/itm/SOURCES.md for attribution.
"""

import gzip
import json
import math
import argparse
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from struct import pack, unpack
from threading import local

import DracoPy
import numpy as np
import requests
from config import Projection, load_config
from requests.adapters import HTTPAdapter
from shapely.geometry import Polygon, box

def leaves(node, bounds, projection):
    if node.get("children"):
        for sub in node["children"]:
            yield from leaves(sub, bounds, projection)
        return
    if not node.get("content"):
        return
    l, b, r, t = [math.degrees(a) for a in node["boundingVolume"]["region"][:4]]
    area = Polygon(
        [projection.metric(*projection.utm.transform(x, y)) for x, y in [(l, b), (l, t), (r, t), (r, b)]]
    )
    if area.intersects(bounds):
        yield node["content"]["uri"]


clients = local()


def fetch(uri, interval=None):
    if not hasattr(clients, "session"):
        session = requests.Session()
        session.headers["Accept-Encoding"] = "identity"
        session.mount("https://", HTTPAdapter(max_retries=3))
        clients.session = session
    headers = {"Range": interval} if interval else {}
    response = clients.session.get(uri, headers=headers, timeout=75)
    response.raise_for_status()
    return response.content


def obtain(cache, source, uri, sources):
    name = source + (".json" if uri == "tileset.json" else "_" + uri.replace("/", "-"))
    file = cache / name
    if file.exists():
        return file
    url = sources[source] + uri
    # Osaka B3DMs include large feature tables. Read just the geometry segment
    # when byte ranges are available. Both complete B3DM and raw GLB are accepted.
    if uri.endswith(".b3dm"):
        data = fetch(url, "bytes=0-27")
        if len(data) == 28 and data.startswith(b"b3dm"):
            offset = 28 + sum(unpack("<4I", data[12:28]))
            data = fetch(url, f"bytes={offset}-")
    else:
        data = fetch(url)
    if uri.endswith(".json"):
        json.loads(data)
    elif data[:4] not in [b"glTF", b"b3dm"] or len(data) < unpack("<I", data[8:12])[0]:
        raise ValueError(f"Invalid tile at {url}")
    file.write_bytes(data)
    return file


def building_meshes(file, projection):
    data = file.read_bytes()
    # Toyonaka publishes B3DM with CESIUM_RTC, Ikeda uses translated glTF nodes.
    if data[:4] == b"b3dm":
        data = data[28 + sum(unpack("<4I", data[12:28])) :]
    n = unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + n])
    binary = memoryview(data)[28 + n :]
    meshes = defaultdict(list)
    for p in gltf["meshes"][0]["primitives"]:
        draco = p["extensions"]["KHR_draco_mesh_compression"]
        v = gltf["bufferViews"][draco["bufferView"]]
        offset = v.get("byteOffset", 0)
        mesh = DracoPy.decode(bytes(binary[offset : offset + v["byteLength"]]))
        a = draco["attributes"]
        feat = a.get("_BATCHID", a.get("_FEATURE_ID_0"))
        ids = next(
            attr["data"] for attr in mesh.attributes if attr["unique_id"] == feat
        ).reshape(-1)

        def ecef(p):
            return p[:, [0, 2, 1]] * np.array([1, -1, 1])

        rtc = gltf.get("extensions", {}).get("CESIUM_RTC")
        positions = (
            ecef(mesh.points) + rtc["center"]
            if rtc
            else ecef(mesh.points + gltf["nodes"][0]["translation"])
        )
        e, n, h = projection.ecef.transform(*positions.T)
        x, z = projection.metric(e, n)
        pts = np.stack([x, h, z], axis=1)
        keys = ids[mesh.faces[:, 0]]
        order = keys.argsort(kind="stable")
        for batch in np.split(order, np.nonzero(np.diff(keys[order]))[0] + 1):
            if len(batch):
                meshes[int(keys[batch[0]])].append(pts[mesh.faces[batch]])
    for groups in meshes.values():
        yield np.concatenate(groups)


def pack_scene(paths, projection, packing, approach=False):
    # Use half-metre quantisation and wider sectors for the distant skyline.
    origin_x, origin_z, precision, cell = packing
    sectors = defaultdict(list)
    count = 0
    for path in paths:
        for faces in building_meshes(path, projection):
            q = faces.reshape(-1, 3)
            lo, hi = q.min(axis=0), q.max(axis=0)
            x, _, z = (lo + hi) / 2
            w, h, d = hi - lo
            if approach:
                if not (-16000 < x < -1750 and -4400 < z < 3400 and 6 < h < 350):
                    continue
                if h < 24 and (w * d < 1750 or h < 13):
                    continue
                coarse = h < 54
            else:
                # Skip the bespoke airside structures. Keep the airport environment level.
                if -205 < x < 3480 and -105 < z < (262 if x < 1230 else 468):
                    continue
                if 1440 < x < 3290 and 455 < z < 855:
                    continue
                if not (-1750 < x < 4490 and -1480 < z < 2450 and 2.8 < h < 150):
                    continue
                dist = max(0, abs(x - 1570) - 1650, abs(z - 275) - 480)
                if w * d < 61 + dist * 0.23 and h < 15:
                    continue
                coarse = h < 14 and w * d < 210 + dist * 0.42
            faces = faces.copy()
            faces[:, :, 1] -= lo[1]
            # Ground faces are never visible. Retain stepped walls and sloping roofs.
            faces = faces[faces[:, :, 1].max(axis=1) > 0.12]
            if not len(faces):
                continue
            tile = (int(x // cell), int(z // cell), int(coarse))
            pos = faces.reshape(-1, 3)
            pos[:, 0] -= origin_x
            pos[:, 2] -= origin_z
            rounded = np.round(pos * precision)
            if np.max(np.abs(rounded)) >= 32767:
                raise ValueError("Position out of range")
            record = pack("<I2h2H", len(faces), round(x), round(z), round(w), round(d))
            sectors[tile].append(record + rounded.astype("<i2").tobytes())
            count += 1
    output = bytearray(pack("<2I", 2 if approach else 1, len(sectors)))
    for (x, z, detail), items in sorted(sectors.items()):
        output.extend(pack("<II", len(items), detail))
        output.extend(b"".join(items))
    print(count, "buildings,", len(output), "bytes before compression")
    return gzip.compress(bytes(output), compresslevel=8, mtime=0)


def download(cache, selected, bounds, projection, sources):
    cache.mkdir(parents=True, exist_ok=True)
    tiles = []
    with ThreadPoolExecutor(3) as pool:
        for source in selected:
            tree = json.loads(obtain(cache, source, "tileset.json", sources).read_text())
            jobs = [
                pool.submit(obtain, cache, source, u, sources)
                for u in leaves(tree["root"], bounds, projection)
            ]
            tiles.extend(f.result() for f in jobs)
    return tiles


def main(cache, config):
    projection = Projection(config)
    sources = config["plateauSources"]
    root = Path("public") / config["assetDirectory"]
    root.mkdir(parents=True, exist_ok=True)
    for name, prefix, approach in [
        ("urban.bin", "urban", False), ("skyline.bin", "skyline", True)
    ]:
        paths = download(cache, config[prefix + "Sources"],
                         box(*config[prefix + "Bounds"]), projection, sources)
        root.joinpath(name).write_bytes(
            pack_scene(paths, projection, config[prefix + "Packing"], approach)
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("cache", type=Path)
    args = parser.parse_args()
    main(args.cache, load_config(args.config))
