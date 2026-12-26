import { config } from './config'

const SPEICHER = 'songkarten.spotify'
const ANMELDUNG = 'songkarten.pkce'
const RECHTE = 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state'

interface Token { access: string; refresh: string; bis: number }
interface Zustand { paused: boolean; position: number; duration: number; track_window: { current_track: { uri: string } | null } }
interface Player {
  connect(): Promise<boolean>
  disconnect(): void
  activateElement(): Promise<void>
  pause(): Promise<void>
  resume(): Promise<void>
  seek(ms: number): Promise<void>
  getCurrentState(): Promise<Zustand | null>
  addListener(name: string, cb: (daten: never) => void): void
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => Player }
  }
}

export class SpotifyFehler extends Error {}

const redirectUri = () => location.origin + import.meta.env.BASE_URL

function lade(): Token | null {
  try {
    return JSON.parse(localStorage.getItem(SPEICHER) ?? 'null')
  } catch {
    return null
  }
}
function merke(d: { access_token: string; refresh_token?: string; expires_in: number }, alt = ''): Token {
  const t = { access: d.access_token, refresh: d.refresh_token ?? alt, bis: Date.now() + (d.expires_in - 60) * 1000 }
  localStorage.setItem(SPEICHER, JSON.stringify(t))
  return t
}

export const spotifyVerfuegbar = () => config.spotifyClientId !== ''
export const spotifyAngemeldet = () => spotifyVerfuegbar() && lade() !== null

const b64 = (b: ArrayBuffer | Uint8Array<ArrayBuffer>) =>
  btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const zufall = () => b64(crypto.getRandomValues(new Uint8Array(48)))

export async function anmelden(): Promise<void> {
  const pruefer = zufall()
  const state = zufall()
  localStorage.setItem(ANMELDUNG, JSON.stringify({ pruefer, state }))
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(pruefer)))
  location.assign('https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: config.spotifyClientId, response_type: 'code', redirect_uri: redirectUri(), scope: RECHTE,
    code_challenge_method: 'S256', code_challenge: challenge, state,
  }))
}

/** Verarbeitet die Rückkehr von der Spotify-Anmeldung. Liefert false, wenn es keine war. */
export async function rueckkehr(): Promise<boolean> {
  const p = new URLSearchParams(location.search)
  if (!p.has('state') || !(p.has('code') || p.has('error'))) return false
  history.replaceState(null, '', import.meta.env.BASE_URL)
  const start = JSON.parse(localStorage.getItem(ANMELDUNG) ?? 'null')
  localStorage.removeItem(ANMELDUNG)
  if (!start || start.state !== p.get('state')) throw new SpotifyFehler('Die Anmeldung passt nicht zu diesem Gerät. Bitte noch einmal versuchen.')
  if (p.has('error')) throw new SpotifyFehler('Die Spotify-Anmeldung wurde abgebrochen.')
  const a = await tokenAnfrage({ grant_type: 'authorization_code', code: p.get('code')!, redirect_uri: redirectUri(), code_verifier: start.pruefer })
  if (!a.ok) throw new SpotifyFehler('Spotify hat die Anmeldung abgelehnt.')
  merke(await a.json())
  const ich = await api('GET', '/me')
  if (ich.status === 403) {
    abmelden()
    throw new SpotifyFehler('Dieses Spotify-Konto ist nicht freigeschaltet. Der Besitzer der App muss es im Spotify-Dashboard eintragen.')
  }
  return true
}

const tokenAnfrage = (daten: Record<string, string>) =>
  fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams({ client_id: config.spotifyClientId, ...daten }) })

// Spotify tauscht den Refresh-Token bei jeder Nutzung aus. Zwei gleichzeitige Abfragen würden ihn verbrennen.
let erneuerung: Promise<string> | null = null
async function token(): Promise<string> {
  const t = lade()
  if (!t) throw new SpotifyFehler('Nicht bei Spotify angemeldet.')
  if (t.bis > Date.now()) return t.access
  erneuerung ??= (async () => {
    const a = await tokenAnfrage({ grant_type: 'refresh_token', refresh_token: t.refresh })
    if (a.status === 400) {
      abmelden()
      throw new SpotifyFehler('Die Spotify-Anmeldung ist abgelaufen. Bitte neu anmelden.')
    }
    if (!a.ok) throw new SpotifyFehler('Spotify antwortet gerade nicht.')
    return merke(await a.json(), t.refresh).access
  })().finally(() => (erneuerung = null))
  return erneuerung
}

async function api(methode: string, pfad: string, koerper?: unknown): Promise<Response> {
  return fetch('https://api.spotify.com/v1' + pfad, {
    method: methode,
    headers: { Authorization: `Bearer ${await token()}`, ...(koerper ? { 'Content-Type': 'application/json' } : {}) },
    body: koerper ? JSON.stringify(koerper) : undefined,
  })
}

export function abmelden(): void {
  localStorage.removeItem(SPEICHER)
  player?.disconnect()
  player = null
  geraet = null
}

// --- Wiedergabe im Browser (Web Playback SDK) ---------------------------
let player: Player | null = null
let geraet: string | null = null
let bereit: Promise<void> | null = null
let skript: Promise<void> | null = null

/** Lädt das SDK vorab, damit beim Antippen keine Wartezeit entsteht (iOS verlangt eine direkte Reaktion). */
export function vorbereiten(): Promise<void> {
  return (skript ??= new Promise<void>((ok, fehler) => {
    window.onSpotifyWebPlaybackSDKReady = () => ok()
    const s = document.createElement('script')
    s.src = 'https://sdk.scdn.co/spotify-player.js'
    s.onerror = () => {
      skript = null
      fehler(new SpotifyFehler('Der Spotify-Player lädt nicht.'))
    }
    document.head.append(s)
  }))
}

/** Direkt in einem Klick aufrufen: verbindet den Player und schaltet auf iOS den Ton frei. */
export function aktivieren(): void {
  if (!window.Spotify || !spotifyAngemeldet()) return
  if (!player) {
    const p = new window.Spotify.Player({
      name: 'Songkarten',
      getOAuthToken: (cb) => void token().then(cb).catch(() => {}),
      volume: 1,
    })
    player = p
    bereit = new Promise((ok, fehler) => {
      const aus = (text: string) => () => {
        if (player === p) {
          p.disconnect()
          player = null
          geraet = null
        }
        fehler(new SpotifyFehler(text))
      }
      p.addListener('ready', ({ device_id }: { device_id: string }) => {
        geraet = device_id
        ok()
      })
      p.addListener('not_ready', () => (geraet = null))
      p.addListener('initialization_error', aus('Dieser Browser kann Spotify nicht abspielen.'))
      p.addListener('authentication_error', aus('Spotify verlangt eine neue Anmeldung.'))
      p.addListener('account_error', aus('Für ganze Songs braucht dieses Konto Spotify Premium.'))
    })
    bereit.catch(() => {})
    void p.connect()
  }
  void player.activateElement().catch(() => {})
}

const frist = <T>(p: Promise<T>, ms: number, text: string) =>
  Promise.race([p, new Promise<never>((_, f) => setTimeout(() => f(new SpotifyFehler(text)), ms))])

/** Startet den Song und wartet, bis wirklich etwas läuft. */
export async function spiele(id: string): Promise<void> {
  if (!bereit) throw new SpotifyFehler('Der Spotify-Player ist nicht bereit.')
  await frist(bereit, 8000, 'Der Spotify-Player meldet sich nicht.')
  const p = player
  if (!p || !geraet) throw new SpotifyFehler('Der Spotify-Player hat die Verbindung verloren.')
  const a = await api('PUT', `/me/player/play?device_id=${encodeURIComponent(geraet)}`, { uris: [`spotify:track:${id}`] })
  if (!a.ok) throw new SpotifyFehler(`Spotify spielt diesen Song nicht ab (${a.status}).`)
  const ende = Date.now() + 7000
  while (Date.now() < ende) {
    await new Promise((r) => setTimeout(r, 250))
    const z = await p.getCurrentState()
    if (z && !z.paused && z.position > 0) return
  }
  await p.pause().catch(() => {})
  throw new SpotifyFehler('Der Browser hat den Ton blockiert.')
}

export const pausieren = () => player?.pause().catch(() => {}) ?? Promise.resolve()
export const fortsetzen = () => player?.resume().catch(() => {}) ?? Promise.resolve()
export const zumAnfang = () => player?.seek(0).catch(() => {}) ?? Promise.resolve()
export async function stand(): Promise<{ laeuft: boolean; sekunden: number; dauer: number } | null> {
  const z = await player?.getCurrentState()
  return z ? { laeuft: !z.paused, sekunden: z.position / 1000, dauer: z.duration / 1000 } : null
}
