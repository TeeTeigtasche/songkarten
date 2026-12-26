"""songs.xlsx lesen und schreiben. Diese Datei ist deine Prüfliste vor dem Drucken."""
from __future__ import annotations

from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

SPALTEN = {  # Schlüssel: (Überschrift, Breite)
    "drucken": ("Drucken", 10), "titel": ("Titel", 38), "interpret": ("Interpret", 30), "jahr": ("Jahr", 8),
    "pruefen": ("Bitte prüfen", 58), "jahr_quelle": ("Jahr-Quelle", 14), "playlist": ("Playlist", 10),
    "spotify_id": ("Spotify-ID", 26), "deezer_id": ("Deezer-ID", 14), "itunes_id": ("iTunes-ID", 14),
    "isrc": ("ISRC", 16), "dauer_ms": ("Dauer (ms)", 11), "album_datum": ("Spotify-Datum", 14),
    "sampler": ("Sampler", 9), "abgeglichen": ("Abgeglichen", 12),
}
GELB, ROT = PatternFill("solid", fgColor="FFF2CC"), PatternFill("solid", fgColor="F8CBAD")


class TabellenFehler(Exception):
    pass


def lesen(pfad: Path) -> list[dict]:
    if not pfad.exists():
        return []
    blatt = load_workbook(pfad, data_only=True).active
    zeilen = blatt.iter_rows(values_only=True)
    kopf = [str(z or "").strip() for z in next(zeilen, [])]
    nach_name = {name: k for k, (name, _) in SPALTEN.items()}
    if not {"Titel", "Interpret", "Jahr"} <= set(kopf):
        raise TabellenFehler(f"In {pfad.name} fehlen die Spalten Titel, Interpret oder Jahr.")
    songs = []
    for zeile in zeilen:
        roh = {nach_name[k]: w for k, w in zip(kopf, zeile) if k in nach_name}
        song = {k: _text(roh.get(k)) for k in SPALTEN}
        if not song["titel"] and not song["interpret"]:
            continue
        song["drucken"] = song["drucken"] or "ja"
        songs.append(song)
    return songs


def _text(wert) -> str:
    if wert is None:
        return ""
    if isinstance(wert, float) and wert.is_integer():
        wert = int(wert)
    return str(wert).strip()


def schreiben(pfad: Path, songs: list[dict]) -> None:
    buch = Workbook()
    blatt = buch.active
    blatt.title = "Songs"
    for s, (name, breite) in enumerate(SPALTEN.values(), 1):
        zelle = blatt.cell(1, s, name)
        zelle.font = Font(bold=True, color="FFFFFF")
        zelle.fill = PatternFill("solid", fgColor="1F3A34")
        blatt.column_dimensions[get_column_letter(s)].width = breite
    for z, song in enumerate(songs, 2):
        for s, k in enumerate(SPALTEN, 1):
            wert = str(song.get(k) or "")
            zelle = blatt.cell(z, s)
            if k in ("jahr", "dauer_ms") and wert.isdigit():
                zelle.value = int(wert)
            else:
                # Als Text ablegen: Sonst macht Excel aus "7/11" ein Datum und aus "=" eine Formel.
                zelle.value, zelle.data_type, zelle.number_format = wert, "s", "@"
            zelle.alignment = Alignment(vertical="top", wrap_text=k == "pruefen")
            if k in ("titel", "interpret", "jahr", "pruefen"):
                if not song.get("jahr") or "kein Ton" in song.get("pruefen", ""):
                    zelle.fill = ROT
                elif song.get("pruefen"):
                    zelle.fill = GELB
    auswahl = DataValidation(type="list", formula1='"ja,nein"', allow_blank=True)
    blatt.add_data_validation(auswahl)
    auswahl.add(f"A2:A{max(len(songs) + 200, 500)}")
    blatt.freeze_panes = "D2"
    blatt.auto_filter.ref = f"A1:{get_column_letter(len(SPALTEN))}{len(songs) + 1}"
    neu = pfad.with_suffix(".neu.xlsx")
    try:
        buch.save(neu)
        neu.replace(pfad)
    except PermissionError as e:
        neu.unlink(missing_ok=True)
        raise TabellenFehler(f"{pfad.name} ist noch in Excel geöffnet. Bitte schließen und erneut starten.") from e
