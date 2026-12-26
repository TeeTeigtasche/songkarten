# Anleitung

## Karten auf der Webseite erstellen (ohne Installation)

Auf der Startseite der App auf **Eigene Karten erstellen** tippen, oder direkt `https://DEINNAME.github.io/songkarten/erstellen.html` öffnen und weitergeben.

1. Profil anlegen. Es bleibt nur in diesem Browser, niemand sonst sieht es.
2. **Neue Liste** anlegen und Lieder suchen, oder eine CSV laden.
3. Listen ankreuzen, Namen, Emojis und Farben wählen, **Set erstellen**.
4. **PDF farbig** oder **PDF schlicht** laden und beidseitig drucken. Vorher einmal **Drucker einrichten** öffnen und die Testseite prüfen.

Unter **Profil** lässt sich alles als Datei sichern und auf einem anderen Gerät laden. Einzelne Listen gibst du mit **Als CSV speichern** weiter.

## Karten-Sets im Fenster erstellen (Windows und Mac)

Das ist der einfachste Weg. Die Befehle in Schritt 3 bis 5 brauchst du dann nicht.

1. **Windows:** Doppelklick auf `Songkarten Windows.bat`. Warnt Windows, klicke auf „Weitere Informationen“ und „Trotzdem ausführen“.
   **Mac:** Doppelklick auf `Songkarten Mac.command`. Blockiert macOS den Start, erlaube ihn unter Systemeinstellungen > Datenschutz & Sicherheit. Meldet der Mac fehlende Rechte, gib im Terminal `chmod +x ` ein, ziehe die Datei hinein und drücke Enter.
2. Nötig ist Python 3.11 oder neuer (https://www.python.org/downloads/). Fehlende Pakete installiert das Programm beim ersten Start selbst.
3. Das Fenster öffnet sich im Browser, läuft aber nur auf deinem Computer. Lass das schwarze Fenster dabei offen.
4. Ziehe CSV-Dateien hinein, kreuze eine oder mehrere an, gib der Kategorie einen Namen, wähle bis zu drei Emojis und klicke auf **Karten-Set erstellen**.
5. Für die Rückseite wählst du Grün, eine Farbe je Jahrzehnt oder ein bis sechs eigene Farben. Die Schrift wird automatisch hell oder dunkel.
6. Unter **Songs** kannst du reinhören, Jahre ändern und Songs abwählen.

Jedes Set liegt mit beiden PDFs in `generator/sets/<Name>`. Doppelte Songs werden erkannt, schon gefundene nicht noch einmal gesucht. Mit der Spalte `iTunes-ID` in der CSV entfällt die Suche ganz.

Arbeite die Schritte in dieser Reihenfolge ab. Drucke erst, wenn der Handytest (Schritt 2) klappt.

## 1. Web-App online stellen

Folge [GITHUB.md](GITHUB.md). Danach liegt deine App unter `https://DEINNAME.github.io/songkarten/`.

## 2. Auf dem Handy testen

1. Öffne die Adresse und tippe auf **Ton testen**, dann auf **Play**. Jetzt sollte Musik laufen.
2. Teste das auf Android **und** auf einem iPhone.
3. Sobald der Generator eingerichtet ist (Schritt 3): Erzeuge am PC mit `python karten.py demo` die Datei `ausgabe/demo.pdf`, zeige sie am Bildschirm an und scanne die Karte **oben links**. Die übrigen Demokarten melden absichtlich „keinen Ton“.
4. Zum Installieren: Android bietet „Als App installieren“ an. Auf dem iPhone in Safari „Teilen“ und dann „Zum Home-Bildschirm“.

## 3. Generator einrichten (Windows, Anaconda Prompt)

```
cd PFAD\zu\songkarten\generator
pip install -r requirements.txt
copy config.beispiel.toml config.toml
```

Trage in `config.toml` unter `[app]` deine App-Adresse und unter `[suche]` einen Kontakt ein.

## 4. Playlists exportieren (ohne Premium)

1. Öffne https://exportify.app/ und klicke auf „Get Started“ / „Loslegen“. Melde dich mit deinem normalen Spotify-Konto an. Die Seite bekommt nur Leserechte.
2. Klicke bei jeder gewünschten Playlist auf **Export**.
3. Lege die CSV-Dateien in den Ordner `generator/playlists`. Fehlt er, legt ihn `python karten.py import` an. Öffne die Dateien vorher nicht in Excel, das kann sie beschädigen.

Klappt Exportify nicht, geht auch der CSV-Export von https://www.tunemymusic.com (kostenlos bis 500 Songs).

**Mit Premium** geht es auch direkt: Client ID und Playlist-Links in `config.toml` eintragen, Redirect URI `http://127.0.0.1:8888/callback` im Spotify-Dashboard hinterlegen und `python karten.py holen` starten.

**Zugriff wieder entziehen:** Auf https://www.spotify.com/account/apps/ kannst du Exportify nach dem Export entfernen.

## 5. Karten erstellen

```
python karten.py import
```

Das dauert etwa 4 Sekunden pro Song. Mit Strg+C kannst du unterbrechen, `python karten.py abgleich` macht später weiter.

Ist MusicBrainz überlastet, geht es auch ohne: `python karten.py abgleich --ohne-musicbrainz`. Prüfe dann die Jahre älterer Songs selbst.

Öffne danach `songs.xlsx`:

- **Rot:** Jahr oder Vorschau fehlt. Diese Songs werden nicht gedruckt.
- **Gelb:** Bitte kurz prüfen, der Grund steht in der Spalte „Bitte prüfen“.
- Bei Covern steht das Jahr des Covers, nicht das des Originals.
- Titel, Interpret und Jahr kannst du frei ändern. Mit „nein“ in „Drucken“ lässt du einen Song weg.

Deine Änderungen bleiben erhalten, wenn du später neue Songs holst. Schließe Excel, bevor du weitermachst:

```
python karten.py pdf
```

### Aussehen der Karten

Es entstehen immer zwei Dateien: `karten.pdf` mit farbigen Rückseiten und `karten_schlicht.pdf` ganz in Schwarz-Weiß. Drucke nur eine davon. In `config.toml` legst du unter `[symbole]` fest, welcher Kartensatz welches Symbol bekommt. Gib alten und neuen Songs dasselbe Symbol, sonst verrät es etwas über das Jahr.

## 6. Drucken

1. Drucke zuerst `python karten.py testseite`: beidseitig, **Tatsächliche Größe / 100 %**, **an der langen Kante spiegeln**.
2. Halte das Blatt gegen das Licht. Die Zahlen müssen aufeinanderliegen.
   - Falsche Zahlen übereinander: `duplex = "kurze_kante"` in `config.toml` probieren.
   - Kreuze verschoben: Versatz messen und bei `versatz_x_mm` / `versatz_y_mm` eintragen.
3. Drucke dann **ein** Blatt `karten.pdf` und scanne alle zwölf Karten, bevor du den Rest druckst.
4. Nimm Papier ab etwa 200 g/m², sonst scheinen Jahr und Farbe durch. **Matte** Laminierfolie spiegelt beim Scannen weniger.
5. Schneidest du nach dem Laminieren, sind die Kanten offen. Haltbarer: erst schneiden, dann mit Abstand laminieren und mit 2–3 mm Folienrand ausschneiden.

## Offizielle Hitster-Karten scannen

Die App spielt auch Karten aus echten Hitster-Spielen, mit 30-Sekunden-Vorschau und ohne Spotify. Unterstützt sind die deutschen Ausgaben Original, Schlagerparty, Summer Party, Guilty Pleasures, Bingo, Rock, Celebration, Platinum, Bayern 1, Movies & TV und Christmas sowie einige ausländische.

Neue Ausgaben: `web/tools/hitster_listen.py` erneut ausführen und den Namen in `web/src/hitster.ts` ergänzen.

## Eigene Listen importieren

Eine CSV-Datei mit den Spalten `Titel;Interpret;Jahr` genügt. Ein eingetragenes Jahr wird übernommen und nur gemeldet, wenn ein Dienst ein früheres nennt.

Bei alten Liedern mit vielen Aufnahmen kannst du mehrere Interpreten oder Schreibweisen mit ` | ` trennen, zum Beispiel `Stille Nacht | Stille Nacht, heilige Nacht;Wiener Sängerknaben | Helene Fischer;1818`. Die erste Aufnahme, die iTunes kennt, kommt auf die Karte. Trage hier das Jahr ein, in dem das Lied entstanden ist, nicht das der Aufnahme. Jahre ab 1000 sind möglich, Karten vor 1930 sind dunkelgrau.

## 7. Später: ganze Songs mit Spotify Premium

Das ist vorerst ausgeschaltet. Deine gedruckten Karten funktionieren später auch damit.

1. Trage im Spotify-Dashboard zusätzlich die Redirect URI `https://DEINNAME.github.io/songkarten/` ein (mit Schrägstrich am Ende), wähle das **Web Playback SDK** dazu und setze in `config.toml` `spotify_login = true`.
2. Trage die Client ID in `web/src/config.ts` bei `spotifyClientId` ein und lade die Änderung zu GitHub hoch.
3. Trage Freunde im Spotify-Dashboard unter **User Management** mit ihrer Spotify-E-Mail ein (höchstens fünf). Alle brauchen Premium.
4. Alle anderen spielen ohne Anmeldung mit der 30-Sekunden-Vorschau.

## Am PC weiterentwickeln (optional)

Node.js 22 installieren, dann in `web`: `npm install` und `npm run dev`. Öffne `http://127.0.0.1:5173/`, nicht `localhost`. Für den Spotify-Login am PC gehört auch diese Adresse in die Redirect URIs.
