"""Render the exported game corpus to static MP3 assets with Kokoro and ffmpeg."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf
from kokoro import KPipeline


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("corpus", type=Path)
    parser.add_argument("--output", type=Path, default=Path("public/radio"))
    parser.add_argument("--device", default="cpu")
    args = parser.parse_args()
    corpus = json.loads(args.corpus.read_text(encoding="utf-8"))
    args.output.mkdir(parents=True, exist_ok=True)
    manifest = {"version": 1, "voices": {}}
    pipelines = {}
    with TemporaryDirectory() as temporary:
        wav = Path(temporary) / "clip.wav"
        for voice in corpus["voices"]:
            lang = voice[0]
            if lang not in pipelines:
                pipelines[lang] = KPipeline(
                    lang_code=lang, repo_id="hexgrad/Kokoro-82M", device=args.device
                )
            pipeline = pipelines[lang]
            entries = manifest["voices"][voice] = {}
            for text in corpus["clips"]:
                key = hashlib.sha256(("v1|" + voice + "|" + text).encode()).hexdigest()[:24]
                relative = f"{voice}/{key}.mp3"
                target = args.output / relative
                target.parent.mkdir(parents=True, exist_ok=True)
                if not target.exists():
                    chunks = [
                        np.asarray(audio)
                        for _, _, audio in pipeline(text.capitalize() + ".", voice=voice)
                        if audio is not None
                    ]
                    if not chunks:
                        raise RuntimeError(f"No speech generated for {voice}: {text}")
                    sf.write(wav, np.concatenate(chunks), 24000)
                    temporary_mp3 = target.with_suffix(".tmp.mp3")
                    subprocess.run(
                        [
                            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
                            "-i", str(wav), "-af",
                            "highpass=f=300,lowpass=f=3400,acompressor=threshold=0.1:ratio=3:attack=5:release=80",
                            "-ac", "1", "-ar", "24000", "-b:a", "48k",
                            str(temporary_mp3),
                        ],
                        check=True,
                    )
                    temporary_mp3.replace(target)
                entries[text] = relative
    (args.output / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, sort_keys=True), encoding="utf-8"
    )
    print(f"Rendered {sum(map(len, manifest['voices'].values()))} radio clips.")


if __name__ == "__main__":
    main()
