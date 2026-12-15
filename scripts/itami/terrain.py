"""Compatibility entry point for the existing Itami rebuild command."""
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
cache = sys.argv[1] if len(sys.argv) > 1 else "/tmp/skyport-tiles"
subprocess.run(
    [sys.executable, str(root / "airports/terrain.py"),
     str(root / "airports/rjoo-terrain.json"), "--cache", cache],
    check=True,
)
