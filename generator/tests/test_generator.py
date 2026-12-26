"""Start im Ordner generator:  python -m unittest discover tests"""
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import requests
from reportlab.lib.units import mm

import karten
import tabelle
from abgleich import Treffer, bester_treffer, jahr_bestimmen, kartentext, titel_saeubern
from importieren import dateien, lies_csv
from pdf import FARBEN, Layout, schriften_laden, umbrechen
from quellen import ITunes, MusicBrainz, QuelleGestoert
from spotify import lies_eintrag, playlist_id


class Titel(unittest.TestCase):
    def test_zusaetze_weg(self):
        for roh, sauber in {
            "Heroes - 2017 Remaster": "Heroes", "Africa (Remastered 2018)": "Africa",
            "Song - Remastered": "Song", "Song - Radio Edit": "Song", "Let It Go - From \"Frozen\"/Soundtrack": "Let It Go",
            "Bohemian Rhapsody - Remastered 2011": "Bohemian Rhapsody", "Song - Single Version": "Song",
            # Gehört zum Titel oder zur Fassung und bleibt:
            "Hurt - Live": "Hurt - Live", "Anti-Hero": "Anti-Hero", "(I Can't Get No) Satisfaction": "(I Can't Get No) Satisfaction",
            "Hey (From Now On)": "Hey (From Now On)", "1979": "1979", "Mono": "Mono",
        }.items():
            self.assertEqual(titel_saeubern(roh), sauber)


class Suche(unittest.TestCase):
    def test_richtige_aufnahme(self):
        liste = [Treffer("1", "Creep (Live)", "Radiohead", 239000), Treffer("2", "Creep", "Karaoke Stars", 239000),
                 Treffer("3", "Creep", "Radiohead", 238000), Treffer("4", "Creep", "Radiohead", 300000)]
        self.assertEqual(bester_treffer("Creep", "Radiohead", 239000, liste).id, "3")

    def test_lieber_keiner(self):
        self.assertIsNone(bester_treffer("Creep", "Radiohead", 239000, [Treffer("1", "Creep", "TLC", 239000)]))


class Jahr(unittest.TestCase):
    def test_remaster(self):
        jahr, quelle, gruende = jahr_bestimmen({"Spotify": 2011, "MusicBrainz": 1975, "iTunes": 1975}, "Bohemian Rhapsody")
        self.assertEqual((jahr, quelle), (1975, "MusicBrainz"))
        self.assertEqual(gruende, [])
        self.assertTrue(any("uneinig" in g for g in jahr_bestimmen({"Spotify": 2011, "MusicBrainz": 1975}, "X")[2]))

    def test_einig(self):
        self.assertEqual(jahr_bestimmen({"Spotify": 1999, "MusicBrainz": 1999}, "X")[2], [])

    def test_leer(self):
        self.assertIsNone(jahr_bestimmen({"Spotify": None}, "X")[0])


class SpotifyDaten(unittest.TestCase):
    def test_link(self):
        i = "37i9dQZF1DXcBWIGoYBM5M"
        for link in (f"https://open.spotify.com/playlist/{i}?si=abc", f"https://open.spotify.com/intl-de/playlist/{i}", f"spotify:playlist:{i}", i):
            self.assertEqual(playlist_id(link), i)

    def test_eintrag(self):
        t = {"type": "track", "name": "A", "id": "x" * 22, "artists": [{"name": "B"}, {"name": "C"}], "duration_ms": 5,
             "external_ids": {"isrc": "de1"}, "album": {"release_date": "1999-01-01", "album_type": "compilation"}}
        s = lies_eintrag(t)
        self.assertEqual((s["interpret"], s["isrc"], s["sampler"]), ("B, C", "DE1", True))
        self.assertIsNone(lies_eintrag({**t, "type": "episode"}))
        self.assertIsNone(lies_eintrag(None))


def song(**k):
    return {**{s: "" for s in tabelle.SPALTEN}, "drucken": "ja", "titel": "A", "interpret": "B", **k}


class Import(unittest.TestCase):
    ID = "4uLU6hMCjMI75M1A2tKUQC"

    def test_exportify_deutsch(self):
        text = ('"Track-URI","Track-Name","Künstler-URI(s)","Künstlername(n)","Veröffentlichungsdatum des Albums","Track-Dauer (ms)","ISRC"\r\n'
                f'"spotify:track:{self.ID}","Hallo, ""Welt""","x","Tyler\\, The Creator, Ärzte","1987-11-12","213573","gbarl9300135"\r\n')
        s = lies_csv("x", text.encode())[0]
        self.assertEqual((s["titel"], s["interpret"], s["spotify_id"], s["isrc"], s["dauer_ms"], s["album_datum"]),
                         ('Hallo, "Welt"', "Tyler, The Creator, Ärzte", self.ID, "GBARL9300135", 213573, "1987-11-12"))

    def test_exportify_net_und_tunemymusic(self):
        a = lies_csv("a", f"Track URI,ISRC,Track Name,Album Name,Artist Name(s),Release Date,Duration (ms)\nspotify:track:{self.ID},I1,T,Al,A;B,1999,5\n".encode("utf-8-sig"))
        b = lies_csv("b", f"Track name,Artist name,Album,Playlist name,Type,ISRC,Spotify - id\nT,A,Al,P,Playlist,I1,{self.ID}\n".encode())
        self.assertEqual((a[0]["interpret"], a[0]["dauer_ms"], a[0]["album_datum"]), ("A, B", 5, "1999"))
        self.assertEqual((b[0]["titel"], b[0]["interpret"], b[0]["spotify_id"], b[0]["isrc"]), ("T", "A", self.ID, "I1"))

    def test_vorgegebenes_jahr(self):
        s = lies_csv("x", "Titel;Interpret;Jahr\nA;B;1982\n".encode("utf-8-sig"))[0]
        songs = []
        karten.zusammenfuehren(songs, [s], "alt")
        karten.ergaenzen(songs[0], Fest(Treffer("6", "A", "B", 0, 1980)), None)
        self.assertEqual((songs[0]["jahr"], songs[0]["pruefen"]), ("1982", "früheres Jahr gefunden: iTunes 1980"))

    def test_alte_liste_mit_deezer_hinweis(self):
        s = song(jahr="1982", itunes_id="6", pruefen="früheres Jahr gefunden: iTunes 1980; nicht erreichbar: Deezer – später „abgleich“ erneut starten")
        karten.ergaenzen(s, Fest(AssertionError("keine Abfrage nötig")), None)
        self.assertEqual((s["pruefen"], s["abgeglichen"]), ("früheres Jahr gefunden: iTunes 1980", "ja"))

    def test_zip(self):
        with tempfile.TemporaryDirectory() as d:
            with zipfile.ZipFile(Path(d) / "alle.zip", "w") as z:
                z.writestr("party.csv", "Titel;Interpret\nA;B\n")
                z.writestr("saved_albums.csv", "x")
            self.assertEqual([n for n, _ in dateien(Path(d))], ["party"])
            self.assertEqual(lies_csv(*dateien(Path(d))[0])[0]["titel"], "A")


class Tabelle(unittest.TestCase):
    def test_hin_und_zurueck(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "songs.xlsx"
            alt = [song(titel="7/11", jahr="1989", itunes_id="0123"), song(titel="=1+1", pruefen="kein Ton: x")]
            tabelle.schreiben(p, alt)
            self.assertEqual(tabelle.lesen(p), alt)

    def test_korrekturen_bleiben(self):
        neu = {"titel": "A - 2011 Remaster", "interpret": "B", "spotify_id": "x" * 22, "isrc": "", "dauer_ms": 1,
               "album_datum": "2011", "sampler": False}
        songs = [song(jahr="1970", spotify_id="x" * 22)]
        self.assertEqual(karten.zusammenfuehren(songs, [neu], "1"), (0, []))
        self.assertEqual(songs[0]["jahr"], "1970")
        self.assertEqual(karten.zusammenfuehren(songs, [{**neu, "spotify_id": "y" * 22}], "1"), (0, ["B – A - 2011 Remaster"]))


class Fest:
    def __init__(self, wert):
        self.wert = wert

    def finde(self, *_):
        if isinstance(self.wert, Exception):
            raise self.wert
        return self.wert

    erstes_jahr = finde


class Abgleich(unittest.TestCase):
    def test_vollstaendig(self):
        s = song(album_datum="2011-01-01")
        karten.ergaenzen(s, Fest(Treffer("5", "A", "B", 0, 2011)), Fest(1975))
        self.assertEqual((s["jahr"], s["itunes_id"], s["abgeglichen"]), ("1975", "5", "ja"))

    def test_ohne_musicbrainz(self):
        s = song(album_datum="2011")
        karten.ergaenzen(s, Fest(Treffer("6", "A", "B", 0, 1975)), None)
        self.assertEqual((s["jahr"], s["abgeglichen"], s["pruefen"]), ("1975", "ja", "Jahr uneinig: Spotify 2011, iTunes 1975"))
        s = song(album_datum="2011")
        karten.ergaenzen(s, Fest(Treffer("6", "A", "B")), None)
        self.assertEqual((s["jahr"], s["pruefen"]), ("2011", "Jahr nur von Spotify"))

    def test_handjahr_bleibt(self):
        s = song(jahr="1969")
        karten.ergaenzen(s, Fest(None), Fest(1950))
        self.assertEqual(s["jahr"], "1969")
        self.assertIn("kein Ton", s["pruefen"])

    def test_stoerung_bleibt_offen(self):
        s = song(album_datum="2011")
        karten.ergaenzen(s, Fest(None), Fest(QuelleGestoert("MB")))
        self.assertEqual((s["jahr"], s["abgeglichen"]), ("", ""))
        # Zweiter Lauf: Das iTunes-Jahr darf nicht verloren gehen, die vorhandene ID bleibt.
        s["itunes_id"] = "7"
        karten.ergaenzen(s, Fest(Treffer("8", "A", "B", 0, 1975)), Fest(None))
        self.assertEqual((s["jahr"], s["itunes_id"], s["abgeglichen"]), ("1975", "7", "ja"))


class Netz(unittest.TestCase):
    def dienst(self, *antworten):
        d = ITunes("test", "DE")
        d.pause = 0
        d.sitzung.get = Mock(side_effect=[a if isinstance(a, Exception) else Mock(status_code=a, ok=a < 400, headers={"Retry-After": "9"}, json=lambda: {"ok": 1}) for a in antworten])
        return d

    def test_erholt_sich(self):
        with patch("quellen.time.sleep") as schlaf:
            self.assertEqual(self.dienst(503, requests.ConnectionError("weg"), 200).hole("u"), {"ok": 1})
        self.assertEqual([a.args[0] for a in schlaf.call_args_list], [9, 8])

    def test_gibt_auf_und_nennt_grund(self):
        with patch("quellen.time.sleep"), patch("builtins.print") as druck, self.assertRaises(QuelleGestoert):
            self.dienst(*[503] * 5).hole("u")
        self.assertIn("503", druck.call_args_list[0].args[0])


class JahrDerFassung(unittest.TestCase):
    """Entscheidung: Bei Covern, Live-Versionen und Remixes zählt das Jahr dieser Fassung."""

    def mb(self, antworten):
        dienst = MusicBrainz("test")
        self.fragen = []
        dienst._suche = lambda frage: self.fragen.append(frage) or (antworten[0] if frage.startswith("isrc") else antworten[1])
        return dienst

    def test_cover(self):
        def aufnahme(name, jahr):
            return {"title": "Hurt", "artist-credit": [{"name": name}], "first-release-date": jahr}
        mb = self.mb([[], [aufnahme("Nine Inch Nails", "1994-03-08"), aufnahme("Johnny Cash", "2002-11-05")]])
        self.assertEqual(mb.erstes_jahr("Hurt", "Johnny Cash", ""), 2002)

    def test_live(self):
        mb = self.mb([[{"title": "Lied", "first-release-date": "2005"}], [{"title": "Lied (Live)", "first-release-date": "1990"}]])
        self.assertEqual(mb.erstes_jahr("Lied - Live", "Band", "X"), 2005)
        self.assertEqual(self.fragen, ["isrc:X"])


class AlteLieder(unittest.TestCase):
    def test_ausweich_interpreten(self):
        class NurB:
            fragen = []

            def finde(self, titel, interpret, dauer):
                self.fragen.append((titel, interpret))
                return Treffer("9", titel, interpret) if (titel, interpret) == ("T2", "B") else None
        quelle = lies_csv("x", "Titel;Interpret;Jahr\nT1 | T2;A | B;1818\n".encode())
        songs = []
        karten.zusammenfuehren(songs, quelle, "alt")
        karten.ergaenzen(songs[0], NurB(), None)
        self.assertEqual([songs[0][k] for k in ("titel", "interpret", "jahr", "itunes_id", "abgeglichen")], ["T1", "B", "1818", "9", "ja"])
        self.assertEqual(NurB.fragen, [("T1", "A"), ("T2", "A"), ("T1", "B"), ("T2", "B")])
        self.assertEqual(karten.zusammenfuehren(songs, quelle, "alt")[0], 0)  # zweiter Import: kein Doppel

    def test_kartentext(self):
        self.assertEqual(kartentext("fire (feat. ZVC)", "Josiah Queen, ZVC"), ("fire", "Josiah Queen, ZVC"))
        self.assertEqual(kartentext("X (with Julia Poe)", "J, Julia Poe")[0], "X")
        self.assertEqual(kartentext("X (feat. Wer)", "J")[0], "X (feat. Wer)")
        self.assertEqual(kartentext("X", "A, B, C, D, E")[1], "A, B, C u. a.")
        self.assertEqual(kartentext("X", "A, B, C, D")[1], "A, B, C, D")


class Druck(unittest.TestCase):
    def test_nur_vorschau(self):
        nur_spotify, mit_ton = song(titel="S", jahr="1999", spotify_id="a" * 22), song(titel="V", jahr="1999", itunes_id="5")
        with tempfile.TemporaryDirectory() as d, patch.object(karten, "AUSGABE", Path(d)), patch.object(karten, "karten_pdf", return_value=1) as druck, patch("builtins.print"):
            for login, erwartet in ((False, ["V"]), (True, ["S", "V"])):
                karten.befehl_pdf({"app": {"spotify_login": login}}, [nur_spotify, mit_ton])
                self.assertEqual([s["titel"] for s in druck.call_args.args[1]], erwartet)
                self.assertEqual([a.args[0].name for a in druck.call_args_list[-2:]], ["karten.pdf", "karten_schlicht.pdf"])

    def test_qr(self):
        s = song(spotify_id="a" * 22, itunes_id="5")
        self.assertEqual(karten.qr_text(s, "https://x.github.io/y/"), "https://x.github.io/y/#K1." + "a" * 22 + ".-.5")
        with self.assertRaises(karten.Abbruch):
            karten.qr_text(song(itunes_id="5.0x"), "")

    def test_duplex_liegt_uebereinander(self):
        breite, hoehe = 210 * mm, 297 * mm
        for duplex in ("lange_kante", "kurze_kante"):
            for abstand in (0, 4 * mm):
                l = Layout(60 * mm, abstand, duplex)
                for i in range(l.je_seite):
                    vx, vy = l.platz(i, False)
                    x, y = l.platz(i, True)
                    if duplex == "lange_kante":
                        x = breite - x - l.groesse
                    else:
                        y = hoehe - y - l.groesse
                    self.assertAlmostEqual(vx, x, 1)
                    self.assertAlmostEqual(vy, y, 1)

    def test_symbole(self):
        f = karten.symbol_fuer({"symbole": {"Christliche*": "kreuz", "rock": "blitz"}})
        self.assertEqual([f(song(playlist=p)) for p in ("christliche_klassiker_2", "Rock", "x")], ["kreuz", "blitz", "note"])
        with self.assertRaises(karten.Abbruch):
            karten.symbol_fuer({"symbole": {"a": "hund"}})

    def test_weisse_schrift_ist_lesbar(self):
        for f in FARBEN:
            werte = [int(f[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            r, g, b = (w / 12.92 if w <= 0.04045 else ((w + 0.055) / 1.055) ** 2.4 for w in werte)
            self.assertGreater(1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05), 4.5, f)

    def test_umbruch_bleibt_im_rahmen(self):
        schriften_laden()
        for text in ("Kurz", "Wort " * 40, "Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen" * 2):
            zeilen, _ = umbrechen(text, "KarteFett", 13, 6, 140, 3)
            self.assertLessEqual(len(zeilen), 3)


if __name__ == "__main__":
    unittest.main()
