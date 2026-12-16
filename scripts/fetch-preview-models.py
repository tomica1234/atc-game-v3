import json, pathlib, urllib.request
root=pathlib.Path("dist/aircraft-preview")
catalog=json.loads((root/"catalog.json").read_text())
for model in catalog["models"]:
    if not model.get("local"):
        continue
    file=pathlib.Path(model["file"])
    url=f"https://github.com/{model['source']}/releases/download/{model['release']}/{file.name}"
    dest=root/file
    dest.parent.mkdir(parents=True,exist_ok=True)
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"SKYPORT-preview-build"})
        with urllib.request.urlopen(req,timeout=40) as response:
            data=response.read()
        if len(data)!=model["bytes"] or data[:4]!=b"glTF":
            raise ValueError("invalid GLB length or signature")
        dest.write_bytes(data)
        print(model["id"],len(data))
    except Exception as exc:
        # Publish the base viewer even if upstream is temporarily unavailable.
        print("::warning::Preview model",model["id"],str(exc))

# The tower uses these same FlightGear-derived models for close-up traffic.
# Keep their source revision and expected byte counts pinned in catalog.json.
game_models = {"B738", "B788", "E170", "DH8D"}
for model in catalog["models"]:
    if model["id"] not in game_models:
        continue
    file=pathlib.Path(model["file"])
    url=f"https://raw.githubusercontent.com/{catalog['source']}/{catalog['revision']}/{file.as_posix()}"
    dest=root/file
    dest.parent.mkdir(parents=True,exist_ok=True)
    try:
        req=urllib.request.Request(url,headers={"User-Agent":"SKYPORT-game-build"})
        with urllib.request.urlopen(req,timeout=45) as response:
            data=response.read()
        if len(data)!=model["bytes"] or data[:4]!=b"glTF":
            raise ValueError("invalid GLB length or signature")
        dest.write_bytes(data)
        print("Game aircraft",model["id"],len(data))
    except Exception as exc:
        print("::warning::Game aircraft",model["id"],str(exc))
