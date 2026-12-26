"""Druckbogen erzeugen: Seite 1 QR-Codes, Seite 2 passende Rückseiten, und so weiter."""
from __future__ import annotations

import io
import zipfile
from dataclasses import dataclass
from functools import lru_cache
from math import cos, pi, sin
from pathlib import Path

import segno
from abgleich import kartentext
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFError, TTFont
from reportlab.pdfgen.canvas import Canvas

ORDNER = Path(__file__).parent
SCHWARZ, WEISS, RAHMEN = HexColor("#111111"), HexColor("#ffffff"), HexColor("#14302b")
# Farbe je Jahrzehnt (2000er, 2010er, ..., 1990er), nur auf der Rückseite. Vorne wäre sie ein Hinweis auf das Jahr.
# Alle sind dunkel genug für weiße Schrift.
FARBEN = ["#2b66a8", "#6a4c93", "#b0323f", "#5b4636", "#4d5a66", "#4a6b2a", "#80600a", "#a34a16", "#a82e70", "#17705f"]
ALT = "#3a3a3a"  # alles vor 1930
GRUEN, CREME, ORANGE = "#14302b", "#f4ead5", "#ff7a45"  # Farben der App
EMOJIS = ORDNER / "oberflaeche/emojis.zip"
SYMBOLE = ("note", "kreuz", "stern", "herz", "krone", "blitz")
FELD = 3 * mm  # Abstand des Farbfelds zum Kartenrand, gleicht kleine Fehler beim Drucken und Schneiden aus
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


def symbol(c: Canvas, name: str, x: float, y: float, g: float, farbe) -> None:
    """Zeichnet ein Symbol mit Kantenlänge g, Mittelpunkt (x, y)."""
    c.saveState()
    c.translate(x - g / 2, y - g / 2)
    c.scale(g / 100, g / 100)
    c.setFillColor(farbe)
    c.setStrokeColor(farbe)
    p = c.beginPath()

    def vieleck(*punkte):
        p.moveTo(*punkte[0])
        for q in punkte[1:]:
            p.lineTo(*q)
        p.close()

    if name == "kreuz":
        vieleck((42, 0), (58, 0), (58, 56), (84, 56), (84, 72), (58, 72), (58, 100), (42, 100), (42, 72), (16, 72), (16, 56), (42, 56))
    elif name == "stern":
        vieleck(*[(50 + r * sin(pi * i / 5), 47 + r * cos(pi * i / 5)) for i, r in enumerate([52, 21] * 5)])
    elif name == "herz":
        p.moveTo(50, 6)
        p.curveTo(0, 44, -4, 92, 28, 92)
        p.curveTo(42, 92, 50, 80, 50, 74)
        p.curveTo(50, 80, 58, 92, 72, 92)
        p.curveTo(104, 92, 100, 44, 50, 6)
        p.close()
    elif name == "krone":
        vieleck((10, 12), (90, 12), (98, 78), (70, 50), (50, 92), (30, 50), (2, 78))
    elif name == "blitz":
        vieleck((60, 100), (14, 44), (44, 44), (36, 0), (86, 60), (54, 60))
    else:
        p.ellipse(8, 0, 34, 26)
        p.ellipse(60, 10, 34, 26)
        vieleck((34, 13), (42, 13), (42, 74), (86, 84), (86, 23), (94, 23), (94, 100), (34, 86))
    c.drawPath(p, stroke=0, fill=1)
    c.restoreState()


@lru_cache(maxsize=64)
def emoji_bild(code: str, farbig: bool) -> ImageReader:
    from PIL import Image  # kommt mit reportlab
    try:
        with zipfile.ZipFile(EMOJIS) as archiv:
            bild = Image.open(io.BytesIO(archiv.read(f"{code}.png"))).convert("RGBA")
    except (KeyError, OSError) as e:
        raise PdfFehler(f"Das Emoji {code} gibt es nicht.") from e
    return ImageReader(bild if farbig else bild.convert("LA").convert("RGBA"))


def kontrast(a: str, b: str) -> float:
    """Helligkeitskontrast zweier Farben nach WCAG, von 1 bis 21."""
    def hell(f: str) -> float:
        r, g, b = (k / 12.92 if k <= 0.04045 else ((k + 0.055) / 1.055) ** 2.4 for k in (int(f[i:i + 2], 16) / 255 for i in (1, 3, 5)))
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
    h, d = sorted((hell(a), hell(b)), reverse=True)
    return (h + 0.05) / (d + 0.05)


def schriftfarbe(grund: str) -> str:
    """Weiß oder fast Schwarz, je nachdem was auf dem Hintergrund besser lesbar ist."""
    return max(("#ffffff", "#111111"), key=lambda f: kontrast(f, grund))


def zeichenreihe(c: Canvas, namen: list[str], x: float, y: float, g: float, farbe, farbig: bool) -> None:
    """Symbole oder Emojis nebeneinander, Mitte bei (x, y). g ist die Kartengröße."""
    schritt = g * 0.14
    for i, name in enumerate(namen):
        mx = x + (i - (len(namen) - 1) / 2) * schritt
        if name in SYMBOLE:
            symbol(c, name, mx, y, g * 0.085, farbe)
        else:
            k = g * 0.108
            c.drawImage(emoji_bild(name, farbig), mx - k / 2, y - k / 2, k, k, mask="auto")


def vorderseite(c: Canvas, x: float, y: float, g: float, inhalt: str, zeichen: str | list[str] = "note", farbig: bool = True,
                grund: str | None = None) -> None:
    # Sehr helle eigene Farben wären als Rahmen auf Weiß kaum zu sehen.
    farbe = SCHWARZ if not farbig else HexColor(grund) if grund and kontrast(grund, "#ffffff") >= 3 else RAHMEN
    c.setStrokeColor(farbe)
    c.setLineWidth((0.9 if farbig else 0.3) * mm)
    c.roundRect(x + FELD, y + FELD, g - 2 * FELD, g - 2 * FELD, 4 * mm, stroke=1, fill=0)
    zeichenreihe(c, [zeichen] if isinstance(zeichen, str) else zeichen, x + g / 2, y + g * 0.125, g, farbe, farbig)
    matrix = [list(z) for z in segno.make(inhalt, error="m", micro=False).matrix]
    n = len(matrix)
    seite = g * 0.64
    modul = seite / n
    qx, qy = x + (g - seite) / 2, y + g * 0.24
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


def rueckseite(c: Canvas, x: float, y: float, g: float, song: dict, farbig: bool = True, gruen: bool = False,
               grund: str | None = None) -> None:
    mitte, innen = x + g / 2, g - 2 * FELD - 5 * mm
    jahr = int(song["jahr"])
    farbe = FARBEN[(jahr // 10) % 10] if jahr >= 1930 else ALT
    titel, interpret = kartentext(song["titel"], song["interpret"])
    if farbig:
        c.setFillColor(HexColor(grund or (GRUEN if gruen else farbe)))
        c.roundRect(x + FELD, y + FELD, g - 2 * FELD, g - 2 * FELD, 4 * mm, stroke=0, fill=1)
    text_farbe, jahr_farbe = (WEISS, WEISS) if farbig else (SCHWARZ, SCHWARZ)
    if farbig and grund:
        text_farbe = jahr_farbe = HexColor(schriftfarbe(grund))
    elif farbig and gruen:
        text_farbe, jahr_farbe = HexColor(CREME), HexColor(ORANGE)

    def block(text: str, schrift: str, start: float, oben: float, max_zeilen: int, farbe) -> None:
        """Zentrierter Text, dessen Mitte bei `oben` liegt."""
        zeilen, gr = umbrechen(text, schrift, start * g / (60 * mm), 6, innen, max_zeilen)
        c.setFillColor(farbe)
        c.setFont(schrift, gr)
        zeilenhoehe = gr * 1.18
        basis = oben + (len(zeilen) - 1) * zeilenhoehe / 2 - gr * 0.35
        for i, zeile in enumerate(zeilen):
            c.drawCentredString(mitte, basis - i * zeilenhoehe, zeile)

    block(interpret, "KarteFett", 12.5, y + g * 0.79, 3, text_farbe)
    block(str(jahr), "KarteFett", 46, y + g * 0.505, 1, jahr_farbe)
    block(titel, "Karte", 12.5, y + g * 0.22, 3, text_farbe)


def karten_pdf(ziel: Path, songs: list[dict], layout: Layout, inhalt, zeichen=lambda song: "note", farbig: bool = True,
              gruen: bool = False, farben: list[str] | None = None) -> int:
    """Eigene Farben wechseln sich von Karte zu Karte ab.

    Schreibt das PDF und gibt die Zahl der Blätter zurück. inhalt(song) liefert den QR-Text."""
    c = _leinwand(ziel, "Songkarten")
    seiten = [songs[i:i + layout.je_seite] for i in range(0, len(songs), layout.je_seite)]
    farben = farben or [None]
    for nr, gruppe in enumerate(seiten):
        # Vorne haben alle Karten denselben Rahmen, damit man sie nicht unterscheiden kann.
        layout.schnittmarken(c)
        for i, song in enumerate(gruppe):
            vorderseite(c, *layout.platz(i, False), layout.groesse, inhalt(song), zeichen(song), farbig, farben[0])
        c.showPage()
        c.translate(layout.versatz_x, layout.versatz_y)
        for i, song in enumerate(gruppe):
            rueckseite(c, *layout.platz(i, True), layout.groesse, song, farbig, gruen,
                       farben[(nr * layout.je_seite + i) % len(farben)])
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
