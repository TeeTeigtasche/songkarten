"""Playlist-Exporte (CSV oder ZIP) lesen. Dafür ist weder Spotify Premium noch eine Client-ID nötig."""
from __future__ import annotations

import csv
import io
import re
import zipfile
from pathlib import Path

# Exportify übersetzt die Spaltennamen je nach Browsersprache, TuneMyMusic hat eigene.
FELDER = {
    "uri": ("track uri", "spotify id", "spotify uri", "track id"),
    "titel": ("track name", "titel", "title", "song", "track"),
    "interpret": ("artist name s", "künstlername n", "artist name", "artist names", "interpret", "artist", "künstler"),
    "isrc": ("isrc", "track isrc"),
    "dauer_ms": ("track duration ms", "track dauer ms", "duration ms"),
    "jahr": ("jahr", "year"),
    "itunes_id": ("itunes id",),
    "album_datum": ("album release date", "veröffentlichungsdatum des albums", "release date"),
}


class ImportFehler(Exception):
    pass


def dateien(ordner: Path) -> list[tuple[str, bytes]]:
    """Alle CSV-Dateien im Ordner, auch aus ZIP-Archiven ("Export All")."""
    gefunden = []
    for pfad in sorted(ordner.iterdir()):
        if pfad.suffix.lower() == ".csv":
            gefunden.append((pfad.stem, pfad.read_bytes()))
        elif pfad.suffix.lower() == ".zip":
            try:
                with zipfile.ZipFile(pfad) as archiv:
                    gefunden += [(Path(n).stem, archiv.read(n)) for n in archiv.namelist() if n.lower().endswith(".csv")]
            except zipfile.BadZipFile as e:
                raise ImportFehler(f"{pfad.name} ist beschädigt. Bitte noch einmal herunterladen.") from e
    # Gespeicherte Alben sind keine Songs.
    return [(name, inhalt) for name, inhalt in gefunden if name != "saved_albums"]


def lies_csv(name: str, inhalt: bytes) -> list[dict]:
    try:
        text = inhalt.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = inhalt.decode("cp1252", errors="replace")  # von Excel neu gespeichert
    kopfzeile = text.split("\n", 1)[0]
    trenner = max(",;\t", key=kopfzeile.count)
    zeilen = csv.reader(io.StringIO(text, newline=""), delimiter=trenner)
    kopf = [_spalte(z) for z in next(zeilen, [])]
    ort = {feld: next((kopf.index(n) for n in namen if n in kopf), None) for feld, namen in FELDER.items()}
    if ort["titel"] is None or ort["interpret"] is None:
        raise ImportFehler(f"In {name}.csv finde ich keine Spalten für Titel und Interpret. Gefunden: {', '.join(kopf) or 'nichts'}")
    songs = []
    for zeile in zeilen:
        w = {f: zeile[i].strip() if i is not None and i < len(zeile) else "" for f, i in ort.items()}
        if not w["titel"] or w["uri"].startswith(("spotify:episode:", "spotify:local:")) and not w["interpret"]:
            continue
        track = re.fullmatch(r"(?:spotify:track:|https://open\.spotify\.com/track/)?([A-Za-z0-9]{22})(?:\?.*)?", w["uri"])
        dauer = w["dauer_ms"]
        songs.append({
            "titel": w["titel"],
            "interpret": re.sub(r"\s*;\s*", ", ", w["interpret"].replace("\\,", ",")),
            "spotify_id": track.group(1) if track else "",
            "isrc": w["isrc"].upper(),
            "dauer_ms": int(dauer) if dauer.isdigit() else 0,
            "album_datum": w["album_datum"],
            "sampler": False,
            "itunes_id": w["itunes_id"] if re.fullmatch(r"\d{1,15}", w["itunes_id"]) else "",
            "jahr": w["jahr"] if re.fullmatch(r"\d{4}", w["jahr"]) else "",
        })
    return songs


def _spalte(name: str) -> str:
    return " ".join(re.sub(r"[^\w]+", " ", name.casefold()).split())
