import { schluessel } from './abgleich'
import type { Farbsatz, Farbwahl, Song } from './daten'

export const SCHWARZ = '#111111'
export const GRUEN = '#14302b'
/** 2000er, 2010er, ..., 1990er. Alle dunkel genug für weiße Schrift. */
export const FARBEN = ['#2b66a8', '#6a4c93', '#b0323f', '#5b4636', '#4d5a66', '#4a6b2a', '#80600a', '#a34a16', '#a82e70', '#17705f']

const helligkeit = (f: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => { const k = parseInt(f.slice(i, i + 2), 16) / 255; return k <= 0.04045 ? k / 12.92 : ((k + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const kontrast = (a: string, b: string): number => {
  const [h, d] = [helligkeit(a), helligkeit(b)].sort((x, y) => y - x)
  return (h + 0.05) / (d + 0.05)
}
export const schriftfarbe = (grund: string): string => (kontrast('#ffffff', grund) >= kontrast(SCHWARZ, grund) ? '#ffffff' : SCHWARZ)
/** Rahmen vorne, bei allen Karten gleich. Sehr helle Farben wären auf Weiß kaum zu sehen. */
export function rahmenfarbe(f: Farbwahl): string {
  const wunsch = f.stil === 'eigen' ? f.farben[0] : f.stil === 'gruen' ? f.alle?.grund : undefined
  return wunsch && kontrast(wunsch, '#ffffff') >= 3 ? wunsch : GRUEN
}

/**
 * Wo QR-Code und Zeichen auf der Vorderseite sitzen, als Anteil der Kartengröße.
 * Ein Zeichen steht unten. Ab zwei bekommt jedes seine eigene Seite, und der QR-Code rückt in die Mitte.
 * Zwischen Zeichen und Code bleiben mindestens 3,5 mm Weiß, sonst wird das Scannen unsicher.
 */
export function vorderseite(anzahl: number): { qr: number; oben: number; groesse: number; plaetze: [number, number][] } {
  const [oben, unten, links, rechts]: [number, number][] = [[0.5, 0.115], [0.5, 0.885], [0.115, 0.5], [0.885, 0.5]]
  if (anzahl < 2) return { qr: 0.64, oben: 0.12, groesse: 0.108, plaetze: [[0.5, 0.875]] }
  return { qr: 0.56, oben: 0.22, groesse: 0.09, plaetze: anzahl === 2 ? [links, rechts] : anzahl === 3 ? [links, rechts, unten] : [oben, rechts, unten, links] }
}

/** Zeitraum für die Farbe: ab 1900 das Jahrzehnt, davor das Jahrhundert. */
export const zeitraum = (jahr: number): number => (jahr >= 1900 ? Math.floor(jahr / 10) * 10 : Math.floor(jahr / 100) * 100)
export const zeitraumName = (z: number): string => (z >= 1900 ? `${z}er` : `${z / 100 + 1}. Jh.`)
export const standardfarbe = (z: number): string => (z >= 1930 ? FARBEN[(z / 10) % 10] : '#3a3a3a')

type Karte = Pick<Song, 'jahr' | 'itunes' | 'titel' | 'interpret'>
/** Unter welchem Schlüssel die Farbe einer einzelnen Karte steht. */
export const farbschluessel = (s: Karte): string => s.itunes || schluessel(s)[0]
export const einzelfarben = (f: Farbwahl, s: Karte): Farbsatz | undefined => f.einzeln?.[farbschluessel(s)] ?? f.einzeln?.[schluessel(s)[0]]

/** Farben einer Rückseite. `nr` ist die Position im Druck. Einzelne Karte geht vor Jahrzehnt, das vor dem Rest. */
export function rueckfarben(f: Farbwahl, s: Karte, nr: number): Required<Farbsatz> {
  const z = zeitraum(Number(s.jahr))
  const einzeln = einzelfarben(f, s) ?? {}
  const gruppe = (f.stil === 'bunt' ? f.jahrzehnte?.[z] : f.alle) ?? {}
  const grund = einzeln.grund ?? (f.stil === 'eigen' ? f.farben[nr % f.farben.length] : gruppe.grund ?? (f.stil === 'bunt' ? standardfarbe(z) : GRUEN))
  const schrift = grund === GRUEN ? '#f4ead5' : schriftfarbe(grund)
  return {
    grund,
    zahl: einzeln.zahl ?? gruppe.zahl ?? (grund === GRUEN ? '#ff7a45' : schrift),
    interpret: einzeln.interpret ?? gruppe.interpret ?? schrift,
    titel: einzeln.titel ?? gruppe.titel ?? schrift,
  }
}
export const schlechtLesbar = (f: Required<Farbsatz>): boolean => [f.zahl, f.interpret, f.titel].some((t) => kontrast(t, f.grund) < 2.5)
