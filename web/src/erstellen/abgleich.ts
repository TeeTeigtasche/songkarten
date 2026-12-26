/** Titel vergleichen und Listen zusammenführen. Gleiche Regeln wie generator/abgleich.py. */
import type { Liste, Song } from './daten'

/** In CSV-Listen: "Titel A | Titel B" und "Interpret A | Interpret B" werden der Reihe nach gesucht. */
export const WAHL = ' | '

const ZUSATZ = String.raw`(?:\d{4}\s*)?(?:digital(?:ly)?\s*)?re-?master(?:ed)?(?:\s*\d{4})?(?:\s*version)?|(?:single|album|radio|original|mono|stereo)\s*(?:version|edit|mix)(?:\s*/.*)?|radio edit|bonus track|mono|stereo|explicit|from (?:the |["'“‘]).*|aus (?:dem |["'„‚]).*|\d{4} (?:mix|version)`
const KLAMMER = new RegExp(String.raw`\s*[(\[]\s*(?:${ZUSATZ})\s*[)\]]`, 'gi')
const STRICH = new RegExp(String.raw`\s+[-–—]\s+(?:${ZUSATZ})\s*$`, 'gi')
const FEAT = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s([^)\]]*)[)\]]/i
const FASSUNG = /\b(live|acoustic|akustik|unplugged|remix|karaoke|instrumental|demo|re-?recorded|taylor's version|sped up|slowed)\b/i

export function titelSaeubern(titel: string): string {
  let neu = titel
  for (let i = 0; i < 3; i++) neu = neu.replace(KLAMMER, '').replace(STRICH, '')
  return neu.trim() || titel.trim()
}
export const suchtitel = (titel: string): string => titelSaeubern(titel).replace(new RegExp(FEAT, 'gi'), '').trim() || titel.trim()
export const andereFassung = (titel: string): boolean => FASSUNG.test(titel)
export const normal = (s: string): string =>
  s.toLowerCase().replace(/ß/g, 'ss').replace(/&/g, ' and ').normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}_\s]/gu, '').split(/\s+/).filter(Boolean).join(' ')

/** Anteil gemeinsamer Zeichen in gleicher Reihenfolge, 0 bis 1 (Ratcliff/Obershelp). */
export function aehnlich(a: string, b: string): number {
  const [x, y] = [normal(a), normal(b)]
  if (!x || !y) return 0
  const gleich = (s: string, t: string): number => {
    let [laenge, i0, j0] = [0, 0, 0]
    let vor: number[] = []
    for (let i = 0; i < s.length; i++) {
      const zeile: number[] = []
      for (let j = 0; j < t.length; j++) {
        if (s[i] !== t[j]) continue
        const k = (zeile[j] = (vor[j - 1] ?? 0) + 1)
        if (k > laenge) [laenge, i0, j0] = [k, i - k + 1, j - k + 1]
      }
      vor = zeile
    }
    return laenge ? laenge + gleich(s.slice(0, i0), t.slice(0, j0)) + gleich(s.slice(i0 + laenge), t.slice(j0 + laenge)) : 0
  }
  return x === y ? 1 : (2 * gleich(x, y)) / (x.length + y.length)
}
export function kuenstlerPasst(gesucht: string, gefunden: string): boolean {
  const [g, f] = [normal(gesucht), normal(gefunden)]
  if (!g || !f) return false
  return ` ${f} `.includes(` ${g} `) || ` ${g} `.includes(` ${f} `) || aehnlich(g, f) >= 0.85
}
export const titelPasst = (gesucht: string, gefunden: string): boolean =>
  andereFassung(gesucht) === andereFassung(gefunden) && aehnlich(suchtitel(gesucht), suchtitel(gefunden)) >= 0.88

export interface Treffer { id: string; titel: string; interpret: string; dauer: number; jahr: string; ton: string }
/** Bester sicherer Treffer. Lieber keiner als der falsche Song. */
export function besterTreffer(titel: string, interpret: string, dauer: number, liste: Treffer[]): Treffer | undefined {
  return liste
    .filter((t) => titelPasst(titel, t.titel) && kuenstlerPasst(interpret, t.interpret))
    .map((t) => ({ t, weit: t.dauer && dauer ? Math.abs(t.dauer - dauer) : 5000 }))
    .filter(({ weit }) => weit <= 15000)
    .sort((a, b) => a.weit - b.weit)[0]?.t
}

export function jahrAus(datum: string): string {
  const jahr = /^\d{4}/.exec(datum)?.[0] ?? ''
  return Number(jahr) >= 1000 && Number(jahr) <= 2100 ? jahr : ''
}
export const jahrGueltig = (jahr: string): boolean => /^\d{4}$/.test(jahr) && !!jahrAus(jahr)
export const druckbar = (s: Song): boolean => !s.aus && !!s.itunes && jahrGueltig(s.jahr)

/** Kürzt für den Druck: kein "(feat. X)", wenn X schon beim Interpreten steht, und höchstens drei Namen. */
export function kartentext(titel: string, interpret: string): [string, string] {
  const m = FEAT.exec(titel)
  if (m && normal(interpret).includes(normal(m[1]))) titel = titel.replace(FEAT, '').trim() || titel
  const namen = interpret.split(', ')
  return [titel, namen.length <= 4 ? interpret : `${namen.slice(0, 3).join(', ')} u. a.`]
}

/** Woran wir denselben Song erkennen. Bei Ausweich-Interpreten zählt jeder davon. */
export function schluessel(s: { titel: string; interpret: string }): string[] {
  const titel = normal(titelSaeubern(s.titel.split(WAHL)[0]))
  return s.interpret.split(WAHL).map((i) => `${titel}|${normal(i.split(',')[0])}`)
}
export function ohneDoppelte(songs: Song[], schon: Song[] = []): Song[] {
  const da = new Set(schon.flatMap(schluessel))
  return songs.filter((s) => {
    const k = schluessel(s)
    if (k.some((x) => da.has(x))) return false
    k.forEach((x) => da.add(x))
    return true
  })
}
export const songsAus = (listen: Liste[], ids: string[]): Song[] => ohneDoppelte(listen.filter((l) => ids.includes(l.id)).flatMap((l) => l.songs).filter((s) => !s.aus))

/** Mischt immer gleich, solange der Name gleich bleibt. So passen nachgedruckte Blätter zusammen. */
export function mische<T>(liste: T[], name: string): T[] {
  let z = 2166136261
  for (const b of new TextEncoder().encode(name)) z = Math.imul(z ^ b, 16777619)
  const zufall = () => {
    z = (z + 0x6d2b79f5) | 0
    let t = Math.imul(z ^ (z >>> 15), 1 | z)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const neu = [...liste]
  for (let i = neu.length - 1; i > 0; i--) {
    const j = Math.floor(zufall() * (i + 1));
    [neu[i], neu[j]] = [neu[j], neu[i]]
  }
  return neu
}
