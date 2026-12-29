"""Build Fukuoka Airport (RJFF / FUK) geometry, Hakata Bay radar coastline, GSI photo atlases,
and home-screen aerial backdrops from OpenStreetMap Overpass and GSI seamlessphoto.
Run from project root with: python3 scripts/airports/fukuoka.py
See public/fuk/SOURCES.md for source URLs, coordinates and licences.
"""
import concurrent.futures
import io
import json
import math
from pathlib import Path
import struct
import urllib.parse
import urllib.request

ORIG_LON = 130.4561492
ORIG_LAT = 33.5741156
CX = -0.496011
SX = 0.868316

OUT = Path("public/fuk")
OUT.mkdir(parents=True, exist_ok=True)


def xy(lon: float, lat: float) -> list[float]:
    e = (lon - ORIG_LON) * 92708.0
    n = (lat - ORIG_LAT) * 110915.0
    return [round(CX * e + SX * n, 1), round(SX * e - CX * n, 1)]


def simplify_rdp(points: list[list[float]], epsilon: float) -> list[list[float]]:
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


def merge_chains(ways: list[list[list[int]]]) -> list[list[list[int]]]:
    by_start: dict[tuple[int, int], list[int]] = {}
    used = [False] * len(ways)
    for idx, w in enumerate(ways):
        by_start.setdefault((w[0][0], w[0][1]), []).append(idx)
    merged = []
    for idx, w in enumerate(ways):
        if used[idx]:
            continue
        used[idx] = True
        chain = list(w)
        while True:
            nxt = [j for j in by_start.get((chain[-1][0], chain[-1][1]), []) if not used[j]]
            if not nxt:
                break
            j = nxt[0]
            used[j] = True
            chain.extend(ways[j][1:])
        merged.append(chain)
    return merged


def overpass(query: str) -> dict:
    req = urllib.request.Request(
        "https://overpass-api.de/api/interpreter",
        data=urllib.parse.urlencode({"data": query}).encode("utf-8"),
        headers={"User-Agent": "skyport-fuk-builder/1.0"},
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def build_airport() -> None:
    print("Fetching RJFF airport & surrounding urban geometry from Overpass...", flush=True)
    query = """
[out:json][timeout:45];
(
  way["aeroway"~"^(apron|terminal|taxiway|parking_position)$"](33.568,130.432,33.606,130.464);
  node["aeroway"~"^(holding_position|parking_position)$"](33.568,130.432,33.606,130.464);
  way["building"](33.571,130.436,33.603,130.459);
  way["highway"~"^(motorway|motorway_link|trunk|primary|secondary|service)$"](33.568,130.430,33.608,130.466);
  way["railway"~"^(rail|subway)$"](33.566,130.418,33.612,130.466);
);
out geom;
"""
    raw = overpass(query)
    data: dict = dict(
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
    wanted_spots = {6, 7, 8, 9, 11, 12, 14, 16, 18, 20, 22, 50, 51, 52, 53, 54, 55, 56, 57, 58}
    for el in raw.get("elements", []):
        t = el.get("tags", {})
        if el["type"] == "way":
            geom = el.get("geometry", [])
            pts = [xy(g["lon"], g["lat"]) for g in geom]
            if len(pts) < 2:
                continue
            kind = t.get("aeroway")
            if kind in ("apron", "terminal"):
                poly = pts[:-1] if pts[0] == pts[-1] and len(pts) > 3 else pts
                if len(poly) >= 3:
                    data[kind].append(poly)
            elif kind in ("taxiway", "parking_position"):
                data["taxi" if kind == "taxiway" else "parking"].append([t.get("ref", ""), pts])
            elif t.get("railway") in ("rail", "subway"):
                data["rail"].append(simplify_rdp(pts, 3.0))
            elif "building" in t and pts[0] == pts[-1] and len(pts) >= 4:
                if kind == "terminal":
                    continue
                poly = pts[:-1]
                cx_avg = sum(p[0] for p in poly) / len(poly)
                cz_avg = sum(p[1] for p in poly) / len(poly)
                # Exclude buildings overlapping runways/taxiways
                if -70 < cz_avg < 290 and -120 < cx_avg < 3050:
                    continue
                raw_h = t.get("height", "").rstrip(" m")
                if raw_h.replace(".", "", 1).isdigit():
                    height = min(45.0, float(raw_h))
                else:
                    lv_raw = t.get("building:levels", "3")
                    levels = float(lv_raw) if lv_raw.replace(".", "", 1).isdigit() else 3.0
                    height = min(45.0, max(5.5, levels * 3.8))
                # Keep substantial buildings or airfield facilities to avoid bloated JSON
                area2 = abs(
                    sum(
                        poly[i][0] * poly[(i + 1) % len(poly)][1]
                        - poly[(i + 1) % len(poly)][0] * poly[i][1]
                        for i in range(len(poly))
                    )
                ) * 0.5
                if area2 >= 180 or (-460 < cz_avg < 720 and -100 < cx_avg < 3180 and area2 >= 75):
                    data["buildings"].append([round(height, 1), simplify_rdp(poly + [poly[0]], 1.2)[:-1]])
            elif "highway" in t:
                hw = t["highway"]
                if hw == "service":
                    cx_avg = sum(p[0] for p in pts) / len(pts)
                    cz_avg = sum(p[1] for p in pts) / len(pts)
                    if not (-480 < cz_avg < 760 and -150 < cx_avg < 3200):
                        continue
                data["roads"].append([4 if hw == "service" else 9, simplify_rdp(pts, 2.5)])
        elif el["type"] == "node":
            kind = t.get("aeroway")
            ref = t.get("ref", "")
            if kind == "holding_position":
                data["hold"].append([xy(el["lon"], el["lat"])])
            elif kind == "parking_position" and ref.isdigit():
                num = int(ref)
                if num in wanted_spots and str(num) not in data["gates"]:
                    data["gates"][str(num)] = xy(el["lon"], el["lat"])

    # Perimeter airfield turf polygon for Fukuoka Airport
    data["islands"] = [
        [
            [-360.0, -490.0],
            [3240.0, -490.0],
            [3240.0, 745.0],
            [-360.0, 745.0],
        ]
    ]
    print(
        f"RJFF geometry: {len(data['taxi'])} taxiways, {len(data['terminal'])} terminals, "
        f"{len(data['buildings'])} buildings, {len(data['gates'])} gates",
        flush=True,
    )
    Path("src/content/airports/rjff-gates.json").write_text(
        json.dumps(data["gates"], indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    (OUT / "airport.json").write_text(
        json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8"
    )


def build_radar() -> None:
    print("Fetching Hakata Bay coastline, rivers & Fukuoka stations from Overpass...", flush=True)
    query = """
[out:json][timeout:40];
(
  way["natural"="coastline"](33.42,130.12,33.76,130.65);
  way["waterway"="river"]["name"~"御笠川|那珂川|多々良川|室見川|宇美川"](33.45,130.25,33.72,130.60);
  node["railway"="station"]["name"~"^(博多|天神|福岡空港|吉塚|香椎|箱崎|姪浜|西新|大橋|二日市|太宰府|大野城|南福岡|海ノ中道|西戸崎|筑前前原)$"](33.42,130.15,33.75,130.62);
);
out geom;
"""
    raw = overpass(query)
    coast_raw, river_raw, places = [], [], {}
    for el in raw.get("elements", []):
        t = el.get("tags", {})
        if el["type"] == "node":
            name = t.get("name", "")
            if name:
                p = xy(el["lon"], el["lat"])
                places.setdefault(name, [round(p[0], 1), round(p[1], 1)])
        elif el["type"] == "way" and len(el.get("geometry", [])) >= 2:
            pts = [[round(c[0]), round(c[1])] for c in (xy(g["lon"], g["lat"]) for g in el["geometry"])]
            if t.get("natural") == "coastline":
                coast_raw.append(pts)
            elif t.get("waterway") == "river":
                river_raw.append(pts)

    coast = []
    for chain in merge_chains(coast_raw):
        simp = simplify_rdp(chain, 36)
        length = sum(
            math.hypot(simp[i][0] - simp[i - 1][0], simp[i][1] - simp[i - 1][1])
            for i in range(1, len(simp))
        )
        if length > 380:
            coast.append(simp)

    river = []
    for chain in merge_chains(river_raw):
        simp = simplify_rdp(chain, 38)
        length = sum(
            math.hypot(simp[i][0] - simp[i - 1][0], simp[i][1] - simp[i - 1][1])
            for i in range(1, len(simp))
        )
        if length > 450:
            river.append(simp)

    radar_data = {"axis": [CX, SX], "places": places, "coast": coast, "river": river}
    (OUT / "radar.json").write_text(
        json.dumps(radar_data, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    print(f"RJFF radar: {len(coast)} coastlines, {len(river)} rivers, {len(places)} stations", flush=True)


def fetch_tile(args: tuple[int, int, int]) -> bytes:
    z, x, y = args
    url = f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Skyport airport scene (github.com/tomica1234/atc-game-v3)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as response:
            return response.read()
    except OSError as e:
        print("tile error", z, x, y, e)
        return b""


def build_photos() -> list[bytes]:
    print("Fetching GSI seamlessphoto tiles for Fukuoka (z16 & z12)...", flush=True)
    z16_blobs: list[bytes] = []
    for zoom, x, y, width, height in [(16, 56510, 26264, 10, 12), (12, 3528, 1638, 8, 8)]:
        with (
            concurrent.futures.ThreadPoolExecutor(6) as pool,
            (OUT / f"photo{zoom}.bin").open("wb") as f,
        ):
            f.write(struct.pack("<5I", zoom, x, y, width, height))
            blobs = list(
                pool.map(
                    fetch_tile,
                    ((zoom, x + i, y + j) for j in range(height) for i in range(width)),
                )
            )
            if zoom == 16:
                z16_blobs = blobs
            for blob in blobs:
                f.write(struct.pack("<I", len(blob)))
                f.write(blob)
        print(f"Wrote photo{zoom}.bin ({sum(len(b) for b in blobs)} bytes)", flush=True)
    return z16_blobs


def build_backdrops(z16_blobs: list[bytes]) -> None:
    try:
        from PIL import Image, ImageEnhance, ImageFilter
    except ImportError:
        print("Pillow not installed; skipping backdrop generation")
        return
    width, height = 10, 12
    mosaic = Image.new("RGB", (width * 256, height * 256))
    for idx, blob in enumerate(z16_blobs):
        if not blob:
            continue
        tile_img = Image.open(io.BytesIO(blob)).convert("RGB")
        mosaic.paste(tile_img, ((idx % width) * 256, (idx // width) * 256))

    # Rotate slightly to create dramatic diagonal runway perspectives and grade for morning, day, twilight
    crops = [
        # 1: Morning golden hour over Domestic & Parallel Runways
        ((340, 560, 2260, 1760), (1.08, 1.02, 0.92), 1.08),
        # 2: Clear daytime view over North Thresholds & Hakata urban grid
        ((180, 240, 2100, 1440), (0.98, 1.03, 1.06), 1.12),
        # 3: Twilight dusk over International Terminal & parallel runways
        ((300, 820, 2220, 2020), (0.86, 0.78, 0.96), 0.78),
    ]
    for idx, (box, rgb_mul, bright) in enumerate(crops, start=1):
        sub = mosaic.crop(box).resize((1600, 1000), Image.Resampling.LANCZOS)
        sub = ImageEnhance.Contrast(sub).enhance(1.14)
        sub = ImageEnhance.Brightness(sub).enhance(bright)
        r, g, b = sub.split()
        r = r.point(lambda p, m=rgb_mul[0]: max(0, min(255, int(p * m))))
        g = g.point(lambda p, m=rgb_mul[1]: max(0, min(255, int(p * m))))
        b = b.point(lambda p, m=rgb_mul[2]: max(0, min(255, int(p * m))))
        graded = Image.merge("RGB", (r, g, b)).filter(ImageFilter.SMOOTH_MORE)
        graded.save(OUT / f"fuk-{idx}.jpg", "JPEG", quality=84, optimize=True)
        thumb = graded.resize((480, 300), Image.Resampling.LANCZOS)
        thumb.save(OUT / f"fuk-{idx}-sm.jpg", "JPEG", quality=80, optimize=True)
    print("Wrote fuk-1..3.jpg and fuk-1..3-sm.jpg", flush=True)


if __name__ == "__main__":
    build_airport()
    build_radar()
    blobs = build_photos()
    build_backdrops(blobs)
