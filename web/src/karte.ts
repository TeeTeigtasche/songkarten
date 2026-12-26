/** Inhalt eines QR-Codes: nur IDs, damit niemand etwas gespoilert bekommt. */
export interface Karte {
  spotify?: string
  deezer?: string
  itunes?: string
}

const FORMAT = /(?:^|#)K1\.([A-Za-z0-9]{22}|-)\.(\d{1,15}|-)\.(\d{1,15}|-)$/
const SPOTIFY = /^(?:spotify:track:|https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?track\/)([A-Za-z0-9]{22})(?:\?.*)?$/

export function leseKarte(text: string): Karte | null {
  const t = text.trim()
  const m = FORMAT.exec(t)
  if (m) {
    const [spotify, deezer, itunes] = m.slice(1).map((id) => (id === '-' ? undefined : id))
    return spotify || deezer || itunes ? { spotify, deezer, itunes } : null
  }
  const s = SPOTIFY.exec(t)
  return s ? { spotify: s[1] } : null
}
