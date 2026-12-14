"""Rebuild the surrounding streets from Japanese municipal 3D Tiles releases.

From the repo root, use Python 3.12 with DracoPy, numpy, pyproj, requests and shapely.
The argument is a tile cache directory, outside the site. Only the resulting
urban.bin and skyline.bin (untextured meshes) ship. See public/itm/SOURCES.md for attribution.
"""

import gzip
import json
import math
import sys
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from struct import pack, unpack
from threading import local

import DracoPy
import numpy as np
import requests
from pyproj import Transformer
from requests.adapters import HTTPAdapter
from shapely.geometry import Polygon, box

# Release-specific IDs in https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets
RELEASES = {
    "27203_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/90/27852c-1cdc-4fc3-9dd7-970a1ec256d6/27203_toyonaka-shi_city_2020_citygml_7_op_bldg_3dtiles_lod2_no_texture/",
    "27204_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/80/1d6e63-678e-40b2-b34b-2b1e6fe3f7f4/27204_ikeda-shi_city_2025_citygml_1_op_bldg_3dtiles_lod2_no_texture/",
}
OSAKA = {
    "27102_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/0a/e022cb-aa2e-46ff-9cdb-40ba8fe9080b/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27102_miyakojima-ku_lod2_no_texture/",
    "27114_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/6d/56eabf-b0ee-4774-a92a-16e3ddb418e2/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27114_higashiyodogawa-ku_lod2_no_texture/",
    "27118_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/35/638788-b5ed-4c60-9d0c-3098adea6318/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27118_joto-ku_lod2_no_texture/",
    "27123_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/78/81f873-7832-44f0-8afb-98a22cfa99df/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27123_yodogawa-ku_lod2_no_texture/",
    "27127_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/40/e1dacb-f310-4e2b-84f0-b68ce6d43899/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27127_kita-ku_lod2_no_texture/",
    "27128_bldg_lod2_no_texture": "https://assets.cms.plateau.reearth.io/assets/ad/fc63fd-5c85-4032-92a5-a3d9d521f2cb/27100_osaka-shi_city_2025_citygml_1_op_bldg_3dtiles_27128_chuo-ku_lod2_no_texture/",
}
UTM = Transformer.from_crs(4326, 32653, always_xy=True)
ECEF = Transformer.from_crs(4978, 32653, always_xy=True)
x0, y0 = UTM.transform(135.451887, 34.772184)
ex, ny = UTM.transform(135.4279054, 34.7919837)
sx, sy = UTM.transform(135.4526895, 34.7715243)
bearing = math.atan2(ny - sy, ex - sx)
c, s = math.cos(bearing), math.sin(bearing)


def project(e, n):
    x, z = e - x0, n - y0
    return (x * c + z * s) * 1.00038, (x * s - z * c) * 1.00038


def leaves(node, bounds):
    if node.get("children"):
        for sub in node["children"]:
            yield from leaves(sub, bounds)
        return
    if not node.get("content"):
        return
    l, b, r, t = [math.degrees(a) for a in node["boundingVolume"]["region"][:4]]
    area = Polygon(
        [project(*UTM.transform(x, y)) for x, y in [(l, b), (l, t), (r, t), (r, b)]]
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


def obtain(cache, source, uri):
    name = source + (".json" if uri == "tileset.json" else "_" + uri.replace("/", "-"))
    file = cache / name
    if file.exists():
        return file
    url = (RELEASES | OSAKA)[source] + uri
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


def building_meshes(file):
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
        e, n, h = ECEF.transform(*positions.T)
        x, z = project(e, n)
        pts = np.stack([x, h, z], axis=1)
        keys = ids[mesh.faces[:, 0]]
        order = keys.argsort(kind="stable")
        for batch in np.split(order, np.nonzero(np.diff(keys[order]))[0] + 1):
            if len(batch):
                meshes[int(keys[batch[0]])].append(pts[mesh.faces[batch]])
    for groups in meshes.values():
        yield np.concatenate(groups)


def pack_scene(paths, approach=False):
    # Use half-metre quantisation and wider sectors for the distant skyline.
    origin_x, origin_z, precision, cell = (
        (-8000, 0, 2, 1520) if approach else (1600, 500, 8, 650)
    )
    sectors = defaultdict(list)
    count = 0
    for path in paths:
        for faces in building_meshes(path):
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


def download(cache, sources, bounds):
    cache.mkdir(parents=True, exist_ok=True)
    tiles = []
    with ThreadPoolExecutor(3) as pool:
        for source in sources:
            tree = json.loads(obtain(cache, source, "tileset.json").read_text())
            jobs = [
                pool.submit(obtain, cache, source, u)
                for u in leaves(tree["root"], bounds)
            ]
            tiles.extend(f.result() for f in jobs)
    return tiles


def main(cache):
    tiles = download(cache, RELEASES, box(-1800, -1500, 4550, 2500))
    root = Path("public/itm")
    root.mkdir(parents=True, exist_ok=True)
    root.joinpath("urban.bin").write_bytes(pack_scene(tiles))
    approach = download(
        cache, [*OSAKA, "27203_bldg_lod2_no_texture"], box(-16000, -4400, -1480, 3400)
    )
    root.joinpath("skyline.bin").write_bytes(pack_scene(approach, approach=True))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
