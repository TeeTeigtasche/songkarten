"""Wandelt die CSV-Listen von songseeker-hitster-playlists (MIT-Lizenz) in kleine JSON-Dateien um.

    git clone https://github.com/andygruber/songseeker-hitster-playlists
    python hitster_listen.py songseeker-hitster-playlists
"""
import csv
import json
import sys
from pathlib import Path

quelle, ziel = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "public" / "hitster"
for pfad in sorted(quelle.glob("hitster-*.csv")):
    with pfad.open(encoding="utf-8-sig", newline="") as f:
        karten = {str(int(z["Card#"])): [z["Artist"].strip(), z["Title"].strip(), (z.get("ISRC") or "").strip().upper()]
                  for z in csv.DictReader(f)}
    name = pfad.stem.removeprefix("hitster-") + ".json"
    (ziel / name).write_text(json.dumps(karten, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(name, len(karten))
(ziel / "LIZENZ.txt").write_text(
    "Kartenlisten aus https://github.com/andygruber/songseeker-hitster-playlists\n\n"
    + (quelle / "LICENSE").read_text(encoding="utf-8"), encoding="utf-8")
