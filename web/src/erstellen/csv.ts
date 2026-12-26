/** Listen als CSV lesen und schreiben. Kennt Exportify (auch deutsch), TuneMyMusic und eigene Dateien. */
import { unzipSync } from 'fflate'
import { titelSaeubern, WAHL } from './abgleich'
import { neuerSong, type Song } from './daten'

const FELDER = {
  uri: ['track uri', 'spotify id', 'spotify uri', 'track id'],
  titel: ['track name', 'titel', 'title', 'song', 'track'],
  interpret: ['artist name s', 'künstlername n', 'artist name', 'artist names', 'interpret', 'artist', 'künstler'],
  dauer: ['track duration ms', 'track dauer ms', 'duration ms'],
  jahr: ['jahr', 'year'],
  itunes: ['itunes id'],
  datum: ['album release date', 'veröffentlichungsdatum des albums', 'release date'],
}
type Feld = keyof typeof FELDER

export function zeilen(text: string, trenner: string): string[][] {
  const alle: string[][] = []
  let zeile: string[] = []
  let feld = ''
  let zitat = false
  const ende = () => { zeile.push(feld); if (zeile.some((f) => f)) alle.push(zeile); zeile = []; feld = '' }
  for (let i = 0; i < text.length; i++) {
    const z = text[i]
    if (zitat) {
      if (z !== '"') feld += z
      else if (text[i + 1] === '"') { feld += '"'; i++ } else zitat = false
    } else if (z === '"' && !feld) zitat = true
    else if (z === trenner) { zeile.push(feld); feld = '' }
    else if (z === '\n') ende()
    else if (z !== '\r') feld += z
  }
  ende()
  return alle
}

export function liesCsv(name: string, inhalt: Uint8Array): Song[] {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(inhalt)
  } catch {
    text = new TextDecoder('windows-1252').decode(inhalt) // von Excel neu gespeichert
  }
  text = text.replace(/^\ufeff/, '')
  const erste = text.split('\n', 1)[0]
  const trenner = [',', ';', '\t'].reduce((a, b) => (erste.split(b).length > erste.split(a).length ? b : a))
  const [kopf = [], ...rest] = zeilen(text, trenner)
  const namen = kopf.map((k) => k.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}_]+/gu, ' ').trim())
  const ort = Object.fromEntries(Object.entries(FELDER).map(([f, n]) => [f, namen.indexOf(n.find((x) => namen.includes(x)) ?? '\0')])) as Record<Feld, number>
  if (ort.titel < 0 || ort.interpret < 0) throw new Error(`In „${name}“ finde ich keine Spalten für Titel und Interpret.`)
  const songs: Song[] = []
  for (const z of rest) {
    const w = (f: Feld) => (z[ort[f]] ?? '').trim()
    if (!w('titel') || !w('interpret')) continue
    songs.push(neuerSong({
      titel: w('titel').includes(WAHL) ? w('titel') : titelSaeubern(w('titel')),
      interpret: w('interpret').replaceAll('\\,', ',').replace(/\s*;\s*/g, ', '),
      jahr: /^\d{4}$/.test(w('jahr')) ? w('jahr') : '',
      itunes: /^\d{1,15}$/.test(w('itunes')) ? w('itunes') : '',
      spotify: /^(?:spotify:track:|https:\/\/open\.spotify\.com\/track\/)?([A-Za-z0-9]{22})(?:\?.*)?$/.exec(w('uri'))?.[1] ?? '',
      datum: w('datum'),
      dauer: /^\d+$/.test(w('dauer')) ? Number(w('dauer')) : 0,
    }))
  }
  if (!songs.length) throw new Error(`In „${name}“ stehen keine Songs.`)
  return songs
}

/** Eine CSV oder eine ZIP mit mehreren CSVs. */
export function liesDatei(name: string, inhalt: Uint8Array): { name: string; songs: Song[] }[] {
  const stamm = (n: string) => n.replace(/^.*[/\\]/, '').replace(/\.csv$/i, '').replaceAll('_', ' ').slice(0, 60)
  if (/\.csv$/i.test(name)) return [{ name: stamm(name), songs: liesCsv(name, inhalt) }]
  if (!/\.zip$/i.test(name)) throw new Error(`„${name}“ ist keine CSV-Datei.`)
  let teile: Record<string, Uint8Array>
  try {
    teile = unzipSync(inhalt, { filter: (d) => /\.csv$/i.test(d.name) && !/saved_albums|__MACOSX/.test(d.name) && d.originalSize < 20e6 })
  } catch {
    throw new Error(`„${name}“ ist beschädigt.`)
  }
  if (!Object.keys(teile).length) throw new Error(`In „${name}“ ist keine CSV-Datei.`)
  return Object.entries(teile).map(([n, i]) => ({ name: stamm(n), songs: liesCsv(n, i) }))
}

export function alsCsv(songs: Song[]): string {
  const f = (w: string) => (/[;"\n]/.test(w) ? `"${w.replaceAll('"', '""')}"` : w)
  // Kommas trennen Interpreten. Ein Semikolon würde beim Einlesen zum Komma.
  return `\ufeff${[['Titel', 'Interpret', 'Jahr', 'iTunes-ID'], ...songs.map((s) => [s.titel, s.interpret, s.jahr, s.itunes])].map((z) => z.map(f).join(';')).join('\r\n')}\r\n`
}
