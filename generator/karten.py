"""Songkarten-Generator.

    python karten.py testseite   Testblatt für den beidseitigen Druck
    python karten.py demo        Beispielkarten ohne Spotify
    python karten.py import      Exporte aus dem Ordner "playlists" (CSV/ZIP) -> songs.xlsx
    python karten.py holen       Playlists über die Spotify-API (braucht Premium) lesen und Songs abgleichen -> songs.xlsx
    python karten.py abgleich    nur songs.xlsx ergänzen (auch für selbst eingetragene Songs)
    python karten.py pdf         songs.xlsx -> karten.pdf (farbig) und karten_schlicht.pdf (schwarz-weiß)
"""
from __future__ import annotations

import argparse
import re
import sys
import tomllib
from fnmatch import fnmatch
from pathlib import Path

from reportlab.lib.units import mm

import tabelle
from abgleich import jahr_aus, jahr_bestimmen, normal, titel_saeubern
from importieren import ImportFehler, dateien, lies_csv
from pdf import SYMBOLE, Layout, PdfFehler, fehlende_zeichen, karten_pdf, schriften_laden, test_pdf
from quellen import ITunes, MusicBrainz, QuelleGestoert
from spotify import Spotify, SpotifyFehler

ORDNER = Path(__file__).resolve().parent
SONGS, AUSGABE = ORDNER / "songs.xlsx", ORDNER / "ausgabe"
EXPORTE = ORDNER / "playlists"
# In CSV-Listen: "Titel A | Titel B" und "Interpret A | Interpret B" werden der Reihe nach bei iTunes gesucht.
WAHL = " | "


class Abbruch(Exception):
    pass


def einstellungen() -> dict:
    pfad = ORDNER / "config.toml"
    if not pfad.exists():
        pfad = ORDNER / "config.beispiel.toml"
    try:
        return tomllib.loads(pfad.read_text(encoding="utf-8-sig"))
    except tomllib.TOMLDecodeError as e:
        raise Abbruch(f"{pfad.name} enthält einen Tippfehler: {e}") from e


def qr_text(song: dict, app_url: str) -> str:
    """Kartenformat K1: K1.<Spotify-ID>.-.<iTunes-ID>, '-' für fehlt. Der mittlere Platz war für Deezer."""
    ids = [song.get("spotify_id") or "-", "-", song.get("itunes_id") or "-"]
    if not re.fullmatch(r"[A-Za-z0-9]{22}|-", ids[0]) or not all(re.fullmatch(r"\d+|-", i) for i in ids[1:]):
        raise Abbruch(f"Ungültige ID bei „{song['titel']}“: {ids}")
    kern = "K1." + ".".join(ids)
    return f"{app_url.split('#')[0].rstrip('/')}/#{kern}" if app_url else kern


def layout_aus(cfg: dict) -> Layout:
    k = cfg.get("karten", {})
    schriften_laden(k.get("schrift", ""))
    return Layout(k.get("groesse_mm", 60) * mm, k.get("abstand_mm", 0) * mm, k.get("duplex", "lange_kante"),
                  k.get("versatz_x_mm", 0) * mm, k.get("versatz_y_mm", 0) * mm)


def symbol_fuer(cfg: dict):
    """Symbol je Kartensatz. Die Muster in [symbole] gelten für die Spalte „Playlist“."""
    muster = cfg.get("symbole", {"christliche*": "kreuz"})
    if falsch := set(muster.values()) - set(SYMBOLE):
        raise Abbruch(f"Unbekanntes Symbol in config.toml: {', '.join(falsch)}. Möglich sind: {', '.join(SYMBOLE)}")
    return lambda song: next((z for m, z in muster.items() if fnmatch(song["playlist"].casefold(), m.casefold())), "note")


def schluessel(song: dict) -> set[str]:
    """Woran wir denselben Song erkennen. Bei Listen mit Ausweich-Interpreten zählt jeder davon."""
    titel = normal(titel_saeubern(song["titel"].split(WAHL)[0]))
    return {titel + "|" + normal(i.split(",")[0]) for i in song["interpret"].split(WAHL)}


def zusammenfuehren(alt: list[dict], neu: list[dict], playlist: str) -> tuple[int, list[str]]:
    """Hängt neue Songs an. Bestehende Zeilen mit deinen Korrekturen bleiben unberührt."""
    ids = {s["spotify_id"] for s in alt if s["spotify_id"]}
    namen = set().union(*(schluessel(s) for s in alt))
    anzahl, doppelt = 0, []
    for n in neu:
        if n["spotify_id"] and n["spotify_id"] in ids:
            continue
        if schluessel(n) & namen:
            doppelt.append(f"{n['interpret']} – {n['titel']}")
            continue
        zeile = {k: "" for k in tabelle.SPALTEN}
        zeile.update({k: str(w) for k, w in n.items() if k in zeile})
        zeile.update(titel=n["titel"] if WAHL in n["titel"] else titel_saeubern(n["titel"]), sampler="ja" if n["sampler"] else "",
                     drucken="ja", playlist=playlist)
        # Fassungshinweise (Live, Remix) stehen weiter im Titel, nur "Remaster" fällt weg.
        alt.append(zeile)
        ids.add(n["spotify_id"])
        namen |= schluessel(n)
        anzahl += 1
    return anzahl, doppelt


def ergaenzen(song: dict, itunes: ITunes, mb: MusicBrainz | None, mit_login: bool = False) -> None:
    """Fehlende IDs und Jahr nachtragen. Von Hand gesetzte Werte haben Vorrang."""
    if WAHL in song["titel"] + song["interpret"] and not song["itunes_id"]:
        # Alte Lieder gibt es in vielen Aufnahmen. Die erste, die iTunes kennt, kommt auf die Karte.
        titel, interpreten = song["titel"].split(WAHL), song["interpret"].split(WAHL)
        for i, t in ((i, t) for i in interpreten for t in titel):
            try:
                treffer = itunes.finde(t, i, 0)
            except QuelleGestoert:
                song["pruefen"] = "nicht erreichbar: iTunes – später „abgleich“ erneut starten"
                return
            if treffer:
                song["itunes_id"] = treffer.id
                break
        else:
            i = interpreten[0]
        song["titel"], song["interpret"], song["abgeglichen"] = titel[0], i, "ja"
        song["pruefen"] = "" if song["itunes_id"] else "kein Ton: keine Vorschau gefunden"
        return
    interpret = song["interpret"].split(",")[0].strip()
    dauer = int(song["dauer_ms"]) if song["dauer_ms"].isdigit() else 0
    jahre: dict[str, int | None] = {"Spotify": jahr_aus(song["album_datum"])}
    offen = []

    def frage(name, abfrage):
        try:
            return abfrage()
        except QuelleGestoert:
            offen.append(name)
            return None

    # Fehlt das Jahr noch, auch bei bekannter ID erneut fragen: Die Jahre der Dienste zählen beim Vergleich mit.
    ohne_jahr = not song["jahr"]
    i = None if song["itunes_id"] and not ohne_jahr else frage("iTunes", lambda: itunes.finde(song["titel"], interpret, dauer))
    if i:
        song["itunes_id"], jahre["iTunes"] = song["itunes_id"] or i.id, i.jahr

    gruende = []
    if not song["jahr"]:
        if mb:
            jahre["MusicBrainz"] = frage("MusicBrainz", lambda: mb.erstes_jahr(song["titel"], interpret, song["isrc"]))
        jahr, song["jahr_quelle"], gruende = jahr_bestimmen(jahre, song["titel"], song["sampler"] == "ja", mb is not None)
        song["jahr"] = str(jahr or "")
    else:
        # Jahr war vorgegeben. Nennt ein Dienst ein früheres, stimmt vermutlich die Vorgabe nicht.
        frueher = {q: j for q, j in jahre.items() if j and song["jahr"].isdigit() and j < int(song["jahr"])}
        if not i:
            # Keine neue Abfrage in diesem Lauf: frühere Hinweise zum Jahr behalten.
            gruende = [g for g in song["pruefen"].split("; ") if g.startswith(("Jahr ", "früheres Jahr"))]
        elif frueher:
            gruende.append("früheres Jahr gefunden: " + ", ".join(f"{q} {j}" for q, j in frueher.items()))
    if not song["itunes_id"] and "iTunes" not in offen:
        gruende.append("keine Vorschau gefunden, läuft nur mit Spotify-Login" if song["spotify_id"] and mit_login
                       else "kein Ton: keine Vorschau gefunden")
    if offen:
        # Zeile bleibt offen. Beim nächsten Lauf wird auch das Jahr neu bestimmt.
        gruende.append("nicht erreichbar: " + ", ".join(offen) + " – später „abgleich“ erneut starten")
        if "MusicBrainz" in offen:
            song["jahr"] = ""
    song["abgeglichen"] = "" if offen else "ja"
    song["pruefen"] = "; ".join(gruende)


def abgleichen(songs: list[dict], cfg: dict) -> None:
    suche = cfg.get("suche", {})
    agent = f"Songkarten/0.1 ({suche.get('kontakt') or 'privates Bastelprojekt'})"
    dienste = ITunes(agent, suche.get("land", "DE")), MusicBrainz(agent) if suche.get("musicbrainz", True) else None
    for s in songs:
        # Ältere Listen: Songs, die nur eine Deezer-ID haben, noch einmal bei iTunes suchen.
        if s["abgeglichen"] and not s["itunes_id"] and "kein Ton" not in s["pruefen"]:
            s["abgeglichen"] = ""
    zeilen = [s for s in songs if not s["abgeglichen"]]
    if not zeilen:
        print("Alle Songs sind schon abgeglichen.")
        return
    print(f"{len(zeilen)} Songs abgleichen, etwa {max(1, round(len(zeilen) * 4 / 60))} Minuten.")
    print("Abbrechen mit Strg+C ist möglich, der Stand wird gespeichert.")
    try:
        for n, song in enumerate(zeilen, 1):
            print(f"\r  {n}/{len(zeilen)}  {song['titel'][:50]:<50}", end="", flush=True)
            ergaenzen(song, *dienste, mit_login=cfg.get("app", {}).get("spotify_login", False))
            if n % 10 == 0:
                tabelle.schreiben(SONGS, songs)
    except KeyboardInterrupt:
        print("\nAbgebrochen. Mit „abgleich“ geht es später weiter.")
    print()


def bilanz(songs: list[dict]) -> None:
    pruefen = [s for s in songs if s["pruefen"]]
    print(f"\n{SONGS.name}: {len(songs)} Songs, davon {len(pruefen)} farbig zum Nachprüfen.")
    print("Öffne die Datei in Excel, korrigiere Titel und Jahr, setze unerwünschte Songs auf „nein“.")
    print("Danach: python karten.py pdf")


def befehl_holen(cfg: dict) -> None:
    sp = cfg.get("spotify", {})
    if not sp.get("client_id") or not sp.get("playlists"):
        raise Abbruch("„holen“ braucht client_id und playlists in config.toml und Spotify Premium. Ohne Premium: python karten.py import")
    songs = tabelle.lesen(SONGS)
    zugang = Spotify(sp["client_id"], ORDNER / ".spotify_token.json")
    for nr, link in enumerate(sp["playlists"], 1):
        neu, doppelt = zusammenfuehren(songs, zugang.songs(link), str(nr))
        print(f"Playlist {nr}: {neu} neue Songs" + (f", {len(doppelt)} doppelte übersprungen:" if doppelt else ""))
        for d in doppelt:
            print("   -", d)
    tabelle.schreiben(SONGS, songs)
    befehl_abgleich(cfg)


def befehl_import(cfg: dict) -> None:
    EXPORTE.mkdir(exist_ok=True)
    exporte = dateien(EXPORTE)
    if not exporte:
        raise Abbruch(f"Lege zuerst deine exportierten Playlists (CSV oder ZIP) in diesen Ordner:\n  {EXPORTE}")
    songs = tabelle.lesen(SONGS)
    for name, inhalt in exporte:
        neu, doppelt = zusammenfuehren(songs, lies_csv(name, inhalt), name)
        print(f"{name}: {neu} neue Songs" + (f", {len(doppelt)} doppelte übersprungen:" if doppelt else ""))
        for d in doppelt:
            print("   -", d)
    tabelle.schreiben(SONGS, songs)
    befehl_abgleich(cfg)


def befehl_abgleich(cfg: dict) -> None:
    songs = tabelle.lesen(SONGS)
    if not songs:
        raise Abbruch("songs.xlsx ist leer oder fehlt. Starte zuerst „python karten.py import“.")
    abgleichen(songs, cfg)
    tabelle.schreiben(SONGS, songs)
    bilanz(songs)


def druckbar(songs: list[dict], mit_login: bool = False) -> tuple[list[dict], list[tuple[dict, str]]]:
    """Teilt in Songs zum Drucken und ausgelassene mit Grund. Mit „nein“ abgewählte fehlen in beiden."""
    druck, ausgelassen = [], []
    for s in songs:
        if s["drucken"].casefold() in ("nein", "n", "no", "0"):
            continue
        if not jahr_aus(s["jahr"]):
            ausgelassen.append((s, "Jahr fehlt"))
        elif not (s["itunes_id"] or (mit_login and s["spotify_id"])):
            ausgelassen.append((s, "keine Vorschau vorhanden"))
        else:
            druck.append(s)
    return druck, ausgelassen


def befehl_pdf(cfg: dict, songs: list[dict] | None = None, name: str = "karten.pdf") -> None:
    layout = layout_aus(cfg)
    url = cfg.get("app", {}).get("url", "").strip()
    mit_login = cfg.get("app", {}).get("spotify_login", False)
    alle = tabelle.lesen(SONGS) if songs is None else songs
    if not alle:
        raise Abbruch("songs.xlsx ist leer oder fehlt. Starte zuerst „python karten.py import“.")
    druck, ausgelassen = druckbar(alle, mit_login)
    if not druck:
        raise Abbruch("Keine druckbaren Songs gefunden.")
    AUSGABE.mkdir(exist_ok=True)
    schlicht = name.replace(".pdf", "_schlicht.pdf")
    for datei, farbig in ((name, True), (schlicht, False)):
        blaetter = karten_pdf(AUSGABE / datei, druck, layout, lambda s: qr_text(s, url), symbol_fuer(cfg), farbig)
        print(f"{AUSGABE / datei}: {len(druck)} Karten auf {blaetter} Blättern, {'farbig' if farbig else 'schwarz-weiß'}.")
    for s, grund in ausgelassen:
        print(f"  Ausgelassen: {s['interpret']} – {s['titel']} ({grund})")
    for s in druck:
        if fehlt := fehlende_zeichen(s["titel"] + s["interpret"]):
            print(f"  Zeichen fehlen in der Schrift: {s['titel']} ({' '.join(sorted(fehlt))}), siehe „schrift“ in config.toml")
    if not url:
        print("  Hinweis: Ohne app.url in config.toml lassen sich die Karten nur mit dem Scanner in der App lesen.")


def befehl_testseite(cfg: dict) -> None:
    layout = layout_aus(cfg)
    AUSGABE.mkdir(exist_ok=True)
    test_pdf(AUSGABE / "testseite.pdf", layout)
    print(f"{AUSGABE / 'testseite.pdf'}: beidseitig in 100 % drucken und gegen das Licht halten.")


def befehl_demo(cfg: dict) -> None:
    # Nur Karte 1 ist ein echter Song. Die übrigen zeigen das Layout und melden in der App „kein Ton“.
    beispiele = [("Gratitude", "Brandon Lake", 2020, "1748026587")] + [
        (t, i, j, "1") for t, i, j in [
            ("Beispielsong", "Die Platzhalter", 1964), ("Ein ziemlich langer Songtitel, der über mehrere Zeilen läuft",
             "Beispielorchester feat. Sängerin & Band", 1973), ("Kurz", "Ä Ö Ü ß", 1981), ("7/11", "Testfall", 1989),
            ("Пример", "Ελληνικά", 1992), ("Demo Sieben", "Band Sieben", 1999), ("Demo Acht", "Band Acht", 2003),
            ("Demo Neun", "Band Neun", 2008), ("Demo Zehn", "Band Zehn", 2012), ("Demo Elf", "Band Elf", 2017),
            ("Demo Zwölf", "Band Zwölf", 2021), ("Demo Dreizehn", "Band Dreizehn", 2024), ("Demo Vierzehn", "Band Vierzehn", 1958)]]
    befehl_pdf(cfg, [{**{k: "" for k in tabelle.SPALTEN}, "titel": t, "interpret": i, "jahr": str(j), "itunes_id": d,
                      "playlist": "christliche" if n % 2 else ""}
                     for n, (t, i, j, d) in enumerate(beispiele)], "demo.pdf")


def main() -> int:
    befehle = {"testseite": befehl_testseite, "demo": befehl_demo, "import": befehl_import, "holen": befehl_holen,
               "abgleich": befehl_abgleich, "pdf": befehl_pdf}
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("befehl", choices=befehle)
    p.add_argument("--ohne-musicbrainz", action="store_true", help="Jahre nur aus Spotify und iTunes")
    argumente = p.parse_args()
    wahl = argumente.befehl
    try:
        cfg = einstellungen()
        if argumente.ohne_musicbrainz:
            cfg.setdefault("suche", {})["musicbrainz"] = False
        befehle[wahl](cfg)
    except (Abbruch, ImportFehler, SpotifyFehler, PdfFehler, tabelle.TabellenFehler) as e:
        print(f"\nFehler: {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    raise SystemExit(main())
