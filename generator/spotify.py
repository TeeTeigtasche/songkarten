"""Playlists über die Spotify Web API lesen (PKCE-Anmeldung, kein Client Secret)."""
from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse

import requests

REDIRECT = "http://127.0.0.1:8888/callback"
TOKEN_URL = "https://accounts.spotify.com/api/token"
RECHTE = "playlist-read-private playlist-read-collaborative"


class SpotifyFehler(Exception):
    pass


def playlist_id(link: str) -> str:
    m = re.search(r"playlist[/:]([A-Za-z0-9]{22})", link) or re.fullmatch(r"\s*([A-Za-z0-9]{22})\s*", link)
    if not m:
        raise SpotifyFehler(f"Das ist kein Playlist-Link: {link}")
    return m.group(1)


class Spotify:
    def __init__(self, client_id: str, ablage: Path):
        self.client_id, self.ablage = client_id, ablage
        self.token = self._gespeichert() or self._anmelden()

    # --- Anmeldung -----------------------------------------------------
    def _gespeichert(self) -> str | None:
        try:
            alt = json.loads(self.ablage.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return None
        if alt.get("client_id") != self.client_id or not alt.get("refresh_token"):
            return None
        r = requests.post(TOKEN_URL, timeout=20, data={
            "grant_type": "refresh_token", "refresh_token": alt["refresh_token"], "client_id": self.client_id})
        return self._merken(r.json(), alt["refresh_token"]) if r.ok else None

    def _merken(self, daten: dict, alter_refresh: str = "") -> str:
        self.ablage.write_text(json.dumps({
            "client_id": self.client_id,
            "refresh_token": daten.get("refresh_token") or alter_refresh}), encoding="utf-8")
        return daten["access_token"]

    def _anmelden(self) -> str:
        pruefer = secrets.token_urlsafe(64)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(pruefer.encode()).digest()).rstrip(b"=").decode()
        status = secrets.token_urlsafe(16)
        ergebnis: dict[str, str] = {}

        class Empfang(BaseHTTPRequestHandler):
            def do_GET(self):
                url = urlparse(self.path)
                if url.path != "/callback":
                    self.send_error(404)
                    return
                ergebnis.update({k: v[0] for k, v in parse_qs(url.query).items()})
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.end_headers()
                self.wfile.write("<h1>Fertig!</h1><p>Du kannst dieses Fenster schließen.</p>".encode())

            def log_message(self, *_):
                pass

        try:
            server = HTTPServer(("127.0.0.1", 8888), Empfang)
        except OSError as e:
            raise SpotifyFehler("Port 8888 ist belegt. Schließe das andere Programm und versuche es erneut.") from e
        adresse = "https://accounts.spotify.com/authorize?" + urlencode({
            "client_id": self.client_id, "response_type": "code", "redirect_uri": REDIRECT, "scope": RECHTE,
            "code_challenge_method": "S256", "code_challenge": challenge, "state": status})
        print("Dein Browser öffnet sich für die Spotify-Anmeldung. Falls nicht, öffne:\n", adresse)
        webbrowser.open(adresse)
        server.timeout = 5
        ende = time.monotonic() + 300
        while not ergebnis and time.monotonic() < ende:
            server.handle_request()
        server.server_close()
        if "code" not in ergebnis or ergebnis.get("state") != status:
            raise SpotifyFehler(f"Anmeldung abgebrochen ({ergebnis.get('error', 'keine Antwort')}).")
        r = requests.post(TOKEN_URL, timeout=20, data={
            "grant_type": "authorization_code", "code": ergebnis["code"], "redirect_uri": REDIRECT,
            "client_id": self.client_id, "code_verifier": pruefer})
        if not r.ok:
            raise SpotifyFehler(f"Spotify lehnt die Anmeldung ab: {r.text}")
        return self._merken(r.json())

    # --- Lesen ---------------------------------------------------------
    def _hole(self, url: str, **parameter) -> dict:
        for _ in range(5):
            r = requests.get(url, params=parameter or None, timeout=20,
                             headers={"Authorization": f"Bearer {self.token}"})
            if r.status_code == 429:
                warten = int(r.headers.get("Retry-After", "5"))
                if warten > 120:
                    raise SpotifyFehler(f"Spotify-Limit erreicht. Versuche es in {warten // 60 + 1} Minuten erneut.")
                time.sleep(warten + 1)
                continue
            if r.status_code == 403:
                raise SpotifyFehler(
                    "Spotify verweigert den Zugriff (403). Mögliche Gründe: Der Besitzer der Client-ID hat kein "
                    "Premium, dein Konto fehlt unter 'User Management', oder die Playlist gehört dir nicht.")
            if r.status_code == 404:
                raise SpotifyFehler("Playlist nicht gefunden (von Spotify erstellte Playlists sind gesperrt).")
            if not r.ok:
                raise SpotifyFehler(f"Spotify-Fehler {r.status_code}: {r.text[:200]}")
            return r.json()
        raise SpotifyFehler("Spotify bremst dauerhaft. Bitte später erneut versuchen.")

    def songs(self, link: str) -> list[dict]:
        url = f"https://api.spotify.com/v1/playlists/{playlist_id(link)}/items"
        seite = self._hole(url, limit=50)
        gefunden: list[dict] = []
        while True:
            for eintrag in seite.get("items") or []:
                # Seit Februar 2026 heißt das Feld "item", davor "track".
                song = lies_eintrag(eintrag.get("item") or eintrag.get("track"))
                if song:
                    gefunden.append(song)
            if not seite.get("next"):
                return gefunden
            seite = self._hole(seite["next"])


def lies_eintrag(t: dict | None) -> dict | None:
    if not t or t.get("type", "track") != "track" or not t.get("name"):
        return None  # Podcast-Folge oder nicht mehr verfügbarer Eintrag
    album = t.get("album") or {}
    return {
        "titel": t["name"],
        "interpret": ", ".join(a["name"] for a in t.get("artists") or [] if a.get("name")),
        "spotify_id": "" if t.get("is_local") else (t.get("id") or ""),
        "isrc": ((t.get("external_ids") or {}).get("isrc") or "").upper(),
        "dauer_ms": int(t.get("duration_ms") or 0),
        "album_datum": album.get("release_date") or "",
        "sampler": album.get("album_type") == "compilation",
    }
