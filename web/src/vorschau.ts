import { config } from './config'
import type { Karte } from './karte'

/**
 * Deezer und iTunes erlauben normale Browser-Abfragen (CORS) nicht oder nur unzuverlässig.
 * Beide bieten offiziell JSONP an: Die Antwort kommt als kleines Skript.
 */
function jsonp<T>(url: string, fristMs = 7000): Promise<T> {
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

async function itunes(id: string): Promise<string | undefined> {
  const a = await jsonp<{ results?: { previewUrl?: string }[] }>(
    `https://itunes.apple.com/lookup?id=${id}&country=${config.land}`,
  )
  return a.results?.[0]?.previewUrl
}

export type Dienst = 'deezer' | 'itunes'
export interface Suche {
  url?: string
  dienst?: Dienst
  /** true = ein Dienst war nicht erreichbar, ein neuer Versuch lohnt sich. */
  gestoert: boolean
}

/** Sucht der Reihe nach eine spielbare Vorschau. `ohne` überspringt Dienste, deren Ton nicht lief. */
export async function findeVorschau(karte: Karte, ohne: ReadonlySet<Dienst> = new Set()): Promise<Suche> {
  let gestoert = false
  for (const dienst of ['deezer', 'itunes'] as const) {
    const id = karte[dienst]
    if (!id || ohne.has(dienst)) continue
    try {
      const url = await (dienst === 'deezer' ? deezer(id) : itunes(id))
      if (url?.startsWith('https://')) return { url, dienst, gestoert }
    } catch {
      gestoert = true
    }
  }
  return { gestoert }
}
