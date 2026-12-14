"""Pack unchanged JPEG and elevation tiles for offline playback, in row order.
Run once at repository root.  No tile server is contacted by the game.
"""

import sys
from pathlib import Path
from struct import pack
from time import sleep
from urllib.request import Request, urlopen

output = Path("public/itm")
cache = Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/skyport-tiles")
cache.mkdir(parents=True, exist_ok=True)
output.mkdir(parents=True, exist_ok=True)


def collect(name, z, x, y, n, dem=False):
    source = (
        "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
        if dem
        else "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto"
    )
    with (output / (name + ".bin")).open("wb") as out:
        out.write(pack("<4I", z, x, y, n))
        for j in range(y, y + n):
            for i in range(x, x + n):
                key = f"{z}/{i}/{j}." + ("png" if dem else "jpg")
                entry = cache / key.replace("/", "-")
                if not entry.exists():
                    req = Request(
                        source + "/" + key,
                        headers={
                            "User-Agent": "Skyport airport scene (github.com/tomica1234/atc-game-v3)"
                        },
                    )
                    with urlopen(req, timeout=25) as response:
                        data = response.read()
                    assert data.startswith(b"\x89PNG" if dem else b"\xff\xd8"), key
                    entry.write_bytes(data)
                    sleep(0.1)
                tile = entry.read_bytes()
                out.write(pack("<I", len(tile)))
                out.write(tile)
    print(name, out.name, flush=True)


# Copyright and links in public/itm/SOURCES.md and the in-game source dialog.
collect("heights", 10, 896, 405, 3, True)
collect("airfield", 15, 28709, 13000, 6)
collect("osaka", 14, 14352, 6498, 13)
collect("kansai", 12, 3586, 1622, 8)
collect("detail", 17, 114843, 52005, 16)
# Overlapping blocks at two metres per source pixel below the 32L/32R approach.
collect("approach", 16, 57425, 26008, 13)
collect("downtown", 16, 57434, 26017, 13)
