/** Offizielle Hitster-Karten enthalten nur eine Kartennummer. Welcher Song das ist, steht in public/hitster/. */
export interface HitsterKarte {
  liste: string
  nummer: string
}
export interface Lied {
  interpret: string
  titel: string
  isrc: string
}

const LISTEN = new Set([
  'ca-aaad0001', 'de', 'de-aaaa0007', 'de-aaaa0012', 'de-aaaa0015', 'de-aaaa0019', 'de-aaaa0025', 'de-aaaa0026', 'de-aaaa0039',
  'de-aaaa0040', 'de-aaaa0042', 'de-aaaa0054', 'fr', 'fr-aaaa0031', 'hu-aaae0003', 'nl', 'nordics', 'pl-aaae0001', 'pl-aaae0004',
])

export function leseHitster(text: string): HitsterKarte | null {
  const m = /^(?:https?:\/\/)?(?:www\.)?hitstergame\.com\/([a-z]{2})(?:-[a-z]{2})?(?:[/-]([a-z]{4}\d{4}))?\/(\d{1,5})\/?$/i.exec(text)
  if (m) return { liste: (m[2] ? `${m[1]}-${m[2]}` : m[1]).toLowerCase(), nummer: String(Number(m[3])) }
  const n = /^(?:https?:\/\/)?app\.hitsternordics\.com\/resources\/songs\/(\d{1,5})\/?$/i.exec(text)
  return n ? { liste: 'nordics', nummer: String(Number(n[1])) } : null
}

const geladen = new Map<string, Record<string, [string, string, string]>>()

/** Liefert null, wenn die Ausgabe oder Nummer unbekannt ist. Wirft einen Fehler, wenn die Liste nicht lädt. */
export async function findeLied(k: HitsterKarte): Promise<Lied | null> {
  if (!LISTEN.has(k.liste)) return null
  let liste = geladen.get(k.liste)
  if (!liste) {
    const a = await fetch(`${import.meta.env.BASE_URL}hitster/${k.liste}.json`)
    if (!a.ok) throw new Error('Kartenliste lädt nicht')
    liste = (await a.json()) as Record<string, [string, string, string]>
    geladen.set(k.liste, liste)
  }
  const e = liste[k.nummer]
  return e ? { interpret: e[0], titel: e[1], isrc: e[2] } : null
}

const FASSUNG = /\b(live|karaoke|remix|instrumental|tribute|cover|acoustic|sped up|slowed|in the style of|originally performed|made famous)\b/i

function normal(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}\s]/gu, '').replace(/\s+/g, ' ').trim()
}
/** Ohne Klammern und Zusätze wie "- Remastered 2011". */
export const kurztitel = (s: string) => s.replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/\s+-\s+.*$/, '').trim() || s
export const hauptinterpret = (s: string) => s.split(/,|;|\s(?:feat\.?|ft\.?|featuring|x|vs\.?)\s/i)[0].trim() || s

/** Wählt den ersten passenden Treffer. Lieber keiner als der falsche Song. */
export function passenderTreffer<T>(lied: Lied, liste: T[], titel: (t: T) => string, interpret: (t: T) => string): T | undefined {
  const [lt, li] = [normal(kurztitel(lied.titel)), normal(hauptinterpret(lied.interpret))]
  const gut = liste.filter((t) => {
    const [tt, ti] = [normal(kurztitel(titel(t))), normal(interpret(t))]
    const titelOk = tt === lt || (lt.length > 5 && (tt.startsWith(lt) || (tt.length > 5 && lt.startsWith(tt))))
    return titelOk && ti !== '' && (ti.includes(li) || li.includes(ti)) && !FASSUNG.test(interpret(t))
  })
  return gut.find((t) => FASSUNG.test(titel(t)) === FASSUNG.test(lied.titel)) ?? undefined
}
