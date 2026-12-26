"""Karten-Sets: Aus ausgewählten Listen wird ein Ordner mit Songs und druckfertigen PDFs.

Jedes Set liegt in sets/<Name>/ mit set.json (Einstellungen und Songs) und zwei PDFs.
"""
from __future__ import annotations

import json
import random
import re
import shutil
import threading
import traceback
from pathlib import Path

import karten
import tabelle
from importieren import ImportFehler, dateien, lies_csv
from pdf import SYMBOLE, PdfFehler, karten_pdf
from quellen import ITunes

SETS = karten.ORDNER / "sets"
_DATEI = threading.RLock()  # Windows kann eine Datei nicht ersetzen, die gerade gelesen wird
_WINDOWS = {"con", "prn", "aux", "nul", *(f"{n}{i}" for n in ("com", "lpt") for i in range(1, 10))}


ANGABEN = ("name", "zeichen", "listen", "mischen", "stil", "farben")


class SetFehler(Exception):
    pass


def dateiname(text: str) -> str:
    """Name, der unter Windows und macOS als Ordner und Datei erlaubt ist."""
    name = " ".join(re.sub(r'[<>:"/\\|?*\x00-\x1f]', " ", text).split()).strip(". ")[:60].strip(". ")
    if not name or name.casefold().split(".")[0] in _WINDOWS:
        raise SetFehler("Bitte gib einen anderen Namen ein.")
    return name


# --- Listen (CSV) ---

def listen() -> list[dict]:
    karten.EXPORTE.mkdir(exist_ok=True)
    ergebnis = []
    for name, inhalt in dateien(karten.EXPORTE):
        try:
            songs = lies_csv(name, inhalt)
            ergebnis.append({"name": name, "anzahl": len(songs), "fehler": ""})
        except ImportFehler as e:
            ergebnis.append({"name": name, "anzahl": 0, "fehler": str(e)})
    return ergebnis


def liste_speichern(name: str, inhalt: bytes) -> list[str]:
    """Nimmt eine CSV oder eine ZIP mit CSVs an. Eine Liste mit gleichem Namen wird ersetzt."""
    import io
    import zipfile
    pfad = Path(name)
    if pfad.suffix.lower() == ".zip":
        try:
            with zipfile.ZipFile(io.BytesIO(inhalt)) as z:
                teile = [(Path(n).stem, z.read(n)) for n in z.namelist() if n.lower().endswith(".csv")]
        except zipfile.BadZipFile as e:
            raise SetFehler(f"{name} ist beschädigt.") from e
    elif pfad.suffix.lower() == ".csv":
        teile = [(pfad.stem, inhalt)]
    else:
        raise SetFehler(f"{name} ist keine CSV-Datei.")
    if not teile:
        raise SetFehler(f"In {name} ist keine CSV-Datei.")
    fertig = [(dateiname(n), i) for n, i in teile]
    for n, i in fertig:
        if not lies_csv(n, i):
            raise SetFehler(f"In {n} stehen keine Songs.")
    karten.EXPORTE.mkdir(exist_ok=True)
    for n, i in fertig:
        (karten.EXPORTE / f"{n}.csv").write_bytes(i)
    return [n for n, _ in fertig]


def liste_loeschen(name: str) -> None:
    pfad = karten.EXPORTE / f"{dateiname(name)}.csv"
    if not pfad.exists():
        raise SetFehler("Diese Liste steckt in einer ZIP-Datei. Lösche die ZIP im Ordner „playlists“.")
    pfad.unlink()


# --- Sets ---

def lade(name: str) -> dict:
    pfad = SETS / dateiname(name) / "set.json"
    if not pfad.exists():
        raise SetFehler(f"Das Set „{name}“ gibt es nicht.")
    with _DATEI:
        return json.loads(pfad.read_text(encoding="utf-8"))


def sichern(s: dict) -> None:
    ordner = SETS / dateiname(s["name"])
    ordner.mkdir(parents=True, exist_ok=True)
    neu = ordner / "set.neu"
    neu.write_text(json.dumps(s, ensure_ascii=False, indent=1), encoding="utf-8")
    with _DATEI:
        neu.replace(ordner / "set.json")


def alle() -> list[dict]:
    if not SETS.exists():
        return []
    with _DATEI:
        return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(SETS.glob("*/set.json"))]


def pdf_pfade(name: str) -> dict[str, Path]:
    n = dateiname(name)
    return {"farbig": SETS / n / f"{n} farbig.pdf", "schlicht": SETS / n / f"{n} schlicht.pdf"}


def uebersicht(s: dict) -> dict:
    druck, ausgelassen = karten.druckbar(s["songs"])
    return {k: s[k] for k in ANGABEN if k in s} | {
        "karten": len(druck), "ausgelassen": len(ausgelassen), "gesamt": len(s["songs"]),
        "offen": sum(not x["abgeglichen"] for x in s["songs"]), "pdf": all(p.exists() for p in pdf_pfade(s["name"]).values())}


def loeschen(name: str) -> None:
    lade(name)
    shutil.rmtree(SETS / dateiname(name))


def kennung(song: dict) -> str:
    return f"{song['titel']}\t{song['interpret']}"


def zusammenstellen(namen: list[str], altes: dict | None) -> list[dict]:
    """Songs der gewählten Listen ohne Doppelte. Schon gefundene Songs und deine Korrekturen werden übernommen."""
    vorhanden = dict(dateien(karten.EXPORTE)) if karten.EXPORTE.exists() else {}
    if fehlt := [n for n in namen if n not in vorhanden]:
        raise SetFehler("Diese Listen fehlen: " + ", ".join(fehlt))
    songs: list[dict] = []
    for n in namen:
        karten.zusammenfuehren(songs, lies_csv(n, vorhanden[n]), n)
    eigene = {s["kennung"]: s for s in altes["songs"]} if altes else {}
    bekannt: dict[str, dict] = {}
    for s in [x for t in alle() for x in t["songs"]] + tabelle.lesen(karten.SONGS):
        if s["itunes_id"] and s["abgeglichen"]:
            for k in karten.schluessel(s):
                bekannt.setdefault(k, s)
    fertig = []
    for s in songs:
        k = kennung(s)
        if k in eigene:
            s = {**eigene[k], "playlist": s["playlist"]}
        elif not s["itunes_id"] and (b := next((bekannt[x] for x in karten.schluessel(s) if x in bekannt), None)):
            s = {**s, **{f: b[f] for f in ("titel", "interpret", "itunes_id", "abgeglichen")},
                 "spotify_id": s["spotify_id"] or b["spotify_id"], "jahr": b["jahr"] or s["jahr"],
                 "pruefen": b["pruefen"], "jahr_quelle": b["jahr_quelle"]}
        fertig.append({**s, "kennung": k})
    return fertig


def drucken(s: dict, cfg: dict) -> int:
    druck, _ = karten.druckbar(s["songs"])
    pfade = pdf_pfade(s["name"])
    if not druck:
        for p in pfade.values():
            p.unlink(missing_ok=True)
        return 0
    if s["mischen"]:
        # Fester Startwert: Beim nächsten Erstellen liegen die Karten wieder am selben Platz.
        random.Random(s["name"]).shuffle(druck)
    url = cfg.get("app", {}).get("url", "").strip()
    for art, pfad in pfade.items():
        karten_pdf(pfad, druck, karten.layout_aus(cfg), lambda x: karten.qr_text(x, url), lambda x: s["zeichen"],
                   art == "farbig", s["stil"] == "gruen", s.get("farben") if s["stil"] == "eigen" else None)
    return len(druck)


def pruefe(angaben: dict, emojis: set[str]) -> dict:
    zeichen = [str(z) for z in angaben.get("zeichen") or ["note"]]
    if len(zeichen) > 3 or any(z not in SYMBOLE and z not in emojis for z in zeichen):
        raise SetFehler("Wähle ein bis drei Zeichen aus.")
    gewaehlt = [str(n) for n in angaben.get("listen") or []]
    if not gewaehlt:
        raise SetFehler("Kreuze mindestens eine Liste an.")
    stil = angaben.get("stil") if angaben.get("stil") in ("gruen", "bunt", "eigen") else "gruen"
    farben = [str(f).lower() for f in angaben.get("farben") or []]
    if len(farben) > 6 or not all(re.fullmatch(r"#[0-9a-f]{6}", f) for f in farben) or stil == "eigen" and not farben:
        raise SetFehler("Wähle ein bis sechs Farben aus.")
    return {"name": dateiname(str(angaben.get("name", ""))), "zeichen": zeichen, "listen": gewaehlt,
            "mischen": bool(angaben.get("mischen", True)), "stil": stil, "farben": farben}


class Auftrag:
    """Ein Set im Hintergrund erstellen. Es läuft immer nur einer."""

    def __init__(self):
        self.sperre = threading.Lock()
        self.stopp = threading.Event()
        self.stand = {"laeuft": False, "name": "", "fertig": 0, "gesamt": 0, "titel": "", "fehler": "", "meldung": "", "nr": 0}

    def starte(self, angaben: dict, neu: bool, itunes=None) -> None:
        with self.sperre:
            if self.stand["laeuft"]:
                raise SetFehler("Es wird gerade schon ein Set erstellt.")
            ordner = SETS / angaben["name"]
            if neu and (ordner / "set.json").exists():
                raise SetFehler(f"Ein Set „{angaben['name']}“ gibt es schon. Nimm einen anderen Namen.")
            altes = None if neu else lade(angaben["name"])
            satz = {**angaben, "songs": zusammenstellen(angaben["listen"], altes)}
            if altes:
                satz["name"] = altes["name"]
            sichern(satz)
            self.stopp.clear()
            self.stand.update(laeuft=True, name=satz["name"], fertig=0, gesamt=0, titel="", fehler="", meldung="", nr=self.stand["nr"] + 1)
        threading.Thread(target=self._lauf, args=(satz, itunes), daemon=True).start()

    def _lauf(self, satz: dict, itunes) -> None:
        try:
            cfg = karten.einstellungen()
            suche = cfg.get("suche", {})
            itunes = itunes or ITunes(f"Songkarten/0.2 ({suche.get('kontakt') or 'privates Bastelprojekt'})", suche.get("land", "DE"))
            offen = [s for s in satz["songs"] if not s["abgeglichen"]]
            self.stand["gesamt"] = len(offen)
            for n, song in enumerate(offen, 1):
                if self.stopp.is_set() or getattr(itunes, "aus", False):
                    break
                self.stand["titel"] = song["titel"].split(karten.WAHL)[0]
                karten.ergaenzen(song, itunes, None)
                self.stand["fertig"] = n
                if n % 10 == 0:
                    sichern(satz)
            sichern(satz)
            self.stand["titel"] = "PDFs werden erstellt"
            anzahl = drucken(satz, cfg)
            rest = sum(not s["abgeglichen"] for s in satz["songs"])
            if getattr(itunes, "aus", False):
                self.stand["fehler"] = f"iTunes antwortet gerade nicht. {rest} Songs fehlen noch. Prüfe das Internet und klicke später auf „Weitersuchen“."
            elif self.stopp.is_set():
                self.stand["meldung"] = f"Angehalten. {anzahl} Karten sind fertig, {rest} Songs fehlen noch."
            else:
                self.stand["meldung"] = f"„{satz['name']}“ ist fertig: {anzahl} Karten."
        except (karten.Abbruch, PdfFehler, SetFehler) as e:
            self.stand["fehler"] = str(e)
        except Exception as e:  # noqa: BLE001 – das Fenster soll den Fehler zeigen statt stehen zu bleiben
            traceback.print_exc()
            self.stand["fehler"] = f"Unerwarteter Fehler: {type(e).__name__}: {e}"
        finally:
            self.stand["laeuft"] = False


def songs_aendern(name: str, aenderungen: list[dict]) -> dict:
    s = lade(name)
    nach = {x["kennung"]: x for x in s["songs"]}
    for a in aenderungen:
        ziel = nach.get(a.get("kennung"))
        if not ziel:
            continue
        jahr = str(a.get("jahr", ziel["jahr"])).strip()
        if jahr and not karten.jahr_aus(jahr) or len(jahr) > 4:
            raise SetFehler(f"„{jahr}“ ist kein gültiges Jahr.")
        titel, interpret = (str(a.get(f, ziel[f])).strip() for f in ("titel", "interpret"))
        if not titel or not interpret:
            raise SetFehler("Titel und Interpret dürfen nicht leer sein.")
        if (titel, interpret) != (ziel["titel"], ziel["interpret"]) and not ziel["itunes_id"]:
            ziel["abgeglichen"] = ""  # mit dem neuen Namen noch einmal suchen
        if jahr != ziel["jahr"]:
            ziel["pruefen"] = "; ".join(g for g in ziel["pruefen"].split("; ") if not g.lower().startswith(("jahr", "früheres jahr", "kein jahr")))
        ziel.update(titel=titel, interpret=interpret, jahr=jahr, drucken="ja" if a.get("drucken", ziel["drucken"] == "ja") else "nein")
    drucken(s, karten.einstellungen())
    sichern(s)
    return s
