#!/usr/bin/env python3
"""Render the Itami radio catalog with Piper and package seekable AAC voice banks."""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path


def run(command: list[str]) -> str:
    result = subprocess.run(command, check=True, text=True, capture_output=True)
    return result.stdout + result.stderr


def wav_frames(path: Path) -> tuple[int, int, bytes]:
    with wave.open(str(path), "rb") as reader:
        if reader.getnchannels() != 1 or reader.getsampwidth() != 2:
            raise ValueError(f"Expected mono 16-bit PCM from Piper: {path}")
        return reader.getframerate(), reader.getnframes(), reader.readframes(reader.getnframes())


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--catalog", type=Path, default=Path("scripts/radio/phrases.json"))
    parser.add_argument("--output-dir", type=Path, default=Path("public/audio/radio"))
    parser.add_argument("--piper", default="piper-tts")
    parser.add_argument("--controller-model", type=Path, required=True)
    parser.add_argument("--pilot-model", type=Path, required=True)
    parser.add_argument("--batch-size", type=int, default=192)
    parser.add_argument("--pack-size", type=int, default=32)
    parser.add_argument("--silence-ms", type=int, default=260)
    parser.add_argument("--bitrate", type=int, default=32000)
    args = parser.parse_args()

    if shutil.which(args.piper) is None:
        raise SystemExit(f"Piper executable not found: {args.piper}")
    if shutil.which("afconvert") is None:
        raise SystemExit("afconvert is required to encode the radio audio banks as AAC.")
    phrases = json.loads(args.catalog.read_text())
    args.output_dir.mkdir(parents=True, exist_ok=True)
    index: dict[str, dict[str, str | float]] = {}
    silence_frames: int | None = None
    sample_rate: int | None = None

    with tempfile.TemporaryDirectory(prefix="atc-radio-recordings-") as temp_name:
        temp = Path(temp_name)
        for role in ("controller", "pilot"):
            selected = [phrase for phrase in phrases if phrase["role"] == role]
            model = args.controller_model if role == "controller" else args.pilot_model
            config = Path(str(model) + ".json")
            if not model.is_file() or not config.is_file():
                raise SystemExit(f"Piper model and adjacent .json config are required: {model}")
            for batch_number, offset in enumerate(range(0, len(selected), args.batch_size)):
                batch = selected[offset : offset + args.batch_size]
                batch_dir = temp / f"{role}-{batch_number:02d}"
                batch_dir.mkdir()
                input_file = batch_dir / "phrases.txt"
                input_file.write_text("\n".join(phrase["text"] for phrase in batch) + "\n")
                output_dir = batch_dir / "clips"
                log = run(
                    [
                        args.piper,
                        "--model",
                        str(model),
                        "--config",
                        str(config),
                        "--input-file",
                        str(input_file),
                        "--output-dir",
                        str(output_dir),
                        "--output-dir-naming",
                        "timestamp",
                    ]
                )
                written = [Path(path) for path in re.findall(r"Wrote (.+?\.wav)", log)]
                if len(written) != len(batch):
                    raise RuntimeError(
                        f"Piper wrote {len(written)} of {len(batch)} {role} clips in batch {batch_number}."
                    )

                for pack_offset in range(0, len(batch), args.pack_size):
                    pack_number = offset + pack_offset
                    pack_name = f"{role}-{pack_number:04d}.m4a"
                    wav_path = batch_dir / f"{role}-{pack_number:04d}.wav"
                    pack_phrases = batch[pack_offset : pack_offset + args.pack_size]
                    pack_clips = written[pack_offset : pack_offset + args.pack_size]
                    pack_index: list[tuple[str, float, float]] = []
                    frames = 0
                    with wave.open(str(wav_path), "wb") as writer:
                        writer.setnchannels(1)
                        writer.setsampwidth(2)
                        first_rate, _, _ = wav_frames(pack_clips[0])
                        writer.setframerate(first_rate)
                        if sample_rate is None:
                            sample_rate = first_rate
                            silence_frames = round(first_rate * args.silence_ms / 1000)
                            silence = b"\0\0" * silence_frames
                        elif first_rate != sample_rate:
                            raise ValueError("Piper voice sample rates do not match.")

                        for phrase, clip in zip(pack_phrases, pack_clips):
                            rate, count, pcm = wav_frames(clip)
                            if rate != sample_rate:
                                raise ValueError(f"Unexpected Piper sample rate in {clip}")
                            start = frames / rate
                            duration = count / rate
                            writer.writeframesraw(pcm)
                            frames += count
                            writer.writeframesraw(silence)
                            frames += silence_frames or 0
                            pack_index.append((phrase["text"], start, duration))

                    target = args.output_dir / pack_name
                    run(["afconvert", str(wav_path), str(target), "-f", "m4af", "-d", "aac", "-b", str(args.bitrate)])
                    for text, start, duration in pack_index:
                        index[f"{role}\n{text}"] = {
                            "file": pack_name,
                            "start": round(start, 6),
                            "duration": round(duration, 6),
                        }
                    print(f"{role}: {len(pack_phrases)} clips → {target} ({target.stat().st_size:,} bytes)")

    (args.output_dir / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print(f"Wrote index with {len(index)} recorded messages.")


if __name__ == "__main__":
    main()
