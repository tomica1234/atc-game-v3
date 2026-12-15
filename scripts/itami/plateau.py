"""Compatibility wrapper for the original Itami import command."""
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
subprocess.run(
    [sys.executable, str(root / "airports/plateau.py"),
     str(root / "airports/rjoo-geodata.json"), sys.argv[1]],
    check=True,
)
