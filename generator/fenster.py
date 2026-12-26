"""Das Fenster: ein kleiner Server nur auf diesem Computer, bedient im Browser."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import webbrowser
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

import requests

import karten
import saetze
import tabelle
from importieren import ImportFehler
from pdf import EMOJIS, PdfFehler
from saetze import SetFehler

PORT = 8765
SEITE = karten.ORDNER / "oberflaeche"
FEHLER = (SetFehler, ImportFehler, PdfFehler, karten.Abbruch, tabelle.TabellenFehler)


class Emojis:
    def __init__(self):
        self.archiv, self.sperre = zipfile.ZipFile(EMOJIS), threading.Lock()
        self.index = self.archiv.read("index.json")
        self.codes = {e[0] for e in json.loads(self.index)}

    def bild(self, code: str) -> bytes | None:
        if code not in self.codes:
            return None
        with self.sperre:
            return self.archiv.read(f"{code}.png")


def vorschau(itunes_id: str) -> str:
    """Adresse der 30-Sekunden-Vorschau, zum Reinhören."""
    if not itunes_id.isdigit():
        raise SetFehler("Zu diesem Song gibt es keine Vorschau.")
    land = karten.einstellungen().get("suche", {}).get("land", "DE")
    try:
        treffer = requests.get("https://itunes.apple.com/lookup", params={"id": itunes_id, "country": land}, timeout=10).json()["results"]
    except (requests.RequestException, ValueError, KeyError) as e:
        raise SetFehler("iTunes antwortet gerade nicht.") from e
    if not treffer or not treffer[0].get("previewUrl"):
        raise SetFehler("Zu diesem Song gibt es keine Vorschau mehr.")
    return treffer[0]["previewUrl"]


def ordner_oeffnen(pfad) -> None:
    if sys.platform == "win32":
        os.startfile(pfad)  # noqa: S606
    else:
        subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(pfad)])


class Anfrage(BaseHTTPRequestHandler):
    server: Fenster

    def log_message(self, *_):
        pass

    def antwort(self, inhalt, art: str = "application/json", status: int = 200, extra: dict | None = None) -> None:
        daten = inhalt if isinstance(inhalt, bytes) else json.dumps(inhalt, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", art + ("; charset=utf-8" if art.startswith(("text/", "application/json")) else ""))
        self.send_header("Content-Length", str(len(daten)))
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, w in ({"Cache-Control": "no-store"} | (extra or {})).items():
            self.send_header(k, w)
        self.end_headers()
        self.wfile.write(daten)

    def erlaubt(self) -> bool:
        # Fremde Webseiten sollen dieses Programm nicht fernsteuern können.
        host = self.headers.get("Host", "")
        port = self.server.server_port
        return host in (f"127.0.0.1:{port}", f"localhost:{port}") and (self.command == "GET" or self.headers.get("X-Songkarten") == "1")

    def bearbeite(self, funktion) -> None:
        if not self.erlaubt():
            return self.antwort({"fehler": "Nicht erlaubt."}, status=403)
        try:
            funktion()
        except FEHLER as e:
            self.antwort({"fehler": str(e)}, status=400)
        except PermissionError as e:
            self.antwort({"fehler": f"Eine Datei ist noch in einem anderen Programm offen: {e.filename}"}, status=400)
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            self.antwort({"fehler": f"Ungültige Anfrage: {e}"}, status=400)

    def do_GET(self):
        self.bearbeite(self._get)

    def do_POST(self):
        self.bearbeite(self._post)

    def _get(self) -> None:
        teile = [unquote(t) for t in urlsplit(self.path).path.strip("/").split("/")]
        match teile:
            case [""]:
                self.antwort((SEITE / "index.html").read_bytes(), "text/html")
            case ["schrift.woff2"]:
                self.antwort((SEITE / "schrift.woff2").read_bytes(), "font/woff2")
            case ["emojis"]:
                self.antwort(self.server.emojis.index)
            case ["emoji", code]:
                bild = self.server.emojis.bild(code)
                self.antwort(bild or b"", "image/png", 200 if bild else 404, {"Cache-Control": "max-age=86400"})
            case ["stand"]:
                self.antwort({"programm": "songkarten", "listen": saetze.listen(), "sets": [saetze.uebersicht(s) for s in saetze.alle()],
                              "auftrag": self.server.auftrag.stand})
            case ["auftrag"]:
                self.antwort(self.server.auftrag.stand)
            case ["set", name]:
                self.antwort(saetze.lade(name))
            case ["pdf", name, art] if art in ("farbig", "schlicht"):
                pfad = saetze.pdf_pfade(name)[art]
                if not pfad.exists():
                    raise SetFehler("Dieses PDF gibt es noch nicht.")
                self.antwort(pfad.read_bytes(), "application/pdf", extra={"Content-Disposition": "inline"})
            case ["vorschau", nummer]:
                self.antwort({"url": vorschau(nummer)})
            case _:
                self.antwort({"fehler": "Nicht gefunden."}, status=404)

    def _post(self) -> None:
        roh = self.rfile.read(min(int(self.headers.get("Content-Length") or 0), 50_000_000))
        url = urlsplit(self.path)
        if url.path == "/liste":
            return self.antwort({"namen": saetze.liste_speichern(parse_qs(url.query)["name"][0], roh)})
        d = json.loads(roh or b"{}")
        auftrag = self.server.auftrag
        if url.path in ("/songs", "/set-loeschen") and auftrag.stand["laeuft"] and auftrag.stand["name"] == d["name"]:
            raise SetFehler("Dieses Set wird gerade erstellt. Warte kurz.")
        match url.path:
            case "/liste-loeschen":
                saetze.liste_loeschen(d["name"])
            case "/set":
                auftrag.starte(saetze.pruefe(d, self.server.emojis.codes), neu=bool(d.get("neu")))
            case "/weiter":
                s = saetze.lade(d["name"])
                auftrag.starte({k: s[k] for k in saetze.ANGABEN if k in s}, neu=False)
            case "/songs":
                return self.antwort(saetze.songs_aendern(d["name"], d["songs"]))
            case "/set-loeschen":
                saetze.loeschen(d["name"])
            case "/ordner":
                saetze.lade(d["name"])
                ordner_oeffnen(saetze.SETS / saetze.dateiname(d["name"]))
            case "/stopp":
                auftrag.stopp.set()
            case "/beenden":
                self.antwort({})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            case _:
                return self.antwort({"fehler": "Nicht gefunden."}, status=404)
        self.antwort({})


class Fenster(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = sys.platform != "win32"  # unter Windows könnten sonst zwei Programme denselben Port nehmen

    def __init__(self, port: int = PORT):
        super().__init__(("127.0.0.1", port), Anfrage)
        self.emojis, self.auftrag = Emojis(), saetze.Auftrag()


def laeuft_schon() -> bool:
    try:
        return requests.get(f"http://127.0.0.1:{PORT}/stand", timeout=2).json().get("programm") == "songkarten"
    except (requests.RequestException, ValueError, AttributeError):
        return False


def main() -> None:
    try:
        fenster = Fenster()
    except OSError:
        if laeuft_schon():
            webbrowser.open(f"http://127.0.0.1:{PORT}/")
            return
        fenster = Fenster(0)
    adresse = f"http://127.0.0.1:{fenster.server_port}/"
    print(f"\n  Songkarten läuft: {adresse}\n\n  Lass dieses Fenster offen, solange du damit arbeitest.\n  Zum Beenden: Fenster schließen.\n", flush=True)
    if "--ohne-browser" not in sys.argv:
        webbrowser.open(adresse)
    try:
        fenster.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    main()
