/** Songs bei iTunes suchen. Apple erlaubt etwa 20 Abfragen pro Minute. */
import { config } from '../config'
import { jsonp } from '../vorschau'
import { besterTreffer, jahrAus, suchtitel, WAHL, type Treffer } from './abgleich'
import type { Song } from './daten'

interface Roh { trackId?: number; trackName?: string; artistName?: string; trackTimeMillis?: number; releaseDate?: string; previewUrl?: string }
export type Frage = (begriff: string) => Promise<Treffer[]>

export const frageItunes: Frage = async (begriff) => {
  const a = await jsonp<{ results?: Roh[] }>(
    `https://itunes.apple.com/search?term=${encodeURIComponent(begriff)}&media=music&entity=song&limit=25&country=${config.land}`, 12000)
  return (a.results ?? []).filter((t) => t.trackId && t.previewUrl?.startsWith('https://')).map((t) => ({
    id: String(t.trackId), titel: t.trackName ?? '', interpret: t.artistName ?? '', dauer: t.trackTimeMillis ?? 0, jahr: jahrAus(t.releaseDate ?? ''), ton: t.previewUrl!,
  }))
}

class Angehalten extends Error {}

export class Sucher {
  halt = false
  private letzte = 0

  constructor(private frage: Frage = frageItunes, private pause = 3200, private geduld = [5000, 15000, 40000]) {}

  /** Wartet in kleinen Schritten, damit „Anhalten“ sofort wirkt. */
  private async warte(ms: number): Promise<void> {
    const ende = Date.now() + ms
    while (!this.halt && Date.now() < ende) await new Promise((ok) => setTimeout(ok, Math.min(200, ende - Date.now())))
    if (this.halt) throw new Angehalten()
  }

  /** Fragt mit Abstand und versucht es bei Störungen später noch einmal. */
  private async hole(begriff: string): Promise<Treffer[]> {
    for (let versuch = 0; ; versuch++) {
      await this.warte(this.letzte + this.pause - Date.now())
      this.letzte = Date.now()
      try {
        return await this.frage(begriff)
      } catch (e) {
        if (versuch >= this.geduld.length) throw e
        await this.warte(this.geduld[versuch])
      }
    }
  }

  /** Trägt ID und fehlendes Jahr ein. Wirft, wenn iTunes nicht antwortet. */
  async ergaenze(s: Song): Promise<void> {
    const titel = s.titel.split(WAHL)
    const interpreten = s.interpret.split(WAHL)
    const [titel0, interpret0] = [s.titel, s.interpret]
    for (const i of interpreten) {
      for (const t of titel) {
        const haupt = interpreten.length > 1 ? i : i.split(',')[0].trim()
        const treffer = besterTreffer(t, haupt, s.dauer, await this.hole(`${haupt} ${suchtitel(t)}`))
        // Hat jemand den Song inzwischen geändert, gilt das Ergebnis nicht mehr.
        if (s.titel !== titel0 || s.interpret !== interpret0) return
        if (!treffer) continue
        s.itunes = treffer.id
        s.jahr ||= [jahrAus(s.datum), treffer.jahr].filter(Boolean).sort()[0] ?? ''
        ;[s.titel, s.interpret, s.gesucht] = [titel[0], i, true]
        return
      }
    }
    s.jahr ||= jahrAus(s.datum)
    s.gesucht = true
  }

  async alle(songs: Song[], fortschritt: (fertig: number, gesamt: number, s: Song) => unknown): Promise<void> {
    this.halt = false
    const offen = songs.filter((s) => !s.gesucht)
    for (const [n, s] of offen.entries()) {
      if (this.halt) return
      await fortschritt(n, offen.length, s)
      try {
        await this.ergaenze(s)
      } catch (e) {
        if (e instanceof Angehalten) return
        throw e
      }
    }
    await fortschritt(offen.length, offen.length, offen[offen.length - 1])
  }
}
