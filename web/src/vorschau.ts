import { config } from './config'
import { findeLied, hauptinterpret, kurztitel, passenderTreffer, type HitsterKarte, type Lied } from './hitster'
import type { Karte } from './karte'

/**
 * Deezer und iTunes erlauben normale Browser-Abfragen (CORS) nicht oder nur unzuverlässig.
 * Beide bieten offiziell JSONP an: Die Antwort kommt als kleines Skript.
 */
export function jsonp<T>(url: string, fristMs = 6000): Promise<T> {
  return new Promise((ok, fehler) => {
    const name = `__sk_${Math.random().toString(36).slice(2)}`
    const fenster = window as unknown as Record<string, unknown>
    const skript = document.createElement('script')
    const ende = (fertig: () => void) => {
      clearTimeout(uhr)
      skript.remove()
      // Kommt die Antwort doch noch, darf sie keinen Fehler auslösen.
      fenster[name] = () => delete fenster[name]
      fertig()
    }
    const uhr = setTimeout(() => ende(() => fehler(new Error('Zeit abgelaufen'))), fristMs)
    fenster[name] = (daten: T) => ende(() => ok(daten))
    skript.onerror = () => ende(() => fehler(new Error('Nicht erreichbar')))
    skript.src = `${url}${url.includes('?') ? '&' : '?'}callback=${name}`
    document.head.append(skript)
  })
}

async function deezer(id: string): Promise<string | undefined> {
  // Deezer-Links laufen ab. Deshalb steht nur die ID auf der Karte und der Link wird frisch geholt.
  const t = await jsonp<{ preview?: string }>(`https://api.deezer.com/track/${id}?output=jsonp`)
  return t.preview
}

export async function itunes(id: string): Promise<string | undefined> {
  const a = await jsonp<{ results?: { previewUrl?: string }[] }>(
    `https://itunes.apple.com/lookup?id=${id}&country=${config.land}`,
  )
  return a.results?.[0]?.previewUrl
}

interface DeezerSong { title: string; artist?: { name: string }; preview?: string }
async function deezerSuche(lied: Lied): Promise<string | undefined> {
  if (lied.isrc) {
    const t = await jsonp<DeezerSong>(`https://api.deezer.com/track/isrc:${encodeURIComponent(lied.isrc)}?output=jsonp`)
    if (t.preview) return t.preview
  }
  const ohneZeichen = (s: string) => s.replace(/"/g, ' ')
  const q = `artist:"${ohneZeichen(hauptinterpret(lied.interpret))}" track:"${ohneZeichen(kurztitel(lied.titel))}"`
  const a = await jsonp<{ data?: DeezerSong[] }>(`https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=25&output=jsonp`)
  return passenderTreffer(lied, (a.data ?? []).filter((t) => t.preview), (t) => t.title, (t) => t.artist?.name ?? '')?.preview
}

/**
 * Adresse der iTunes-Suche. Bewusst ohne „media=music“: Damit leitet Apple iPhones in die Musik-App um,
 * und es kommt nie eine Antwort. „entity=song“ allein liefert dieselben Treffer.
 */
export const itunesSuchadresse = (begriff: string): string =>
  `https://itunes.apple.com/search?term=${encodeURIComponent(begriff)}&entity=song&limit=25&country=${config.land}`

/** Einmal gefundene Hitster-Songs merken: Das Holen per ID klappt schneller und öfter als die Suche. */
const MERKE = 'songkarten.hitster'
function gemerkte(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(MERKE) ?? '{}') ?? {}
  } catch {
    return {}
  }
}
function merke(k: HitsterKarte, id: number | undefined): void {
  if (!id) return
  try {
    localStorage.setItem(MERKE, JSON.stringify({ ...gemerkte(), [`${k.liste}/${k.nummer}`]: String(id) }))
  } catch { /* privater Modus */ }
}

interface ItunesSong { trackId?: number; trackName?: string; artistName?: string; previewUrl?: string }
async function itunesSuche(lied: Lied, k: HitsterKarte): Promise<string | undefined> {
  const bekannt = gemerkte()[`${k.liste}/${k.nummer}`]
  if (bekannt && /^\d+$/.test(bekannt)) {
    const url = await itunes(bekannt).catch(() => undefined)
    if (url) return url
  }
  const q = `${hauptinterpret(lied.interpret)} ${kurztitel(lied.titel)}`
  const a = await jsonp<{ results?: ItunesSong[] }>(itunesSuchadresse(q))
  const treffer = passenderTreffer(lied, (a.results ?? []).filter((t) => t.previewUrl), (t) => t.trackName ?? '', (t) => t.artistName ?? '')
  merke(k, treffer?.trackId)
  return treffer?.previewUrl
}

export type Dienst = 'deezer' | 'itunes'
export interface Suche {
  url?: string
  dienst?: Dienst
  /** true = ein Dienst war nicht erreichbar, ein neuer Versuch lohnt sich. */
  gestoert: boolean
  /** Hitster-Ausgabe oder Kartennummer ist nicht in unseren Listen. */
  unbekannt?: boolean
}

/** Sucht der Reihe nach eine spielbare Vorschau. `ohne` überspringt Dienste, deren Ton nicht lief. */
export async function findeVorschau(karte: Karte, ohne: ReadonlySet<Dienst> = new Set()): Promise<Suche> {
  let gestoert = false
  let lied: Lied | null = null
  if (karte.hitster) {
    try {
      lied = await findeLied(karte.hitster)
    } catch {
      return { gestoert: true }
    }
    if (!lied) return { gestoert: false, unbekannt: true }
  }
  const frage = (dienst: Dienst): Promise<string | undefined> => {
    if (lied) return dienst === 'deezer' ? deezerSuche(lied) : itunesSuche(lied, karte.hitster!)
    return dienst === 'deezer' ? deezer(karte.deezer!) : itunes(karte.itunes!)
  }
  // iTunes zuerst: Deezers öffentlicher Zugang endet im Januar 2027 und hilft bis dahin nur aus.
  const dienste = (['itunes', 'deezer'] as const).filter((d) => (lied || karte[d]) && !ohne.has(d))
  return new Promise((fertig) => {
    let offen = 0
    let naechster = 0
    let gefunden = false
    let uhr: ReturnType<typeof setTimeout> | undefined
    const starte = () => {
      clearTimeout(uhr)
      if (gefunden) return
      const dienst = dienste[naechster++]
      if (!dienst) {
        if (!offen) fertig({ gestoert })
        return
      }
      offen++
      // Trödelt ein Dienst, läuft der nächste schon mit. Wer zuerst Ton liefert, gewinnt.
      uhr = setTimeout(starte, 2000)
      frage(dienst).then(
        (url) => {
          if (!url?.startsWith('https://')) return
          gefunden = true
          fertig({ url, dienst, gestoert })
        },
        () => { gestoert = true },
      ).finally(() => { offen--; starte() })
    }
    starte()
  })
}
