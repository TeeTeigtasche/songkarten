"""Titel vergleichen und das Original-Erscheinungsjahr bestimmen (ohne Netzwerk)."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher

# Zusätze, die eine Wiederveröffentlichung oder Fassung beschreiben, nicht den Song.
_ZUSATZ = (
    r"(?:\d{4}\s*)?(?:digital(?:ly)?\s*)?re-?master(?:ed)?(?:\s*\d{4})?(?:\s*version)?"
    r"|(?:single|album|radio|original|mono|stereo)\s*(?:version|edit|mix)(?:\s*/.*)?"
    r"|radio edit|bonus track|mono|stereo|explicit"
    r"|from (?:the |[\"'“‘]).*|aus (?:dem |[\"'„‚]).*|\d{4} (?:mix|version)"
)
_KLAMMER = re.compile(rf"\s*[\(\[]\s*(?:{_ZUSATZ})\s*[\)\]]", re.I)
_STRICH = re.compile(rf"\s+[-–—]\s+(?:{_ZUSATZ})\s*$", re.I)
_FEAT = re.compile(r"\s*[\(\[]\s*(?:feat\.?|ft\.?|featuring|with)\s[^\)\]]*[\)\]]", re.I)
_FASSUNG = re.compile(
    r"\b(live|acoustic|akustik|unplugged|remix|karaoke|instrumental|demo|re-?recorded|taylor's version|sped up|slowed)\b",
    re.I,
)


def titel_saeubern(titel: str) -> str:
    """'Heroes - 2017 Remaster' -> 'Heroes'. Lässt den Titel nie leer werden."""
    neu = titel
    for _ in range(3):
        vorher = neu
        for muster in (_KLAMMER, _STRICH):
            neu = muster.sub("", neu)
        if neu == vorher:
            break
    return neu.strip() or titel.strip()


def suchtitel(titel: str) -> str:
    return _FEAT.sub("", titel_saeubern(titel)).strip() or titel.strip()


def ist_andere_fassung(titel: str) -> bool:
    return bool(_FASSUNG.search(titel))


def kartentext(titel: str, interpret: str) -> tuple[str, str]:
    """Kürzt für den Druck: kein "(feat. X)", wenn X schon beim Interpreten steht, und höchstens drei Namen."""
    m = _FEAT.search(titel)
    if m and normal(re.sub(r"^\W*(?:feat\.?|ft\.?|featuring|with)\s", "", m.group().strip(), flags=re.I)) in normal(interpret):
        titel = _FEAT.sub("", titel).strip() or titel
    namen = interpret.split(", ")
    return titel, interpret if len(namen) <= 4 else ", ".join(namen[:3]) + " u. a."


def normal(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold().replace("&", " and "))
    text = "".join(z for z in text if not unicodedata.combining(z))
    return " ".join(re.sub(r"[^\w\s]", "", text).split())


def aehnlich(a: str, b: str) -> float:
    a, b = normal(a), normal(b)
    if not a or not b:
        return 0.0
    return 1.0 if a == b else SequenceMatcher(None, a, b).ratio()


def kuenstler_passt(gesucht: str, gefunden: str) -> bool:
    g, f = normal(gesucht), normal(gefunden)
    if not g or not f:
        return False
    return f" {g} " in f" {f} " or f" {f} " in f" {g} " or aehnlich(g, f) >= 0.85


def titel_passt(gesucht: str, gefunden: str) -> bool:
    # Live-Fassung und Studiofassung sind verschiedene Aufnahmen.
    if ist_andere_fassung(gesucht) != ist_andere_fassung(gefunden):
        return False
    return aehnlich(suchtitel(gesucht), suchtitel(gefunden)) >= 0.88


@dataclass
class Treffer:
    id: str
    titel: str
    interpret: str
    dauer_ms: int = 0
    jahr: int | None = None


def bester_treffer(titel: str, interpret: str, dauer_ms: int, liste: list[Treffer]) -> Treffer | None:
    """Bester sicherer Treffer oder None. Lieber keiner als der falsche Song."""
    passend = []
    for t in liste:
        if not (titel_passt(titel, t.titel) and kuenstler_passt(interpret, t.interpret)):
            continue
        abweichung = abs(t.dauer_ms - dauer_ms) if t.dauer_ms and dauer_ms else 5_000
        if abweichung > 15_000:
            continue
        passend.append((abweichung, t))
    return min(passend, key=lambda p: p[0])[1] if passend else None


def jahr_aus(datum: str | None) -> int | None:
    m = re.match(r"(\d{4})", datum or "")
    jahr = int(m.group(1)) if m else 0
    return jahr if 1000 <= jahr <= 2100 else None


def jahr_bestimmen(
    quellen: dict[str, int | None], titel: str, sampler: bool = False, mit_mb: bool = True
) -> tuple[int | None, str, list[str]]:
    """Frühestes Jahr gewinnt, denn Neuauflagen sind immer jünger als das Original.

    Gibt (Jahr, Quelle, Gründe zum Nachprüfen) zurück.
    """
    bekannt = {q: j for q, j in quellen.items() if j}
    if not bekannt:
        return None, "", ["kein Jahr gefunden"]
    quelle = min(bekannt, key=lambda q: bekannt[q])
    jahr = bekannt[quelle]
    gruende = []
    # Bestätigt eine zweite Quelle das frühe Jahr, ist die Abweichung nur eine Neuauflage.
    einig = sum(j - jahr <= 1 for j in bekannt.values())
    if max(bekannt.values()) - jahr > 1 and einig < 2:
        gruende.append("Jahr uneinig: " + ", ".join(f"{q} {j}" for q, j in bekannt.items()))
    if not mit_mb:
        if len(bekannt) < 2:
            gruende.append(f"Jahr nur von {quelle}")
    elif not bekannt.get("MusicBrainz"):
        gruende.append("Jahr nicht durch MusicBrainz bestätigt")
        if sampler:
            gruende.append("Song stammt von einem Sampler")
    return jahr, quelle, gruende
