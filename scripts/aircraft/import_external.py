"""Private asset cache: fetch pinned FlightGear/FR24 assets and upgrade binary glTF 1."""
import argparse
import json
import re
import struct
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATALOG = json.loads((ROOT / "src/content/aircraft/external-catalog.json").read_text())
CACHE = ROOT / ".aircraft-cache"


def fetch(repo, ref, path):
    url = f"https://raw.githubusercontent.com/{repo}/{ref}/{urllib.parse.quote(path, safe='/')}"
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def upgrade(data, model):
    magic, version, total = struct.unpack_from("<4sII", data)
    if magic != b"glTF" or total != len(data):
        raise ValueError("Invalid GLB")
    if version == 2:
        return data
    if version != 1:
        raise ValueError(f"Unsupported GLB version {version}")
    size, fmt = struct.unpack_from("<II", data, 12)
    if fmt != 0:
        raise ValueError("Non-JSON glTF 1 header")
    old = json.loads(data[20:20 + size])
    binary = data[20 + size:]
    if len(old.get("buffers", {})) != 1:
        raise ValueError("Only single-buffer GLB 1 files are supported")
    kinds = ["bufferViews", "accessors", "images", "textures", "samplers", "materials", "meshes", "nodes", "scenes"]
    lookup = {kind: {key: i for i, key in enumerate(old.get(kind, {}))} for kind in kinds}
    result = {"asset": {"version": "2.0", "generator": "SKYPORT legacy importer"},
              "buffers": [{"byteLength": len(binary)}]}
    def idx(kind, key):
        return lookup[kind][key]
    for kind in kinds:
        result[kind] = []
    for view in old["bufferViews"].values():
        result["bufferViews"].append({**{k: view[k] for k in ("byteOffset", "byteLength", "target") if k in view}, "buffer": 0})
    # glTF 1 stride is attached to accessors, not bufferViews. The source
    # typically stores packed attributes; for interleaved ones use a dedicated view.
    component = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    count = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
    for a in old["accessors"].values():
        view_id = idx("bufferViews", a["bufferView"])
        view = result["bufferViews"][view_id]
        out = {k: a[k] for k in ("byteOffset", "componentType", "count", "type", "min", "max", "normalized") if k in a}
        out["bufferView"] = view_id
        stride = a.get("byteStride", 0)
        packed = component[a["componentType"]] * count[a["type"]]
        if stride and stride != packed:
            offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
            out["bufferView"] = len(result["bufferViews"])
            out["byteOffset"] = 0
            result["bufferViews"].append({"buffer": 0, "byteOffset": offset,
                "byteLength": (a["count"] - 1) * stride + packed, "byteStride": stride, "target": 34962})
        result["accessors"].append(out)
    for key, im in old.get("images", {}).items():
        ext = im.get("extensions", {}).get("KHR_binary_glTF")
        out = {"name": key}
        if ext:
            out.update(bufferView=idx("bufferViews", ext["bufferView"]), mimeType=ext["mimeType"])
        else:
            if not im.get("uri", "").startswith("data:"):
                raise ValueError("External images are not supported in legacy GLB")
            out["uri"] = im["uri"]
        result["images"].append(out)
    for sampler in old.get("samplers", {}).values():
        result["samplers"].append({k: sampler[k] for k in ("magFilter", "minFilter", "wrapS", "wrapT") if k in sampler})
    for key, texture in old.get("textures", {}).items():
        out = {"name": key, "source": idx("images", texture["source"])}
        if "sampler" in texture:
            out["sampler"] = idx("samplers", texture["sampler"])
        result["textures"].append(out)
    for key, mat in old.get("materials", {}).items():
        values = mat.get("values", {})
        diffuse = values.get("diffuse", [0.8, 0.8, 0.8, 1])
        pbr = {"metallicFactor": 0, "roughnessFactor": 0.65}
        out = {"name": mat.get("name", key), "pbrMetallicRoughness": pbr, "doubleSided": True}
        if isinstance(diffuse, str):
            pbr["baseColorTexture"] = {"index": idx("textures", diffuse)}
            out["extras"] = {"paintSlot": old["textures"][diffuse]["source"]}
        else:
            pbr["baseColorFactor"] = list(diffuse)[:4]
            if len(pbr["baseColorFactor"]) == 3:
                pbr["baseColorFactor"].append(1)
        alpha = values.get("transparency", 1)
        if isinstance(alpha, (int, float)) and alpha < 1:
            color = pbr.setdefault("baseColorFactor", [1, 1, 1, 1])
            color[3] *= max(0, min(1, alpha))
            out["alphaMode"] = "BLEND"
        elif isinstance(diffuse, str):
            out["alphaMode"] = "MASK"
            out["alphaCutoff"] = 0.1
        result["materials"].append(out)
    for key, mesh in old.get("meshes", {}).items():
        primitives = []
        for p in mesh["primitives"]:
            attrs = {k: idx("accessors", v) for k, v in p["attributes"].items()
                     if k in ("POSITION", "NORMAL", "TANGENT", "TEXCOORD_0", "TEXCOORD_1", "COLOR_0")}
            out = {"attributes": attrs, "mode": p.get("mode", 4)}
            if "indices" in p:
                out["indices"] = idx("accessors", p["indices"])
            if "material" in p:
                out["material"] = idx("materials", p["material"])
            primitives.append(out)
        result["meshes"].append({"name": mesh.get("name", key), "primitives": primitives})
    # Static exports contain alternate engine assemblies simultaneously. Retain
    # the four named A380 engines; do not render the overlapping variants.
    def visible(key):
        name = old["nodes"][key].get("name", key)
        if re.match(r"^(shadow|Hemi)(_|$)", name, re.I):
            return False
        if model == "A388" and re.fullmatch(r"engine_\d{3}", name):
            return False
        return True
    for key, node in old["nodes"].items():
        out = {"name": node.get("name", key)}
        out.update({k: node[k] for k in ("matrix", "translation", "rotation", "scale") if k in node})
        children = [idx("nodes", c) for c in node.get("children", []) if visible(c)]
        meshes = node.get("meshes", [])
        if len(meshes) == 1:
            out["mesh"] = idx("meshes", meshes[0])
        elif meshes:
            out["mesh"] = len(result["meshes"])
            result["meshes"].append({"name": out["name"], "primitives": [
                p for m in meshes for p in result["meshes"][idx("meshes", m)]["primitives"]]})
        if children:
            out["children"] = children
        result["nodes"].append(out)
    for key, scene in old["scenes"].items():
        result["scenes"].append({"name": key, "nodes": [idx("nodes", n) for n in scene["nodes"] if visible(n)]})
    result["scene"] = idx("scenes", old["scene"])
    # Source animations, shaders and FlightGear XML animation semantics are not
    # carried over. This is a static, textured mesh conversion.
    js = json.dumps(result, separators=(",", ":"), ensure_ascii=True).encode()
    js += b" " * (-len(js) % 4)
    binary += b"\0" * (-len(binary) % 4)
    return (struct.pack("<4sII", b"glTF", 2, 28 + len(js) + len(binary))
            + struct.pack("<I4s", len(js), b"JSON") + js
            + struct.pack("<I4s", len(binary), b"BIN\0") + binary)


def save(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_bytes(data)
    temp.replace(path)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("models", nargs="*", default=["A388", "B738", "B788", "E170", "DH8D"])
    parser.add_argument("--all", action="store_true")
    parser.add_argument("--liveries", action="store_true")
    args = parser.parse_args()
    selected = {m["id"] for m in CATALOG["models"]} if args.all else set(args.models)
    known = {m["id"] for m in CATALOG["models"]}
    if not selected <= known:
        parser.error(f"Unknown models: {selected - known}")
    for model in CATALOG["models"]:
        if model["id"] not in selected:
            continue
        path = CACHE / (model["id"] + ".glb")
        if not path.exists():
            data = fetch(CATALOG["source"], CATALOG["revision"], model["file"])
            if len(data) != model["bytes"]:
                raise ValueError("Source byte count mismatch: " + model["id"])
            save(path, upgrade(data, model["id"]))
        print(model["id"], path.stat().st_size, flush=True)
    if args.liveries:
        for livery in CATALOG["liveries"]:
            if livery["model"] not in selected:
                continue
            path = CACHE / f'{livery["model"]}-{livery["id"]}.png'
            if not path.exists():
                data = fetch(livery["source"], livery["ref"], livery["path"])
                if not data.startswith(b"\x89PNG\r\n\x1a\n"):
                    raise ValueError("Not a PNG: " + livery["path"])
                save(path, data)
            print(path.name, path.stat().st_size, flush=True)


if __name__ == "__main__":
    main()
