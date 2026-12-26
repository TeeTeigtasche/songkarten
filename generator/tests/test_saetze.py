import json
import shutil
import sys
import tempfile
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import karten
import saetze
import tabelle
from abgleich import Treffer
from pdf import schriftfarbe


class Quelle:
    aus = False

    def __init__(self):
        self.fragen = []

    def finde(self, titel, interpret, dauer):
        self.fragen.append(titel)
        return None if titel == "Fehlt" else Treffer(str(100 + len(self.fragen)), titel, interpret)


class Saetze(unittest.TestCase):
    def setUp(self):
        self.ordner = Path(tempfile.mkdtemp())
        self.alt = karten.EXPORTE, karten.SONGS, saetze.SETS
        karten.EXPORTE, karten.SONGS, saetze.SETS = self.ordner / "playlists", self.ordner / "songs.xlsx", self.ordner / "sets"
        saetze.liste_speichern("a.csv", "Titel;Interpret;Jahr;iTunes-ID\nEins;X;1990;77\nZwei;X;1991;\n".encode())
        saetze.liste_speichern("b.csv", "Titel;Interpret;Jahr\nZwei;X;1991\nDrei | Drei!;Y | Z;1818\nFehlt;Y;2000\n".encode())
        self.quelle, self.auftrag = Quelle(), saetze.Auftrag()

    def tearDown(self):
        karten.EXPORTE, karten.SONGS, saetze.SETS = self.alt
        shutil.rmtree(self.ordner)

    def baue(self, name="Set", listen=("a", "b"), neu=True, zeichen=("kreuz", "1f54a")):
        self.auftrag.starte(saetze.pruefe({"name": name, "listen": listen, "zeichen": list(zeichen), "stil": "gruen"}, {"1f54a"}), neu, self.quelle)
        while self.auftrag.stand["laeuft"]:
            time.sleep(.01)
        self.assertEqual(self.auftrag.stand["fehler"], "")
        return saetze.lade(name)

    def test_mehrere_listen_und_sets(self):
        s = self.baue()
        self.assertEqual([x["titel"] for x in s["songs"]], ["Eins", "Zwei", "Drei", "Fehlt"])
        self.assertEqual(self.quelle.fragen, ["Zwei", "Drei", "Fehlt"])  # Eins hatte schon eine ID
        self.assertEqual(saetze.uebersicht(s)["karten"], 3)
        self.assertTrue(all(p.stat().st_size > 1000 for p in saetze.pdf_pfade("Set").values()))
        self.baue("Zweites", ["b"])
        self.assertEqual(self.quelle.fragen[3:], ["Fehlt"])  # der Rest ist aus dem ersten Set bekannt
        with self.assertRaises(saetze.SetFehler):
            self.baue("Set")
        saetze.loeschen("Zweites")
        self.assertEqual(len(saetze.alle()), 1)

    def test_korrekturen_bleiben(self):
        s = self.baue()
        saetze.songs_aendern("Set", [{"kennung": s["songs"][0]["kennung"], "titel": "Eins neu", "jahr": "1985", "drucken": True},
                                     {"kennung": s["songs"][1]["kennung"], "drucken": False}])
        s = self.baue(listen=["b", "a"], neu=False)
        nach = {x["titel"]: x for x in s["songs"]}
        self.assertEqual((nach["Eins neu"]["jahr"], nach["Zwei"]["drucken"]), ("1985", "nein"))
        with self.assertRaises(saetze.SetFehler):
            saetze.songs_aendern("Set", [{"kennung": s["songs"][0]["kennung"], "jahr": "99"}])

    def test_alte_songs_xlsx_wird_genutzt(self):
        tabelle.schreiben(karten.SONGS, [{**{k: "" for k in tabelle.SPALTEN}, "titel": "Zwei", "interpret": "X", "jahr": "1989", "itunes_id": "5", "abgeglichen": "ja"}])
        s = self.baue(listen=["a"])
        self.assertEqual((s["songs"][1]["itunes_id"], s["songs"][1]["jahr"], self.quelle.fragen), ("5", "1989", []))

    def test_eigene_farben(self):
        s = self.baue()
        s.pop("farben")  # Set aus der Version davor
        saetze.sichern(s)
        self.assertNotIn("farben", saetze.uebersicht(saetze.lade("Set")))
        basis = {"name": "Set", "listen": ["a"], "zeichen": ["kreuz"], "stil": "eigen"}
        self.assertEqual(saetze.pruefe({**basis, "farben": ["#FFEE00"]}, set())["farben"], ["#ffee00"])
        for falsch in ([], ["rot"], ["#12345"], ["#123456"] * 7):
            with self.assertRaises(saetze.SetFehler):
                saetze.pruefe({**basis, "farben": falsch}, set())
        self.assertEqual((schriftfarbe("#ffee00"), schriftfarbe("#7a1f3d")), ("#111111", "#ffffff"))

    def test_namen(self):
        self.assertEqual(saetze.dateiname(" ../Alt/Neu: 1? "), "Alt Neu 1")
        for boese in ("", "..", "CON", "nul.txt", "???"):
            with self.assertRaises(saetze.SetFehler):
                saetze.dateiname(boese)
        for falsch in ({"zeichen": ["../x"]}, {"listen": []}, {"zeichen": ["kreuz"] * 4}):
            with self.assertRaises(saetze.SetFehler):
                saetze.pruefe({"name": "a", "listen": ["a"], "zeichen": ["kreuz"], **falsch}, set())


if __name__ == "__main__":
    unittest.main()
