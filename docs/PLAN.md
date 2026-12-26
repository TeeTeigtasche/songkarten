# Songkarten: Architektur und Projektplan

Stand: 26. Dezember 2026

## Kurzfassung

- **Machbar ohne Server und ohne laufende Kosten:** ja. Premium wäre nur für den Spotify-Login und das direkte Lesen per API nötig.
- **Größtes Risiko:** Spotifys Regeln, nicht die Technik. Sie verbieten Spiele ausdrücklich.
- **Tragende Tonquelle ist deshalb die 30-Sekunden-Vorschau.** Spotify ist ein abschaltbarer Zusatz.
- **Zweites Risiko:** falsche Jahreszahlen durch Remaster und Sampler. Deshalb gibt es vor dem Druck eine Prüfliste.

## 1. Architektur

```
Playlists --> Generator (PC) --> songs.xlsx --> karten.pdf --> gedruckte Karte
              gleicht ab mit     du prüfst                         |
              iTunes und                                           | QR: nur IDs
              MusicBrainz                                          v
                                       Web-App (GitHub Pages) scannt und spielt
                                       1. Spotify, falls angemeldet
                                       2. iTunes-Vorschau
```

Die schwierige Zuordnung passiert **einmal am PC**, nicht beim Spielen. Die App muss nichts suchen, sondern nur eine ID abspielen. Fehler siehst du so vor dem Druck.

### Technik

| Bereich | Wahl | Warum |
|---|---|---|
| Web-App | Vite + TypeScript, ohne React | Wenige Bildschirme, kleiner Code, schneller Start |
| QR-Scanner | `barcode-detector` (ZXing) statt `html5-qrcode` | `html5-qrcode` wird laut Projektseite nicht mehr gepflegt |
| PWA | `vite-plugin-pwa` | Übernimmt den `base`-Pfad für Manifest und Service Worker |
| Veröffentlichung | GitHub Actions | Setzt `/<repo-name>/` automatisch, Node.js auf dem PC ist unnötig |
| PDF | `reportlab`, QR mit `segno` | Vektorgrafik, scharf in jeder Größe |
| Prüfliste | Excel mit `openpyxl` | Leicht zu korrigieren, „7/11“ bleibt Text statt Datum |

### Format im QR-Code

```
https://deinname.github.io/songkarten/#K1.<Spotify-ID>.-.<iTunes-ID>
```

- `K1` ist die Versionsnummer. So bleiben alte Karten lesbar, wenn sich das Format ändert.
- Fehlende IDs sind `-`.
- Titel, Interpret und Jahr stehen bewusst **nicht** drin, sonst spoilert jede normale Kamera-App.
- Als Link funktioniert die Karte auch mit der normalen Handykamera. Der Teil hinter `#` geht nicht an den Server.
- Der Scanner in der App beachtet nur den Teil ab `K1`. Zieht die App um, bleiben gedruckte Karten dort nutzbar.

### Duplex-Druck

Beim Wenden an der langen Kante tauschen links und rechts. Karte 1 liegt vorne oben links und hinten oben **rechts**. Das gilt auch für nicht volle Blätter. Schnittmarken liegen nur im Blattrand. Wendeart und Versatz sind einstellbar.

## 2. Grenzen und Fallstricke

### Spotify verbietet Spiele

Die [Entwicklerregeln](https://developer.spotify.com/personal/documentation/policy.md) untersagen Spiele einschließlich Musikquiz (Abschnitt III.2). Eine Ausnahme für private Projekte steht dort nicht. Außerdem untersagt III.5 die Verbindung mit Inhalten anderer Dienste, und II.5 verlangt, beim Abspielen Cover und Titel anzuzeigen. Genau das darf ein Ratespiel nicht.

**Folge:** Ein Login mit Spotify wäre ein Regelverstoß, auch im Freundeskreis. Spotify könnte die Client-ID sperren. Auch das Auslesen der Playlists für die Karten zählt nach einer [Antwort in Spotifys Community-Forum](https://community.spotify.com/t5/Spotify-for-Developers/Clarification-policy-trivia-games/m-p/6317138/highlight/true) dazu. Der Login ist deshalb ausgeschaltet, bis du ihn selbst einschaltest. Diese Entscheidung liegt bei dir. Das ist keine Rechtsberatung.

### Spotify: technische Grenzen

- **Höchstens fünf Freunde.** Seit dem 8. Dezember 2026 heißt der frühere Development Mode „Personal“. [Erlaubt](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers) sind der Besitzer und bis zu fünf eingetragene Konten. Der Besitzer braucht Premium. Die nächste Stufe setzt ein registriertes Unternehmen voraus.
- **Web Playback SDK oder Fernsteuerung der Spotify-App?** Gewählt ist das SDK, denn es spielt im Browser. Bei der Fernsteuerung würde die Spotify-App den Titel anzeigen.
- **iPhone ist unsicher.** Spotify [nennt iOS als unterstützt](https://developer.spotify.com/documentation/web-playback-sdk), in Foren gibt es aber viele Berichte über stummen Ton in Safari. Klappt es nicht, wechselt die App zur Vorschau. Im Hintergrund spielt der Browser auf dem iPhone nicht zuverlässig weiter.
- **Reine Mobil-Abos** von Premium funktionieren mit dem SDK nicht.
- **CORS:** Web API und PKCE-Login sind für Browser gedacht. `localhost` ist als Rückleitung verboten, `127.0.0.1` ist [erlaubt](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri.md).
- **`preview_url`** liefert für neue Apps praktisch nichts mehr und wird nicht verwendet.

### Vorschau über iTunes

- **Deezer fällt weg:** Deezer [beendet im Januar 2027](https://en.deezercommunity.com/features-feedback-44/permission-to-use-deezer-30-second-previews-in-a-music-quiz-game-app-not-video-83699) den öffentlichen Zugang. Karten enthalten deshalb nur noch iTunes-IDs. Die App fragt Deezer bis dahin nur als Notlösung.
- **Folge:** Es gibt nur eine Tonquelle. Schränkt Apple sie ein, sind die Karten ohne Spotify-Login stumm.

- **CORS:** iTunes sendet die Freigaben nur unzuverlässig, bietet aber offiziell JSONP an. Das nutzt die App.
- **Restrisiko JSONP:** Dabei läuft ein kleines Skript des Anbieters in der App. Es kommt nur per HTTPS direkt vom Anbieter.
- **Zuordnung:** iTunes wird nach Titel, Interpret **und** Länge abgeglichen.
- **Limit:** iTunes erlaubt etwa [20 Abfragen pro Minute](https://performance-partners.apple.com/search-api). Beim Spielen reicht das, der Generator wartet entsprechend.
- **Regeln:** Apple erlaubt Vorschauen nur zur Bewerbung von Store-Inhalten und [nicht zur Unterhaltung](https://performance-partners.apple.com/resources/documentation/itunes-store-web-service-search-api/). Auch hier bleibt eine Grauzone.

### iOS Safari

- Ton startet nur nach einem Tipp. Nach dem Scan erscheint deshalb ein großer Play-Knopf, und beim Tipp ist die Tonadresse schon geladen.
- Die installierte App und Safari haben getrennte Speicher. Eine Spotify-Anmeldung in Safari gilt also nicht automatisch in der App auf dem Home-Bildschirm.
- Scannst du mit der normalen Kamera, öffnet sich Safari und nicht die installierte App.
- Der Stummschalter am iPhone kann den Ton im Browser ausschalten.

### Falsche Jahreszahlen

Spotify nennt das Datum des **Albums**. Bei Remastern und Samplern ist das oft Jahrzehnte zu spät. Der Generator vergleicht Spotify, iTunes und auf Wunsch MusicBrainz und nimmt das früheste Jahr. Widersprechen sich die Quellen, wird die Zeile gelb.

### Songs ohne Ton

1. Suche bei iTunes.
2. Nur auf Spotify vorhanden: rot, wird nicht gedruckt, solange `spotify_login = false` ist.
3. Nirgends gefunden: ebenfalls rot. Du kannst eine iTunes-ID von Hand eintragen.
4. Verschwindet ein Song später, meldet die App das ohne Spoiler, und du ziehst die nächste Karte.

### Öffentliches Repository

| Darf hinein | Niemals |
|---|---|
| Quellcode | Client Secret (wird gar nicht gebraucht) |
| Spotify-Client-ID (ist nicht geheim) | Access- und Refresh-Token (`.spotify_token.json`) |
| App-Adresse | `config.toml`, `songs.xlsx`, fertige PDFs |
| | Namen oder E-Mails deiner Freunde, MP3-Dateien |

`.gitignore` schließt diese Dateien aus. Einmal hochgeladene Geheimnisse bleiben im Git-Verlauf und müssen beim Anbieter gesperrt werden.

## 3. Umfang

**Im Prototyp enthalten:** Scannen, Licht, Vorschau mit Ausweichquelle, Pause, Neustart, Installation als App, Spotify-Login (ausgeschaltet), Update-Hinweis, wählbare Hördauer (5, 10, 30 Sekunden), farbige Karten mit Symbol je Kartensatz, Generator, Prüfliste, Testseite.

**Nachträglich ergänzt:** Offizielle Hitster-Karten lassen sich scannen. Ihr QR-Code enthält nur eine Kartennummer, den Song liefern offene Kartenlisten (MIT-Lizenz). Die Vorschau sucht die App dann live, im Einzelfall kann sie daher fehlen oder eine andere Aufnahme sein.

**Sinnvoll für später:**

1. Teams und Punktestand auf dem Handy
2. Spielen ohne Karten mit zufälligen Songs
3. Kaputte Karten in der App merken

**Bewusst nicht geplant:** Online-Mehrspieler (braucht einen Server) und eigene MP3s im öffentlichen Repository (Urheberrecht).

## 4. Einstellungen

| Thema | Wert | Ändern in |
|---|---|---|
| Name | „Songkarten“, weil „Hitster“ eine fremde Marke ist | `index.html`, `vite.config.ts`, `main.ts` |
| Kartengröße | 60 × 60 mm, 12 je Blatt | `config.toml` |
| Spotify-Login | aus | `web/src/config.ts` |
| Jahr | früheste Veröffentlichung **dieser** Fassung, auch bei Covern | `songs.xlsx` |
| Land | Deutschland | `config.toml`, `web/src/config.ts` |

## 5. Entscheidungen vom 26. Dezember 2026

1. **Ton:** vorerst nur Vorschau. Die Spotify-ID steht trotzdem im QR-Code, ein späterer Login braucht also keinen Neudruck.
2. **Playlists:** Kein Premium vorhanden. Deshalb Export mit Exportify als CSV, der Generator macht daraus `songs.xlsx`.
3. **GitHub:** neues Konto, Anleitung in `GITHUB.md`. Die App läuft unter `https://teeteigtasche.github.io/songkarten/`. Diese Adresse steht in den QR-Codes.
4. **Kartengröße:** 60 × 60 mm.
5. **Jahr bei Covern:** Es zählt das Jahr des Covers. Live-Versionen und Remixes behandelt der Generator genauso (Annahme).
6. **Karten-Sets:** Ein Fenster für Windows und Mac (`Songkarten Windows.bat`, `Songkarten Mac.command`) erstellt aus mehreren CSV-Listen beliebig viele Sets mit eigenem Namen und bis zu drei Emojis. Es ist ein lokaler Server, der nur auf dem eigenen Computer erreichbar ist, bedient im Browser und im grünen Design der App. Die Sets liegen in `generator/sets/`.
7. **Alte Lieder:** Bei Chorälen und Weihnachtsliedern zählt das Entstehungsjahr, nicht das der Aufnahme.
8. **Online für alle:** Variante A. Jeder legt auf `erstellen.html` ein Profil an, das nur in seinem Browser liegt (IndexedDB). Kein Server, keine Konten, keine fremden Daten. Übertragen geht per Datei. Eine Anmeldung kann später dazukommen.

## 6. Getestet und nicht getestet

**Getestet** (Chromium mit simulierter Kamera und nachgestellten Musikdiensten): QR-Code aus dem PDF scannen, Vorschau, Ausfall einzelner Dienste, Start ohne Internet, Spotify-Login samt Fehlerfällen, Einlesen einer Playlist, Lage der Rückseiten.

**Nicht getestet:** der Generator mit echten Diensten, iOS Safari, ein echter Drucker und Windows. Auf GitHub läuft die App, und der Testton spielt auf einem echten Gerät.
