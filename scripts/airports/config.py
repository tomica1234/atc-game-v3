"""Airport-specific input data shared by offline importers."""
import json
import math
import re
from pathlib import Path

from pyproj import Transformer


def load_config(path):
    config = json.loads(Path(path).read_text(encoding="utf-8"))
    if not re.fullmatch(r"[a-z0-9-]+", config["assetDirectory"]):
        raise ValueError("Invalid assetDirectory")
    return config


def inside(bounds, x, z):
    left, bottom, right, top = bounds
    return left < x < right and bottom < z < top


class Projection:
    def __init__(self, config):
        self.utm = Transformer.from_crs(4326, config["epsg"], always_xy=True)
        self.ecef = Transformer.from_crs(4978, config["epsg"], always_xy=True)
        self.x0, self.y0 = self.utm.transform(*config["origin"])
        ex, ny = self.utm.transform(*config["axisEnd"])
        sx, sy = self.utm.transform(*config["axisStart"])
        angle = math.atan2(ny - sy, ex - sx)
        self.c, self.s = math.cos(angle), math.sin(angle)
        self.scale = config["scale"]

    def metric(self, e, n):
        x, z = e - self.x0, n - self.y0
        return ((x * self.c + z * self.s) * self.scale,
                (x * self.s - z * self.c) * self.scale)

    def geographic(self, lon, lat):
        return tuple(round(v, 1) for v in self.metric(*self.utm.transform(lon, lat)))
