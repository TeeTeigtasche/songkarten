# GitHub von null an einrichten

Am Ende läuft deine App unter `https://DEINNAME.github.io/songkarten/`. Alles hier ist kostenlos. Du brauchst weder Befehle noch Node.js.

## 1. Konto anlegen

1. Öffne https://github.com/signup und registriere dich mit E-Mail, Passwort und Benutzername.
2. **Überlege dir den Benutzernamen gut.** Er steht in der App-Adresse und damit in jedem gedruckten QR-Code. Er ist öffentlich, nimm also lieber nicht deinen vollen Namen.
3. Bestätige die E-Mail von GitHub.
4. Richte unter **Settings > Password and authentication** die Zwei-Faktor-Anmeldung ein und bewahre die Wiederherstellungscodes auf.
5. Setze unter **Settings > Emails** den Haken bei **Keep my email addresses private**. Sonst kann deine E-Mail in öffentlichen Projekten sichtbar sein. Mach das **vor** Schritt 3.

## 2. GitHub Desktop installieren

1. Lade das Programm von https://desktop.github.com herunter und installiere es.
2. Wähle **Sign in to GitHub.com** und melde dich im Browser an.
3. Übernimm bei der Frage nach Name und E-Mail die vorgeschlagene Adresse mit `noreply`.

## 3. Projekt hochladen

1. Entpacke `songkarten.zip`, zum Beispiel nach `Dokumente\GitHub\`. Im Ordner `songkarten` müssen direkt `web`, `generator` und `docs` liegen, nicht noch ein weiterer Ordner `songkarten`.
2. Wähle in GitHub Desktop **File > Add local repository** und dann diesen Ordner.
3. GitHub Desktop meldet, dass dort noch kein Repository ist. Klicke auf **create a repository**.
4. Name: `songkarten`. Lass **Git ignore** und **License** auf **None** und den README-Haken weg, denn das Projekt bringt alles mit. Klicke auf **Create repository**.
5. Liegen links unter **Changes** noch Dateien, schreibe unten „Erste Version“ und klicke auf **Commit to main**.
6. Klicke oben auf **Publish repository**.
7. **Entferne den Haken bei „Keep this code private“.** Im kostenlosen Tarif gibt es GitHub Pages nur für öffentliche Repositories.
8. Klicke auf **Publish repository**.

**Kontrolle:** Auf der GitHub-Seite dürfen `config.toml`, `songs.xlsx` und `.spotify_token.json` **nicht** auftauchen. Das Projekt schließt sie automatisch aus.

## 4. Webseite einschalten

1. Öffne dein Repository im Browser (in GitHub Desktop: **Repository > View on GitHub**).
2. Gehe zu **Settings > Pages** und stelle unter **Build and deployment** die **Source** auf **GitHub Actions**. Die Vorlagen, die GitHub danach vorschlägt, brauchst du nicht.
3. Gehe zu **Actions**. Der erste Lauf ist vermutlich rot, weil die Webseite da noch ausgeschaltet war.
4. Klicke links auf **Web-App veröffentlichen**, dann rechts auf **Run workflow** und noch einmal auf **Run workflow**.
5. Bei einem grünen Haken ist die App online. Die Adresse steht unter **Settings > Pages**.

## 5. Später etwas ändern

Datei ändern, in GitHub Desktop auf **Commit to main** und dann auf **Push origin** klicken. Die App aktualisiert sich von selbst. Auf dem Handy hilft es, sie einmal ganz zu schließen und neu zu öffnen.

## Wenn etwas nicht klappt

| Problem | Lösung |
|---|---|
| Kein **Run workflow** sichtbar | Der Ordner `.github` fehlt oder liegt zu tief. Prüfe Schritt 3.1. |
| Seite zeigt 404 | Einige Minuten warten, Groß- und Kleinschreibung sowie `/songkarten/` in der Adresse prüfen. |
| Lauf ist rot bei „configure-pages“ | **Source** steht noch nicht auf **GitHub Actions** (Schritt 4.2). |
| **Pages** verlangt ein Upgrade | Das Repository ist privat. **Settings > General**, ganz unten **Change visibility**. |
| Lauf startet nicht von selbst | Der Branch heißt nicht `main`. |

Offizielle Hilfe: [Projekt mit GitHub Desktop veröffentlichen](https://docs.github.com/en/desktop/adding-and-cloning-repositories/adding-an-existing-project-to-github-using-github-desktop), [GitHub Pages einrichten](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
