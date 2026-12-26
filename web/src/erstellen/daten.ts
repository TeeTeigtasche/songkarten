/** Profile, Listen und Sets. Alles liegt nur in diesem Browser (IndexedDB). */
export interface Song {
  titel: string
  interpret: string
  jahr: string
  itunes: string
  spotify: string
  /** Erscheinungsdatum des Albums laut Spotify-Export */
  datum: string
  dauer: number
  /** true = bei iTunes gesucht, auch wenn nichts gefunden wurde */
  gesucht: boolean
  /** Nicht drucken */
  aus?: boolean
}
export interface Liste { id: string; name: string; songs: Song[] }
export type Stil = 'gruen' | 'bunt' | 'eigen'
export interface Farbwahl {
  stil: Stil
  /** Stil „eigen“: wechseln sich ab */
  farben: string[]
  /** Stil „bunt“: geänderte Farben, Schlüssel ist der Beginn des Zeitraums (1980, vor 1900 das Jahrhundert) */
  jahrzehnte?: Record<string, string>
  /** Einzeln gefärbte Karten, Schlüssel ist die iTunes-ID */
  einzeln?: Record<string, string>
}
export interface KartenSet extends Farbwahl { id: string; name: string; listen: string[]; zeichen: string[]; mischen: boolean }
export interface Druck { duplex: 'lange_kante' | 'kurze_kante'; versatzX: number; versatzY: number }
export interface Profil { id: string; name: string; listen: Liste[]; sets: KartenSet[]; druck: Druck }

export const SYMBOLE: Record<string, string> = { kreuz: 'Kreuz', note: 'Note', stern: 'Stern', herz: 'Herz', krone: 'Krone', blitz: 'Blitz' }
export const neueId = (): string => Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
export const neuerSong = (s: Partial<Song> & { titel: string; interpret: string }): Song =>
  ({ jahr: '', itunes: '', spotify: '', datum: '', dauer: 0, gesucht: !!s.itunes, ...s })
export const neuesProfil = (name: string): Profil =>
  ({ id: neueId(), name, listen: [], sets: [], druck: { duplex: 'lange_kante', versatzX: 0, versatzY: 0 } })

const text = (w: unknown, max = 300): string => (typeof w === 'string' || typeof w === 'number' ? String(w).slice(0, max) : '')
const reihe = (w: unknown): Record<string, unknown>[] => (Array.isArray(w) ? w.filter((x) => x && typeof x === 'object') : [])
const zahl = (w: unknown): number => (typeof w === 'number' && Math.abs(w) <= 20 ? w : 0)

const FARBE = /^#[0-9a-f]{6}$/i
const farbtafel = (w: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(w && typeof w === 'object' ? w : {}).filter(([k, f]) => /^\d{1,15}$/.test(k) && FARBE.test(text(f, 7))).slice(0, 5000)) as Record<string, string>

/** Prüft eine Profil-Datei. Sie kann von jemand anderem kommen, deshalb wird nur Bekanntes übernommen. */
export function profilAusDatei(inhalt: string): Profil {
  let d: Record<string, unknown>
  try {
    d = JSON.parse(inhalt)
  } catch {
    throw new Error('Diese Datei ist kein Songkarten-Profil.')
  }
  if (!d || d.art !== 'songkarten-profil') throw new Error('Diese Datei ist kein Songkarten-Profil.')
  const p = neuesProfil(text(d.name, 40).trim() || 'Profil')
  p.listen = reihe(d.listen).map((l) => ({
    id: text(l.id, 40) || neueId(),
    name: text(l.name, 60) || 'Liste',
    songs: reihe(l.songs).filter((s) => s.titel && s.interpret).map((s) => neuerSong({
      titel: text(s.titel), interpret: text(s.interpret), jahr: /^\d{4}$/.test(text(s.jahr)) ? text(s.jahr) : '',
      itunes: /^\d{1,15}$/.test(text(s.itunes)) ? text(s.itunes) : '', spotify: /^[A-Za-z0-9]{22}$/.test(text(s.spotify)) ? text(s.spotify) : '',
      datum: text(s.datum, 10), dauer: Number(s.dauer) || 0, gesucht: s.gesucht === true, ...(s.aus === true ? { aus: true } : {}),
    })),
  }))
  p.sets = reihe(d.sets).map((s) => {
    const farben = (Array.isArray(s.farben) ? s.farben : []).map((f) => text(f, 7)).filter((f) => FARBE.test(f)).slice(0, 6)
    const zeichen = (Array.isArray(s.zeichen) ? s.zeichen : []).map((z) => text(z, 60)).filter((z) => z in SYMBOLE || /^[0-9a-f-]+$/.test(z)).slice(0, 4)
    return {
      id: neueId(), name: text(s.name, 60) || 'Set', listen: (Array.isArray(s.listen) ? s.listen : []).map((l) => text(l, 40)),
      zeichen: zeichen.length ? zeichen : ['note'], farben, mischen: s.mischen !== false,
      jahrzehnte: farbtafel(s.jahrzehnte), einzeln: farbtafel(s.einzeln),
      stil: s.stil === 'bunt' || (s.stil === 'eigen' && farben.length) ? s.stil as Stil : 'gruen',
    }
  })
  const k = (d.druck ?? {}) as Record<string, unknown>
  p.druck = { duplex: k.duplex === 'kurze_kante' ? 'kurze_kante' : 'lange_kante', versatzX: zahl(k.versatzX), versatzY: zahl(k.versatzY) }
  return p
}
export const profilAlsDatei = (p: Profil): string => JSON.stringify({ art: 'songkarten-profil', version: 1, ...p }, null, 1)

// --- Speicher ---

let db: Promise<IDBDatabase> | undefined
const offen = (): Promise<IDBDatabase> => (db ??= new Promise((ok, fehler) => {
  const a = indexedDB.open('songkarten', 1)
  a.onupgradeneeded = () => a.result.createObjectStore('profile', { keyPath: 'id' })
  a.onsuccess = () => ok(a.result)
  a.onerror = () => fehler(a.error)
}))
async function tue<T>(modus: IDBTransactionMode, was: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const vorgang = (await offen()).transaction('profile', modus)
  const anfrage = was(vorgang.objectStore('profile'))
  return new Promise((ok, fehler) => {
    vorgang.oncomplete = () => ok(anfrage.result)
    vorgang.onerror = vorgang.onabort = () => fehler(vorgang.error ?? new Error('Speichern fehlgeschlagen'))
  })
}
export const alleProfile = (): Promise<Profil[]> => tue('readonly', (s) => s.getAll() as IDBRequest<Profil[]>)
export const sichereProfil = (p: Profil): Promise<unknown> => tue('readwrite', (s) => s.put(p))
export const loescheProfil = (id: string): Promise<unknown> => tue('readwrite', (s) => s.delete(id))
