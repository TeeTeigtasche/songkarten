import '@fontsource-variable/bricolage-grotesque/index.css'
import './style.css'
import { leseKarte, type Karte } from './karte'
import { Scanner } from './scanner'
import * as spotify from './spotify'
import { findeVorschau, type Dienst } from './vorschau'

type Schirm = 'start' | 'scan' | 'laden' | 'bereit' | 'startet' | 'spielt' | 'pause' | 'kein-ton'

const TESTSONG: Karte = { deezer: '3135553' }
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
let installieren: (Event & { prompt(): Promise<unknown> }) | null = null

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
    : `<p>30 Sekunden Vorschau je Song</p>${spotify.spotifyVerfuegbar() ? '<button class="leise" data-tu="anmelden">Mit Spotify Premium anmelden</button>' : ''}`
  const installation = installiert() ? '' : installieren
    ? '<button class="leise" data-tu="installieren">Als App installieren</button>'
    : istIos() ? '<p class="klein">Als App: unten auf „Teilen“ und dann „Zum Home-Bildschirm“ tippen.</p>' : ''
  return `
    <header><h1>Song&shy;karten</h1><p>Karte scannen, zuhören, Jahr raten.</p></header>
    <button class="platte" data-tu="scannen" aria-label="Karte scannen"><span class="etikett">Karte<br>scannen</span></button>
    <p class="hinweis" role="status" data-hinweis></p>
    <footer><div class="quelle">${quelle}</div><button class="leise" data-tu="testsong">Ton testen</button>${installation}</footer>`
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
  karte = k
  kaputt = new Set()
  hinweis = ''
  ueberSpotify = !!k.spotify && spotify.spotifyAngemeldet()
  if (ueberSpotify) zeige('bereit')
  else void holeVorschau()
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
    zeige('bereit')
    return
  }
  erneutLohnt = s.gestoert || kaputt.size > 0
  hinweis = s.unbekannt ? 'Diese Hitster-Karte kenne ich noch nicht.' : erneutLohnt ? 'Der Musikdienst antwortet nicht. Bist du online?'
    : karte!.spotify && !spotify.spotifyAngemeldet() ? 'Für diesen Song gibt es keine Vorschau. Er läuft nur mit Spotify-Anmeldung.'
      : 'Für diesen Song gibt es keinen Ton. Nimm eine andere Karte.'
  zeige('kein-ton')
}

/** Läuft direkt im Klick. Vor ton.play() darf nichts abgewartet werden, sonst blockiert iOS den Ton. */
async function play(): Promise<void> {
  const meiner = lauf
  if (schirm === 'spielt') {
    if (ueberSpotify) void spotify.pausieren()
    else ton.pause()
    return zeige('pause')
  }
  const weiter = schirm === 'pause'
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
  if (ton.ended) ton.currentTime = 0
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
const aktionen: Record<string, () => unknown> = {
  scannen,
  play,
  start: zurStartseite,
  testsong: () => nimmKarte(TESTSONG),
  erneut: () => nimmKarte(karte!),
  anfang: () => {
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
  const tu = (e.target as Element).closest<HTMLButtonElement>('button[data-tu]')?.dataset.tu
  if (tu) void aktionen[tu]?.()
})

ton.addEventListener('ended', () => {
  if (schirm !== 'spielt') return
  hinweis = 'Vorschau zu Ende.'
  zeige('pause')
})
// Anrufe oder Kopfhörer können den Ton von außen anhalten.
ton.addEventListener('pause', () => { if (schirm === 'spielt' && !ueberSpotify && !ton.ended) zeige('pause') })

setInterval(async () => {
  if (schirm !== 'spielt') return
  let anteil = ton.duration ? ton.currentTime / ton.duration : 0
  if (ueberSpotify) {
    const meiner = lauf
    const z = await spotify.stand()
    if (!z || meiner !== lauf || (schirm as Schirm) !== 'spielt') return
    if (!z.laeuft) return zeige('pause')
    anteil = z.anteil
  }
  app.querySelector<SVGCircleElement>('.fortschritt circle')?.style.setProperty('stroke-dashoffset', String(100 - anteil * 100))
}, 400)

document.addEventListener('visibilitychange', () => {
  if (document.hidden && schirm === 'scan') zurStartseite()
})
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installieren = e as typeof installieren
  if (schirm === 'start') zeige('start')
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
