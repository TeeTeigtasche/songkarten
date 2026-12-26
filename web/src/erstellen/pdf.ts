/** Druckbogen: Seite 1 QR-Codes, Seite 2 passende Rückseiten, und so weiter. Maße wie in generator/pdf.py. */
import { jsPDF } from 'jspdf'
import { encode } from 'uqr'
import fettUrl from '../../../generator/schriften/DejaVuSansCondensed-Bold.ttf?url'
import normalUrl from '../../../generator/schriften/DejaVuSansCondensed.ttf?url'
import { kartentext } from './abgleich'
import { SYMBOLE, type Druck, type Song, type Stil } from './daten'
import { FARBEN, GRUEN, rahmenfarbe, schriftfarbe, SCHWARZ } from './farben'

const [BREITE, HOEHE, RAND, FELD, G] = [210, 297, 8, 3, 60]
const PT = 25.4 / 72
const SPALTEN = Math.floor((BREITE - 2 * RAND + 0.01) / G)
const ZEILEN = Math.floor((HOEHE - 2 * RAND + 0.01) / G)
export const JE_SEITE = SPALTEN * ZEILEN
const X0 = (BREITE - SPALTEN * G) / 2
const Y0 = (HOEHE - ZEILEN * G) / 2

/** Linke obere Ecke von Karte i. Auf der Rückseite gespiegelt, damit sie nach dem Wenden dahinter liegt. */
export function platz(i: number, hinten: boolean, duplex: Druck['duplex']): [number, number] {
  let [z, s] = [Math.floor(i / SPALTEN), i % SPALTEN]
  if (hinten && duplex === 'lange_kante') s = SPALTEN - 1 - s
  else if (hinten) z = ZEILEN - 1 - z
  return [X0 + s * G, Y0 + z * G]
}

type Punkte = [number, number][]
const vieleck = (doc: jsPDF, p: Punkte) => { p.forEach(([x, y], i) => (i ? doc.lineTo(x, y) : doc.moveTo(x, y))); doc.close() }

/** Symbol mit Kantenlänge g, Mittelpunkt (mx, my). Die Formen sind auf 100 × 100 mit y nach oben beschrieben. */
function symbol(doc: jsPDF, name: string, mx: number, my: number, g: number, farbe: string): void {
  const p = (x: number, y: number): [number, number] => [mx + ((x - 50) * g) / 100, my - ((y - 50) * g) / 100]
  const form = (...q: Punkte) => vieleck(doc, q.map(([x, y]) => p(x, y)))
  doc.setFillColor(farbe)
  if (name === 'kreuz') form([42, 0], [58, 0], [58, 56], [84, 56], [84, 72], [58, 72], [58, 100], [42, 100], [42, 72], [16, 72], [16, 56], [42, 56])
  else if (name === 'stern') form(...Array.from({ length: 10 }, (_, i): [number, number] => { const r = i % 2 ? 21 : 52; return [50 + r * Math.sin((Math.PI * i) / 5), 47 + r * Math.cos((Math.PI * i) / 5)] }))
  else if (name === 'krone') form([10, 12], [90, 12], [98, 78], [70, 50], [50, 92], [30, 50], [2, 78])
  else if (name === 'blitz') form([60, 100], [14, 44], [44, 44], [36, 0], [86, 60], [54, 60])
  else if (name === 'herz') {
    doc.moveTo(...p(50, 6))
    for (const [a, b, c] of [[[0, 44], [-4, 92], [28, 92]], [[42, 92], [50, 80], [50, 74]], [[50, 80], [58, 92], [72, 92]], [[104, 92], [100, 44], [50, 6]]] as [number, number][][]) doc.curveTo(...p(...a), ...p(...b), ...p(...c))
    doc.close()
  } else {
    const k = g / 100
    doc.ellipse(...p(25, 13), 17 * k, 13 * k, 'F')
    doc.ellipse(...p(77, 23), 17 * k, 13 * k, 'F')
    form([34, 13], [42, 13], [42, 74], [86, 84], [86, 23], [94, 23], [94, 100], [34, 86])
  }
  doc.fill()
}

/** Größte Schrift, bei der der Text in max Zeilen passt. Zur Not mit Auslassungspunkten. */
export function umbrechen(text: string, breite: (s: string, gr: number) => number, start: number, minimum: number, platzBreite: number, max: number): [string[], number] {
  const passt = (s: string, g: number) => breite(s, g) <= platzBreite
  let zeilen: string[] = []
  for (let gr = start; ; gr = Math.max(minimum, gr - 0.5)) {
    zeilen = []
    let aktuell = ''
    let ok = true
    for (const wort of text.split(/\s+/)) {
      const probe = `${aktuell} ${wort}`.trim()
      if (passt(probe, gr)) { aktuell = probe; continue }
      if (aktuell) zeilen.push(aktuell)
      aktuell = wort
      ok &&= passt(wort, gr)
    }
    zeilen.push(aktuell)
    if (ok && zeilen.length <= max) return [zeilen, gr]
    if (gr <= minimum) break
  }
  return [zeilen.slice(0, max).map((z, i) => {
    if (passt(z, minimum) && !(i === max - 1 && zeilen.length > max)) return z
    while (z && !passt(`${z}…`, minimum)) z = z.slice(0, -1)
    return `${z.trimEnd()}…`
  }), minimum]
}

let schriften: Promise<[string, string]> | undefined
async function binaer(url: string): Promise<string> {
  const a = await fetch(url)
  if (!a.ok) throw new Error('Die Schrift lässt sich nicht laden. Bist du online?')
  const b = new Uint8Array(await a.arrayBuffer())
  let s = ''
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768))
  return s
}
async function leinwand(titel: string): Promise<jsPDF> {
  schriften ??= Promise.all([binaer(normalUrl), binaer(fettUrl)])
  schriften.catch(() => { schriften = undefined })
  const [normal, fett] = await schriften
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true })
  doc.addFileToVFS('karte.ttf', normal).addFont('karte.ttf', 'Karte', 'normal')
  doc.addFileToVFS('fett.ttf', fett).addFont('fett.ttf', 'Karte', 'bold')
  doc.setFont('Karte', 'normal')
  doc.setProperties({ title: titel })
  doc.viewerPreferences({ PrintScaling: 'None' })
  return doc
}

function schnittmarken(doc: jsPDF): void {
  doc.setDrawColor(SCHWARZ).setLineWidth(0.09)
  for (let i = 0; i <= SPALTEN; i++) for (const y of [Y0 - 6.5, HOEHE - Y0 + 1.5]) doc.line(X0 + i * G, y, X0 + i * G, y + 5)
  for (let i = 0; i <= ZEILEN; i++) for (const x of [X0 - 6.5, BREITE - X0 + 1.5]) doc.line(x, Y0 + i * G, x + 5, Y0 + i * G)
}

async function emoji(code: string, farbig: boolean): Promise<HTMLCanvasElement> {
  const bild = new Image()
  bild.src = `${import.meta.env.BASE_URL}emoji/${code}.png`
  try {
    await bild.decode()
  } catch {
    throw new Error('Ein Emoji lässt sich nicht laden. Bist du online?')
  }
  const c = Object.assign(document.createElement('canvas'), { width: bild.naturalWidth, height: bild.naturalHeight })
  const k = c.getContext('2d')!
  k.drawImage(bild, 0, 0)
  if (!farbig) {
    const d = k.getImageData(0, 0, c.width, c.height)
    for (let i = 0; i < d.data.length; i += 4) d.data[i] = d.data[i + 1] = d.data[i + 2] = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2]
    k.putImageData(d, 0, 0)
  }
  return c
}

export function qrText(s: Song, adresse: string): string {
  return `${adresse.split('#')[0].replace(/\/$/, '')}/#K1.${s.spotify || '-'}.-.${s.itunes || '-'}`
}

export interface Aussehen { zeichen: string[]; stil: Stil; farben: string[]; farbig: boolean; druck: Druck; adresse: string; titel: string }

export async function kartenPdf(songs: Song[], a: Aussehen, fortschritt: (seite: number, gesamt: number) => void = () => {}): Promise<Blob> {
  const doc = await leinwand(a.titel)
  const bilder = new Map<string, HTMLCanvasElement>()
  for (const z of a.zeichen) if (!(z in SYMBOLE)) bilder.set(z, await emoji(z, a.farbig))
  const rahmen = a.farbig ? rahmenfarbe(a.stil, a.farben) : SCHWARZ
  const breite = (stil: string) => (s: string, gr: number) => doc.setFont('Karte', stil).setFontSize(gr).getTextWidth(s)

  const vorne = (s: Song, x: number, y: number) => {
    doc.setDrawColor(rahmen).setLineWidth(a.farbig ? 0.9 : 0.3)
    doc.roundedRect(x + FELD, y + FELD, G - 2 * FELD, G - 2 * FELD, 4, 4, 'S')
    a.zeichen.forEach((z, i) => {
      const [mx, my] = [x + G / 2 + (i - (a.zeichen.length - 1) / 2) * G * 0.14, y + G * 0.875]
      const bild = bilder.get(z)
      if (bild) doc.addImage(bild, 'PNG', mx - G * 0.054, my - G * 0.054, G * 0.108, G * 0.108, z, 'FAST')
      else symbol(doc, z, mx, my, G * 0.085, rahmen)
    })
    const { data, size } = encode(qrText(s, a.adresse), { ecc: 'M', border: 0 })
    const seite = G * 0.64
    const m = seite / size
    const [qx, qy] = [x + (G - seite) / 2, y + G * 0.12]
    doc.setFillColor('#000000')
    data.forEach((reihe, z) => {
      for (let i = 0; i < size; i++) {
        if (!reihe[i]) continue
        const start = i
        while (i < size && reihe[i]) i++
        // Alle Teile in einem Pfad: So bleiben zwischen den Reihen keine feinen weißen Linien.
        doc.rect(qx + start * m, qy + z * m, (i - start) * m, m, null)
      }
    })
    doc.fill()
  }
  const hinten = (s: Song, x: number, y: number, nr: number) => {
    const eigen = a.stil === 'eigen' ? a.farben[nr % a.farben.length] : ''
    const jahr = Number(s.jahr)
    const grund = eigen || (a.stil === 'gruen' ? GRUEN : jahr >= 1930 ? FARBEN[Math.floor(jahr / 10) % 10] : '#3a3a3a')
    let [text, zahl] = [SCHWARZ, SCHWARZ]
    if (a.farbig) {
      doc.setFillColor(grund).roundedRect(x + FELD, y + FELD, G - 2 * FELD, G - 2 * FELD, 4, 4, 'F')
      ;[text, zahl] = eigen ? [schriftfarbe(eigen), schriftfarbe(eigen)] : a.stil === 'gruen' ? ['#f4ead5', '#ff7a45'] : ['#ffffff', '#ffffff']
    }
    const block = (t: string, stil: string, start: number, mitte: number, max: number, farbe: string) => {
      const [reihen, gr] = umbrechen(t, breite(stil), start, 6, G - 2 * FELD - 5, max)
      doc.setFont('Karte', stil).setFontSize(gr).setTextColor(farbe)
      const hoehe = gr * 1.18 * PT
      reihen.forEach((r, i) => doc.text(r, x + G / 2, y + mitte + gr * 0.35 * PT + (i - (reihen.length - 1) / 2) * hoehe, { align: 'center' }))
    }
    const [titel, interpret] = kartentext(s.titel, s.interpret)
    block(interpret, 'bold', 12.5, G * 0.21, 3, text)
    block(s.jahr, 'bold', 46, G * 0.495, 1, zahl)
    block(titel, 'normal', 12.5, G * 0.78, 3, text)
  }

  const seiten = Math.ceil(songs.length / JE_SEITE)
  for (let n = 0; n < seiten; n++) {
    fortschritt(n, seiten)
    await new Promise((ok) => setTimeout(ok)) // Anzeige zwischendurch auffrischen
    const gruppe = songs.slice(n * JE_SEITE, (n + 1) * JE_SEITE)
    if (n) doc.addPage()
    schnittmarken(doc)
    gruppe.forEach((s, i) => vorne(s, ...platz(i, false, a.druck.duplex)))
    doc.addPage()
    gruppe.forEach((s, i) => {
      const [x, y] = platz(i, true, a.druck.duplex)
      hinten(s, x + a.druck.versatzX, y - a.druck.versatzY, n * JE_SEITE + i)
    })
  }
  return doc.output('blob')
}

/** Ein Blatt zum Prüfen von Wendeart und Versatz. */
export async function testseite(druck: Druck): Promise<Blob> {
  const doc = await leinwand('Testseite')
  for (const hinten of [false, true]) {
    if (hinten) doc.addPage()
    else schnittmarken(doc)
    for (let i = 0; i < JE_SEITE; i++) {
      let [x, y] = platz(i, hinten, druck.duplex)
      if (hinten) [x, y] = [x + druck.versatzX, y - druck.versatzY]
      doc.setDrawColor(SCHWARZ).setLineWidth(0.14).rect(x, y, G, G)
      doc.line(x + G / 2 - 5, y + G / 2, x + G / 2 + 5, y + G / 2).line(x + G / 2, y + G / 2 - 5, x + G / 2, y + G / 2 + 5)
      doc.setTextColor(SCHWARZ).setFont('Karte', 'bold').setFontSize(20).text(String(i + 1), x + G / 2, y + G * 0.32, { align: 'center' })
      doc.setFont('Karte', 'normal').setFontSize(9).text(hinten ? 'Rückseite' : 'Vorderseite', x + G / 2, y + G * 0.76, { align: 'center' })
    }
  }
  return doc.output('blob')
}
