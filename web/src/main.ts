import '@fontsource-variable/bricolage-grotesque/index.css'
import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { leseKarte, type Karte } from './karte'
import { Scanner } from './scanner'
import * as spotify from './spotify'
import { findeVorschau, type Dienst } from './vorschau'

declare const __STAND__: string

type Schirm = 'start' | 'scan' | 'laden' | 'bereit' | 'startet' | 'spielt' | 'pause' | 'kein-ton'

const TESTSONG: Karte = { itunes: '1748026587' }
const app = document.querySelector<HTMLElement>('#app')!
const ton = new Audio()
ton.preload = 'auto'
const scanner = new Scanner()

let schirm: Schirm = 'start'
let karte: Karte | null = null
let ueberSpotify = false
let dienst: Dienst | undefined
let kaputt = new Set<Dienst>()
let hinweis = ''
let erneutLohnt = false
/** Zählt Karten und Abbrüche mit, damit verspätete Antworten einer alten Karte ins Leere laufen. */
let lauf = 0
let neueVersion = false
/** Hördauer in Sekunden, 0 = alles. */
let hoerdauer = Number(gemerkt('songkarten.hoerdauer') ?? 0)
/** Hier begann der laufende Abschnitt. Nach `hoerdauer` Sekunden stoppt der Ton. */
let abschnitt = 0
let installieren: (Event & { prompt(): Promise<unknown> }) | null = null

function gemerkt(name: string): string | null {
  try {
    return localStorage.getItem(name)
  } catch {
    return null
  }
}

const installiert = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const istIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

function zeige(neu: Schirm): void {
  schirm = neu
  document.body.dataset.schirm = neu
  app.innerHTML = neu === 'start' ? startHtml() : neu === 'scan' ? scanHtml : spielHtml()
  const feld = app.querySelector('[data-hinweis]')
  if (feld) feld.textContent = hinweis
}

function startHtml(): string {
  const an = spotify.spotifyAngemeldet()
  const quelle = an
    ? '<p>Ganze Songs über dein Spotify-Konto</p><button class="leise" data-tu="abmelden">Abmelden</button>'
    : `<p>30 Sekunden Vorschau über iTunes</p>${spotify.spotifyVerfuegbar() ? '<button class="leise" data-tu="anmelden">Mit Spotify Premium anmelden</button>' : ''}`
  const installation = installiert() ? '' : installieren
    ? '<button class="leise" data-tu="installieren">Als App installieren</button>'
    : istIos() ? '<p class="klein">Als App: unten auf „Teilen“ und dann „Zum Home-Bildschirm“ tippen.</p>' : ''
  return `
    <header><h1>Song&shy;karten</h1><p>Karte scannen, zuhören, Jahr raten.</p></header>
    ${neueVersion ? '<button class="neu" data-tu="aktualisieren">Neue Version da. <b>Jetzt laden</b></button>' : ''}
    <button class="platte" data-tu="scannen" aria-label="Karte scannen"><span class="etikett">Karte<br>scannen</span></button>
    <p class="hinweis" role="status" data-hinweis></p>
    <footer>
      <div class="wahl" role="group" aria-label="Hördauer">${[5, 10, 0].map((s) => `<button data-tu="dauer" data-wert="${s}" aria-pressed="${s === hoerdauer}">${s ? `${s} Sek.` : an ? 'Ganz' : '30 Sek.'}</button>`).join('')}</div>
      <div class="quelle">${quelle}</div>
      <a class="leise" href="erstellen.html">Eigene Karten erstellen</a>
      <button class="leise" data-tu="testsong">Ton testen</button>${installation}
      <p class="stand">Stand ${__STAND__}</p>
    </footer>`
}

const scanHtml = `
  <div class="kamera"><video playsinline muted></video><div class="rahmen"></div></div>
  <p class="hinweis" role="status" data-hinweis></p>
  <footer class="reihe"><button class="knopf" data-tu="licht" hidden>Licht</button><button class="knopf" data-tu="start">Abbrechen</button></footer>`

function spielHtml(): string {
  const text: Partial<Record<Schirm, string>> = { laden: 'Song wird geholt', bereit: 'Play', startet: 'Gleich geht’s los', spielt: 'Pause', pause: 'Weiter', 'kein-ton': 'Kein Ton' }
  const tippbar = schirm === 'bereit' || schirm === 'spielt' || schirm === 'pause'
  const laeuft = schirm === 'spielt' || schirm === 'pause'
  return `
    <header class="schmal"><p>${laeuft ? 'Welches Jahr?' : schirm === 'bereit' ? 'Karte erkannt' : '&nbsp;'}</p></header>
    <button class="platte" data-tu="play" ${tippbar ? '' : 'disabled'}>
      <svg class="fortschritt" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="48.5" pathLength="100" /></svg>
      <span class="etikett">${text[schirm]}</span></button>
    <p class="hinweis" role="status" data-hinweis></p>
    <footer class="reihe">
      ${laeuft ? '<button class="knopf" data-tu="anfang">Von vorn</button>' : ''}
      ${schirm === 'kein-ton' && erneutLohnt ? '<button class="knopf" data-tu="erneut">Erneut versuchen</button>' : ''}
      <button class="knopf voll" data-tu="scannen">Nächste Karte</button>
      <button class="leise" data-tu="start">Beenden</button>
    </footer>`
}

function stille(): void {
  lauf++
  scanner.stop()
  ton.pause()
  if (ueberSpotify) void spotify.pausieren()
}

async function scannen(): Promise<void> {
  stille()
  // Der Tipp auf „Scannen“ zählt für iOS als Erlaubnis. Deshalb Spotify gleich hier verbinden.
  spotify.aktivieren()
  hinweis = 'Halte den QR-Code in den Rahmen.'
  zeige('scan')
  const meiner = lauf
  try {
    await scanner.start(app.querySelector('video')!, (text) => {
      const k = leseKarte(text)
      if (!k) {
        meldung('Das ist keine Songkarte.')
        return false
      }
      navigator.vibrate?.(60)
      nimmKarte(k)
      return true
    })
    if (scanner.hatLicht) app.querySelector<HTMLElement>('[data-tu=licht]')!.hidden = false
  } catch (e) {
    if (meiner !== lauf) return
    scanner.stop()
    const name = (e as Error).name
    hinweis = name === 'NotAllowedError' ? 'Die Kamera ist gesperrt. Erlaube sie in den Browser-Einstellungen für diese Seite.'
      : name === 'NotFoundError' ? 'Dieses Gerät hat keine Kamera.' : 'Die Kamera lässt sich nicht starten. Nutzt sie gerade eine andere App?'
    zeige('start')
  }
}

function nimmKarte(k: Karte): void {
  stille()
  abschnitt = 0
  karte = k
  kaputt = new Set()
  hinweis = ''
  ueberSpotify = !!k.spotify && spotify.spotifyAngemeldet()
  if (ueberSpotify) zeige('bereit')
  else void holeVorschau()
}

/** Wartet kurz, bis genug Ton da ist, damit der Song nicht stockt. iOS lädt erst beim Abspielen, daher die Frist. */
function vorgeladen(): Promise<void> {
  if (istIos() || ton.readyState >= 4) return Promise.resolve()
  return new Promise((ok) => {
    const ende = () => {
      clearTimeout(uhr)
      for (const e of ['canplaythrough', 'error']) ton.removeEventListener(e, ende)
      ok()
    }
    const uhr = setTimeout(ende, 2500)
    for (const e of ['canplaythrough', 'error']) ton.addEventListener(e, ende)
  })
}

async function holeVorschau(): Promise<void> {
  ueberSpotify = false
  const meiner = ++lauf
  zeige('laden')
  const s = await findeVorschau(karte!, kaputt)
  if (meiner !== lauf) return
  dienst = s.dienst
  if (s.url) {
    ton.src = s.url
    ton.load()
    await vorgeladen()
    if (meiner !== lauf) return
    zeige('bereit')
    return
  }
  erneutLohnt = s.gestoert || kaputt.size > 0
  hinweis = s.unbekannt ? 'Diese Hitster-Karte kenne ich noch nicht.' : erneutLohnt ? (navigator.onLine ? 'iTunes antwortet gerade nicht. Warte kurz und versuch es noch einmal.' : 'Du bist offline. Zum Abspielen brauchst du Internet.')
    : karte!.spotify && !spotify.spotifyAngemeldet() ? 'Für diesen Song gibt es keine Vorschau. Er läuft nur mit Spotify-Anmeldung.'
      : 'Für diesen Song gibt es keinen Ton. Nimm eine andere Karte.'
  zeige('kein-ton')
}

/** Position, an der die Hördauer abgelaufen ist. 0 = nicht abgelaufen. */
let zeitUm = 0

/** Läuft direkt im Klick. Vor ton.play() darf nichts abgewartet werden, sonst blockiert iOS den Ton. */
async function play(): Promise<void> {
  const meiner = lauf
  if (schirm === 'spielt') {
    if (ueberSpotify) void spotify.pausieren()
    else ton.pause()
    return zeige('pause')
  }
  const weiter = schirm === 'pause'
  if (weiter && zeitUm) abschnitt = zeitUm
  zeitUm = 0
  hinweis = ''
  if (ueberSpotify) {
    spotify.aktivieren()
    if (weiter) {
      void spotify.fortsetzen()
      return zeige('spielt')
    }
    zeige('startet')
    try {
      await spotify.spiele(karte!.spotify!)
      if (meiner === lauf) zeige('spielt')
      else if (!ueberSpotify || schirm !== 'startet') void spotify.pausieren()
    } catch (e) {
      if (meiner !== lauf) return
      const grund = e instanceof spotify.SpotifyFehler ? e.message : 'Spotify antwortet nicht.'
      await holeVorschau()
      if ((schirm as Schirm) === 'bereit') meldung(`${grund} Tippe auf Play für die Vorschau.`)
      else if ((schirm as Schirm) === 'kein-ton') {
        erneutLohnt = true
        hinweis = grund
        zeige('kein-ton')
      }
    }
    return
  }
  if (ton.ended) abschnitt = ton.currentTime = 0
  const start = ton.play()
  zeige('startet')
  neutralerSperrbildschirm()
  try {
    await start
    if (meiner === lauf) zeige('spielt')
  } catch (e) {
    if (meiner !== lauf) return
    if ((e as Error).name === 'NotAllowedError') {
      hinweis = 'Der Browser hat den Ton blockiert. Tippe noch einmal.'
      return zeige('bereit')
    }
    if (dienst) kaputt.add(dienst)
    await holeVorschau()
  }
}

function meldung(text: string): void {
  hinweis = text
  const feld = app.querySelector('[data-hinweis]')
  if (feld) feld.textContent = text
}

/** Ohne eigene Angaben zeigen manche Handys Daten zur Datei auf dem Sperrbildschirm. */
function neutralerSperrbildschirm(): void {
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Welches Jahr?', artist: 'Songkarten' })
}

function zurStartseite(): void {
  stille()
  hinweis = ''
  zeige('start')
}

let lichtAn = false
const aktionen: Record<string, (knopf: HTMLButtonElement) => unknown> = {
  aktualisieren: () => {
    void ladeNeueVersion(true)
    // Beim allerersten Besuch ist die neue Version schon aktiv, dann fehlt nur das Neuladen.
    setTimeout(() => location.reload(), 2000)
  },
  dauer: (knopf) => {
    hoerdauer = Number(knopf.dataset.wert)
    try {
      localStorage.setItem('songkarten.hoerdauer', String(hoerdauer))
    } catch { /* privater Modus: gilt dann nur bis zum Schließen */ }
    zeige('start')
  },
  scannen,
  play,
  start: zurStartseite,
  testsong: () => nimmKarte(TESTSONG),
  erneut: () => nimmKarte(karte!),
  anfang: () => {
    abschnitt = zeitUm = 0
    if (ueberSpotify) void spotify.zumAnfang()
    else ton.currentTime = 0
    if (schirm === 'pause') return play()
  },
  licht: () => scanner.licht((lichtAn = !lichtAn)).catch(() => {}),
  anmelden: () => spotify.anmelden(),
  abmelden: () => { spotify.abmelden(); zeige('start') },
  installieren: async () => { await installieren?.prompt(); installieren = null; zeige('start') },
}
app.addEventListener('click', (e) => {
  const knopf = (e.target as Element).closest<HTMLButtonElement>('button[data-tu]')
  if (knopf) void aktionen[knopf.dataset.tu!]?.(knopf)
})

ton.addEventListener('ended', () => {
  if (schirm !== 'spielt') return
  hinweis = 'Vorschau zu Ende.'
  zeige('pause')
})
ton.addEventListener('waiting', () => { if (schirm === 'spielt' && !ueberSpotify) meldung('Ton lädt nach …') })
ton.addEventListener('playing', () => { if (schirm === 'spielt' && hinweis === 'Ton lädt nach …') meldung('') })
// Anrufe oder Kopfhörer können den Ton von außen anhalten.
ton.addEventListener('pause', () => { if (schirm === 'spielt' && !ueberSpotify && !ton.ended) zeige('pause') })

setInterval(async () => {
  if (schirm !== 'spielt') return
  let [sekunden, dauer] = [ton.currentTime, ton.duration || 0]
  if (ueberSpotify) {
    const meiner = lauf
    const z = await spotify.stand()
    if (!z || meiner !== lauf || (schirm as Schirm) !== 'spielt') return
    if (!z.laeuft) return zeige('pause')
    ;({ sekunden, dauer } = z)
  }
  if (hoerdauer && sekunden - abschnitt >= hoerdauer) {
    zeitUm = sekunden
    hinweis = `Zeit um! „Weiter“ spielt noch ${hoerdauer} Sekunden.`
    // Erst den Schirm wechseln: Sonst hält der Pause-Lauscher das für eine Unterbrechung von außen.
    zeige('pause')
    if (ueberSpotify) void spotify.pausieren()
    else ton.pause()
    return
  }
  const anteil = hoerdauer ? (sekunden - abschnitt) / hoerdauer : dauer ? sekunden / dauer : 0
  app.querySelector<SVGCircleElement>('.fortschritt circle')?.style.setProperty('stroke-dashoffset', String(100 - anteil * 100))
}, 150)

document.addEventListener('visibilitychange', () => {
  if (document.hidden && schirm === 'scan') zurStartseite()
})
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installieren = e as typeof installieren
  if (schirm === 'start') zeige('start')
})

const ladeNeueVersion = registerSW({
  onNeedRefresh() {
    neueVersion = true
    if (schirm === 'start') zeige('start')
  },
  onRegisteredSW(_adresse, anmeldung) {
    // Installierte Apps bleiben oft tagelang offen. Darum bei jeder Rückkehr nach Neuem schauen.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && navigator.onLine) void anmeldung?.update().catch(() => {})
    })
  },
})

/** Karten lassen sich auch mit der normalen Handykamera scannen. Dann steht die Karte in der Adresse. */
function karteAusAdresse(): boolean {
  const k = leseKarte(location.hash)
  if (location.hash) history.replaceState(null, '', location.pathname)
  if (k) nimmKarte(k)
  return k !== null
}
window.addEventListener('hashchange', karteAusAdresse)

async function los(): Promise<void> {
  if (!karteAusAdresse()) zeige('start')
  if (!spotify.spotifyVerfuegbar()) return
  try {
    if (await spotify.rueckkehr()) {
      hinweis = 'Spotify ist verbunden.'
      zeige('start')
    }
  } catch (e) {
    hinweis = e instanceof spotify.SpotifyFehler ? e.message : 'Spotify ist nicht erreichbar.'
    zeige('start')
  }
  if (spotify.spotifyAngemeldet()) spotify.vorbereiten().catch(() => {})
}
void los()
