"""Abfragen bei Deezer, iTunes und MusicBrainz. Alle drei brauchen keinen Schlüssel."""
from __future__ import annotations

import time

import requests

from abgleich import Treffer, bester_treffer, ist_andere_fassung, jahr_aus, kuenstler_passt, suchtitel, titel_passt


class QuelleGestoert(Exception):
    """Dienst nicht erreichbar oder Limit erreicht. Der Song bleibt für später offen."""


class Dienst:
    def __init__(self, name: str, pause: float, agent: str):
        self.name, self.pause = name, pause
        self.sitzung = requests.Session()
        self.sitzung.headers["User-Agent"] = agent
        self._letzter = 0.0
        self._fehler = 0

    @property
    def aus(self) -> bool:
        return self._fehler >= 3

    def hole(self, url: str, **parameter) -> dict:
        if self.aus:
            raise QuelleGestoert(self.name)
        grund = ""
        for versuch in range(5):
            if versuch:
                time.sleep(wartezeit)
            wartezeit = 4 * 2 ** versuch  # 4, 8, 16, 32 Sekunden
            warten = self.pause - (time.monotonic() - self._letzter)
            if warten > 0:
                time.sleep(warten)
            try:
                antwort = self.sitzung.get(url, params=parameter, timeout=15)
                self._letzter = time.monotonic()
                grund = f"Status {antwort.status_code}"
                if antwort.status_code in (400, 404):  # Frage nicht verstanden oder nichts gefunden
                    self._fehler = 0
                    return {}
                if antwort.ok:
                    daten = antwort.json()
                    # Deezer meldet ein erreichtes Limit mit Status 200 und Code 4.
                    fehler = daten.get("error") if isinstance(daten, dict) else None
                    if not (isinstance(fehler, dict) and fehler.get("code") == 4):
                        self._fehler = 0
                        return daten
                    grund = "Abfragelimit erreicht"
                gewuenscht = antwort.headers.get("Retry-After", "")
                if gewuenscht.isdigit():
                    wartezeit = min(max(wartezeit, int(gewuenscht)), 60)
            except (requests.RequestException, ValueError) as e:
                self._letzter = time.monotonic()
                grund = f"{type(e).__name__}: {str(e)[:200]}"
        self._fehler += 1
        print(f"\n  {self.name} antwortet nicht ({grund}).")
        if self.aus:
            print(f"\n  {self.name} antwortet nicht mehr und wird für diesen Lauf übersprungen.")
        raise QuelleGestoert(self.name)


class Deezer(Dienst):
    BASIS = "https://api.deezer.com"

    def __init__(self, agent: str):
        super().__init__("Deezer", 0.15, agent)

    def finde(self, titel: str, interpret: str, dauer_ms: int, isrc: str) -> Treffer | None:
        if isrc:
            t = self.hole(f"{self.BASIS}/track/isrc:{isrc}")
            if t.get("id") and t.get("preview"):
                return self._treffer(t, jahr_aus(t.get("release_date")))
        # Ohne ISRC-Treffer: Suche. Nur Songs mit Vorschau helfen uns.
        such = f'artist:"{_ohne_anfuehrung(interpret)}" track:"{_ohne_anfuehrung(suchtitel(titel))}"'
        daten = self.hole(f"{self.BASIS}/search", q=such, limit=15).get("data") or []
        return bester_treffer(titel, interpret, dauer_ms, [self._treffer(t) for t in daten if t.get("preview")])

    @staticmethod
    def _treffer(t: dict, jahr: int | None = None) -> Treffer:
        return Treffer(str(t["id"]), t.get("title", ""), (t.get("artist") or {}).get("name", ""),
                       int(t.get("duration") or 0) * 1000, jahr)


class ITunes(Dienst):
    def __init__(self, agent: str, land: str):
        # Apple erlaubt etwa 20 Abfragen pro Minute.
        super().__init__("iTunes", 3.2, agent)
        self.land = land

    def finde(self, titel: str, interpret: str, dauer_ms: int) -> Treffer | None:
        daten = self.hole("https://itunes.apple.com/search", term=f"{interpret} {suchtitel(titel)}",
                          media="music", entity="song", limit=25, country=self.land).get("results") or []
        return bester_treffer(titel, interpret, dauer_ms, [
            Treffer(str(t["trackId"]), t.get("trackName", ""), t.get("artistName", ""),
                    int(t.get("trackTimeMillis") or 0), jahr_aus(t.get("releaseDate")))
            for t in daten if t.get("previewUrl") and t.get("trackId")
        ])


class MusicBrainz(Dienst):
    URL = "https://musicbrainz.org/ws/2/recording"

    def __init__(self, agent: str):
        super().__init__("MusicBrainz", 1.5, agent)

    def erstes_jahr(self, titel: str, interpret: str, isrc: str) -> int | None:
        jahre = []
        if isrc:
            for r in self._suche(f"isrc:{isrc}"):
                jahre.append(jahr_aus(r.get("first-release-date")))
        if ist_andere_fassung(titel):
            # Es zählt das Jahr genau dieser Live- oder Remix-Fassung. Eine Titelsuche fände auch andere.
            return min((j for j in jahre if j), default=None)
        # Cover zählen mit ihrem eigenen Jahr: Gesucht wird nur beim Interpreten der Karte.
        # Remaster haben eine eigene ISRC. Darum zusätzlich nach Titel + Interpret suchen.
        frage = (f'recording:"{_ohne_anfuehrung(suchtitel(titel))}" AND '
                 f'artist:"{_ohne_anfuehrung(interpret)}" AND status:official')
        for r in self._suche(frage):
            name = "".join(a.get("name", "") + a.get("joinphrase", "") for a in r.get("artist-credit") or [])
            bezeichnung = f"{r.get('title', '')} {r.get('disambiguation', '')}".strip()
            if not kuenstler_passt(interpret, name) or not titel_passt(titel, r.get("title", "")):
                continue
            if "live" in bezeichnung.casefold().split() and "live" not in titel.casefold():
                continue
            jahre.append(jahr_aus(r.get("first-release-date")))
        jahre = [j for j in jahre if j]
        return min(jahre) if jahre else None

    def _suche(self, frage: str) -> list[dict]:
        return self.hole(self.URL, query=frage, fmt="json", limit=50).get("recordings") or []


def _ohne_anfuehrung(text: str) -> str:
    return text.replace('"', " ").replace("\\", " ").strip()
