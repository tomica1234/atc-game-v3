#!/usr/bin/env python3
"""Render the Itami radio catalog with Kokoro and package it as AAC."""

import argparse
import json
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np
from mlx_audio.tts.utils import load_model

VOICE_BY_ROLE = {"controller": "am_michael", "pilot": "af_heart"}


def encode(wav_path: Path, target: Path, bitrate: int) -> None:
    subprocess.run(
        ["afconvert", str(wav_path), str(target), "-f", "m4af", "-d", "aac", "-b", str(bitrate)],
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=Path("scripts/radio/phrases.json"))
    parser.add_argument("--output-dir", type=Path, default=Path("public/audio/radio"))
    parser.add_argument("--model", required=True, help="Local directory with Kokoro MLX weights and voices")
    parser.add_argument("--pack-size", type=int, default=32)
    parser.add_argument("--bitrate", type=int, default=32000)
    args = parser.parse_args()

    if args.pack_size < 1:
        parser.error("--pack-size must be positive")
    if not shutil.which("afconvert"):
        parser.error("macOS afconvert is required to encode the AAC audio files")
    phrases = json.loads(args.catalog.read_text(encoding="utf-8"))
    if not phrases or any(p["role"] not in VOICE_BY_ROLE for p in phrases):
        parser.error("catalog must contain controller or pilot phrases")

    kokoro = load_model(args.model)
    index = {}
    args.output_dir.mkdir(parents=True, exist_ok=True)

    # Stage the banks together so a synthesis failure cannot leave an index pointing at partial audio.
    with tempfile.TemporaryDirectory(prefix=".recording-", dir=args.output_dir) as temp_name:
        temp = Path(temp_name)
        for role, voice in VOICE_BY_ROLE.items():
            texts = [phrase["text"] for phrase in phrases if phrase["role"] == role]
            for offset in range(0, len(texts), args.pack_size):
                name = f"{role}-kokoro-{offset:04d}.m4a"
                wav_path = temp / "pack.wav"
                frames = 0
                with wave.open(str(wav_path), "wb") as writer:
                    writer.setnchannels(1)
                    writer.setsampwidth(2)
                    for text in texts[offset : offset + args.pack_size]:
                        clips = list(kokoro.generate(text, voice=voice, lang_code="a"))
                        if len(clips) != 1:
                            raise ValueError(f"Expected one audio segment for {text}")
                        samples = np.array(clips[0].audio, dtype=np.float32).ravel()
                        rate = clips[0].sample_rate
                        if not np.isfinite(samples).all() or not samples.size:
                            raise ValueError(f"Invalid audio for {text}")
                        if not frames:
                            writer.setframerate(rate)
                        silence_frames = round(rate * 0.30)
                        pcm = np.rint(np.clip(samples, -1, 1) * 32767).astype("<i2")
                        writer.writeframesraw(pcm.tobytes())
                        writer.writeframesraw(b"\0\0" * silence_frames)
                        index[f"{role}\n{text}"] = {
                            "file": name,
                            "start": round(frames / rate, 6),
                            "duration": round(len(pcm) / rate, 6),
                        }
                        frames += len(pcm) + silence_frames
                encode(wav_path, temp / name, args.bitrate)
                print(f"{role}: {min(offset + args.pack_size, len(texts))}/{len(texts)}", flush=True)

        if len(index) != len(phrases):
            raise ValueError("The recording catalog contains duplicate messages")
        (temp / "index.json").write_text(json.dumps(index, separators=(",", ":")), encoding="utf-8")
        for pack in temp.glob("*.m4a"):
            pack.replace(args.output_dir / pack.name)
        (temp / "index.json").replace(args.output_dir / "index.json")
        active_files = {clip["file"] for clip in index.values()}
        for role in VOICE_BY_ROLE:
            for pack in args.output_dir.glob(f"{role}-*.m4a"):
                if pack.name not in active_files:
                    pack.unlink()
    print(f"Wrote index with {len(index)} recorded messages.")


if __name__ == "__main__":
    main()
