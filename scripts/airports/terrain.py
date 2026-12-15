"""Pack configured photo/elevation tiles. Run from the repository root."""
import argparse
import json
from pathlib import Path
from struct import pack
from time import sleep
from urllib.request import Request, urlopen


def collect(output, cache, name, z, x, y, n, dem=False):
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
                entry = cache / (("dem-" if dem else "photo-") + key.replace("/", "-"))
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


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("config", type=Path)
    parser.add_argument("--cache", type=Path, default=Path("/tmp/skyport-tiles"))
    args = parser.parse_args()
    config = json.loads(args.config.read_text(encoding="utf-8"))
    output = Path("public") / config["assetDirectory"]
    if output.parent != Path("public"):
        raise ValueError("assetDirectory must be a single directory name")
    output.mkdir(parents=True, exist_ok=True)
    args.cache.mkdir(parents=True, exist_ok=True)
    for tile in config["tiles"]:
        collect(output, args.cache, **tile)


if __name__ == "__main__":
    main()
