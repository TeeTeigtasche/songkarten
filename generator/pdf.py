"""Druckbogen erzeugen: Seite 1 QR-Codes, Seite 2 passende Rückseiten, und so weiter."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import segno
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFError, TTFont
from reportlab.pdfgen.canvas import Canvas

ORDNER = Path(__file__).parent
SCHWARZ = HexColor("#111111")
# Farbe je Jahrzehnt, nur auf der Rückseite. Vorne wäre sie ein Hinweis auf das Jahr.
FARBEN = ["#8d5a2b", "#b23a48", "#d1495b", "#e07a1f", "#c79a00", "#4c956c", "#1f8a8a", "#2f6fb0", "#6a4c93", "#a83f8f"]
RAND = 8 * mm  # Druckerrand, der frei bleiben muss


class PdfFehler(Exception):
    pass


@dataclass
class Layout:
    groesse: float
    abstand: float = 0
    duplex: str = "lange_kante"
    versatz_x: float = 0
    versatz_y: float = 0

    def __post_init__(self):
        breite, hoehe = A4
        schritt = self.groesse + self.abstand
        if self.groesse < 35 * mm:
            raise PdfFehler("groesse_mm muss mindestens 35 sein, sonst wird der QR-Code zu klein.")
        if self.abstand < 0:
            raise PdfFehler("abstand_mm darf nicht negativ sein.")
        if self.duplex not in ("lange_kante", "kurze_kante"):
            raise PdfFehler('duplex muss "lange_kante" oder "kurze_kante" sein.')
        self.spalten = int((breite - 2 * RAND + self.abstand + 0.01) // schritt)
        self.zeilen = int((hoehe - 2 * RAND + self.abstand + 0.01) // schritt)
        if not self.spalten or not self.zeilen:
            raise PdfFehler("groesse_mm ist zu groß für A4.")
        self.x0 = (breite - self.spalten * schritt + self.abstand) / 2
        self.y0 = (hoehe - self.zeilen * schritt + self.abstand) / 2

    @property
    def je_seite(self) -> int:
        return self.spalten * self.zeilen

    def platz(self, i: int, rueckseite: bool) -> tuple[float, float]:
        """Linke untere Ecke von Karte i. Platz 0 liegt vorne oben links."""
        zeile, spalte = divmod(i, self.spalten)
        if rueckseite:
            if self.duplex == "lange_kante":
                spalte = self.spalten - 1 - spalte
            else:
                zeile = self.zeilen - 1 - zeile
        schritt = self.groesse + self.abstand
        x = self.x0 + spalte * schritt
        y = self.y0 + (self.zeilen - 1 - zeile) * schritt
        return x, y

    def schnittmarken(self, c: Canvas) -> None:
        """Marken nur im Blattrand, damit nach dem Schneiden nichts auf der Karte bleibt."""
        breite, hoehe = A4
        schritt = self.groesse + self.abstand
        luft, laenge = 1.5 * mm, 5 * mm
        c.setStrokeColor(SCHWARZ)
        c.setLineWidth(0.25)
        for n, start, quer in ((self.spalten, self.x0, False), (self.zeilen, self.y0, True)):
            for i in range(n):
                for k in (start + i * schritt, start + i * schritt + self.groesse):
                    if quer:
                        c.line(self.x0 - luft - laenge, k, self.x0 - luft, k)
                        c.line(breite - self.x0 + luft, k, breite - self.x0 + luft + laenge, k)
                    else:
                        c.line(k, self.y0 - luft - laenge, k, self.y0 - luft)
                        c.line(k, hoehe - self.y0 + luft, k, hoehe - self.y0 + luft + laenge)


def schriften_laden(eigene: str = "") -> None:
    normal, fett = ORDNER / "schriften/DejaVuSansCondensed.ttf", ORDNER / "schriften/DejaVuSansCondensed-Bold.ttf"
    try:
        pdfmetrics.registerFont(TTFont("Karte", eigene or str(normal)))
        pdfmetrics.registerFont(TTFont("KarteFett", eigene or str(fett)))
    except TTFError as e:
        raise PdfFehler(f"Die Schrift {eigene} lässt sich nicht verwenden: {e}") from e


def fehlende_zeichen(text: str) -> set[str]:
    zeichen = pdfmetrics.getFont("KarteFett").face.charToGlyph
    return {z for z in text if not z.isspace() and ord(z) not in zeichen}


def umbrechen(text: str, schrift: str, start: float, minimum: float, breite: float, max_zeilen: int) -> tuple[list[str], float]:
    """Größte Schrift, bei der der Text in max_zeilen passt. Zur Not mit Auslassungspunkten."""
    def passt(s: str, g: float) -> bool:
        return pdfmetrics.stringWidth(s, schrift, g) <= breite

    groesse = start
    while True:
        zeilen, aktuell, ok = [], "", True
        for wort in text.split():
            probe = f"{aktuell} {wort}".strip()
            if passt(probe, groesse):
                aktuell = probe
                continue
            if aktuell:
                zeilen.append(aktuell)
            aktuell = wort
            ok = ok and passt(wort, groesse)
        zeilen.append(aktuell)
        if ok and len(zeilen) <= max_zeilen:
            return zeilen, groesse
        if groesse <= minimum:
            break
        groesse = max(minimum, groesse - 0.5)
    gekuerzt = []
    for i, zeile in enumerate(zeilen[:max_zeilen]):
        voll = passt(zeile, minimum) and not (i == max_zeilen - 1 and len(zeilen) > max_zeilen)
        if not voll:
            while zeile and not passt(zeile + "…", minimum):
                zeile = zeile[:-1]
            zeile = zeile.rstrip() + "…"
        gekuerzt.append(zeile)
    return gekuerzt, minimum


def vorderseite(c: Canvas, x: float, y: float, g: float, inhalt: str) -> None:
    matrix = [list(z) for z in segno.make(inhalt, error="m", micro=False).matrix]
    n = len(matrix)
    seite = g * 0.72
    modul = seite / n
    qx, qy = x + (g - seite) / 2, y + (g - seite) / 2
    pfad = c.beginPath()
    for z, reihe in enumerate(matrix):
        s = 0
        while s < n:
            if not reihe[s]:
                s += 1
                continue
            start = s
            while s < n and reihe[s]:
                s += 1
            pfad.rect(qx + start * modul, qy + (n - 1 - z) * modul, (s - start) * modul, modul)
    c.setFillColor(HexColor("#000000"))
    c.drawPath(pfad, stroke=0, fill=1)


def rueckseite(c: Canvas, x: float, y: float, g: float, song: dict) -> None:
    mitte, innen = x + g / 2, g * 0.84
    jahr = int(song["jahr"])

    def block(text: str, schrift: str, start: float, oben: float, max_zeilen: int, farbe) -> None:
        """Zentrierter Text, dessen Mitte bei `oben` liegt."""
        zeilen, gr = umbrechen(text, schrift, start * g / (60 * mm), 6, innen, max_zeilen)
        c.setFillColor(farbe)
        c.setFont(schrift, gr)
        zeilenhoehe = gr * 1.18
        basis = oben + (len(zeilen) - 1) * zeilenhoehe / 2 - gr * 0.35
        for i, zeile in enumerate(zeilen):
            c.drawCentredString(mitte, basis - i * zeilenhoehe, zeile)

    block(song["interpret"], "KarteFett", 13, y + g * 0.82, 3, SCHWARZ)
    block(str(jahr), "KarteFett", 46, y + g * 0.50, 1, HexColor(FARBEN[(jahr // 10) % 10]))
    block(song["titel"], "Karte", 13, y + g * 0.19, 3, SCHWARZ)


def karten_pdf(ziel: Path, songs: list[dict], layout: Layout, inhalt) -> int:
    """Schreibt das PDF und gibt die Zahl der Blätter zurück. inhalt(song) liefert den QR-Text."""
    c = _leinwand(ziel, "Songkarten")
    seiten = [songs[i:i + layout.je_seite] for i in range(0, len(songs), layout.je_seite)]
    for gruppe in seiten:
        layout.schnittmarken(c)
        for i, song in enumerate(gruppe):
            vorderseite(c, *layout.platz(i, False), layout.groesse, inhalt(song))
        c.showPage()
        c.translate(layout.versatz_x, layout.versatz_y)
        for i, song in enumerate(gruppe):
            rueckseite(c, *layout.platz(i, True), layout.groesse, song)
        c.showPage()
    _sichern(c, ziel)
    return len(seiten)


def test_pdf(ziel: Path, layout: Layout) -> None:
    """Ein Blatt zum Prüfen von Wendeart und Versatz, ohne QR-Codes."""
    c = _leinwand(ziel, "Testseite")
    for hinten in (False, True):
        if hinten:
            c.translate(layout.versatz_x, layout.versatz_y)
        else:
            layout.schnittmarken(c)
        for i in range(layout.je_seite):
            x, y = layout.platz(i, hinten)
            g = layout.groesse
            c.setStrokeColor(SCHWARZ)
            c.setLineWidth(0.4)
            c.rect(x, y, g, g)
            c.line(x + g / 2 - 5 * mm, y + g / 2, x + g / 2 + 5 * mm, y + g / 2)
            c.line(x + g / 2, y + g / 2 - 5 * mm, x + g / 2, y + g / 2 + 5 * mm)
            c.setFillColor(SCHWARZ)
            c.setFont("KarteFett", 20)
            c.drawCentredString(x + g / 2, y + g * 0.68, str(i + 1))
            c.setFont("Karte", 9)
            c.drawCentredString(x + g / 2, y + g * 0.24, "Rückseite" if hinten else "Vorderseite")
        c.showPage()
    _sichern(c, ziel)


def _leinwand(ziel: Path, titel: str) -> Canvas:
    c = Canvas(str(ziel), pagesize=A4)
    c.setTitle(titel)
    c.setViewerPreference("PrintScaling", "None")
    return c


def _sichern(c: Canvas, ziel: Path) -> None:
    try:
        c.save()
    except PermissionError as e:
        raise PdfFehler(f"{ziel.name} ist noch geöffnet. Bitte schließen und erneut starten.") from e
