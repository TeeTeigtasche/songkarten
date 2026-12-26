import type { Stil } from './daten'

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
/** Sehr helle Farben wären als Rahmen auf Weiß kaum zu sehen. */
export const rahmenfarbe = (stil: Stil, farben: string[]): string => (stil === 'eigen' && kontrast(farben[0], '#ffffff') >= 3 ? farben[0] : GRUEN)
