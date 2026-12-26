import '@fontsource-variable/bricolage-grotesque/index.css'
import './stil.css'
import { registerSW } from 'virtual:pwa-register'
import { config } from '../config'
import { itunes } from '../vorschau'
import { druckbar, jahrGueltig, mische, ohneDoppelte, schluessel, songsAus, type Treffer } from './abgleich'
import { alsCsv, liesCsv, liesDatei, liesText, playlistLink, type Folge } from './csv'
import { alleProfile, loescheProfil, neueId, neuerSong, neuesProfil, profilAlsDatei, profilAusDatei, sichereProfil, SYMBOLE, TEILE, type Farbsatz, type Farbwahl, type KartenSet, type Liste, type Profil, type Song, type Stil, type Teil } from './daten'
import { einzelfarben, farbschluessel, rahmenfarbe, rueckfarben, schlechtLesbar, vorderseite, zeitraum, zeitraumName } from './farben'
import { frageItunes, Sucher } from './suche'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const eingabe = (id: string) => $<HTMLInputElement>(id)
const dialog = (id: string) => $<HTMLDialogElement>(id)
const GRUND = import.meta.env.BASE_URL
declare const __STAND__: string

type Kind = Node | string | null | false
function neu<K extends keyof HTMLElementTagNameMap>(tag: K, eigen: Partial<HTMLElementTagNameMap[K]> & { sage?: string } = {}, ...kinder: Kind[]): HTMLElementTagNameMap[K] {
  const { sage, ...rest } = eigen
  const e = Object.assign(document.createElement(tag), rest)
  if (sage) e.setAttribute('aria-label', sage)
  e.append(...kinder.filter((k): k is Node | string => k !== null && k !== false))
  return e
}
const zeige = (id: string, text = '') => { $(id).textContent = text; $(id).hidden = !text }
const meldung = (e: unknown) => (e instanceof Error ? e.message : String(e))
const anzahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`

function frage(text: string, ja: string): Promise<boolean> {
  $('fragetext').textContent = text
  $('ja').textContent = ja
  dialog('frage').showModal()
  return new Promise((gut) => {
    $('ja').onclick = () => { gut(true); dialog('frage').close() }
    dialog('frage').onclose = () => gut(false)
  })
}
function lade(inhalt: Blob | string, name: string, art = 'text/plain'): void {
  const url = URL.createObjectURL(typeof inhalt === 'string' ? new Blob([inhalt], { type: art }) : inhalt)
  const a = neu('a', { href: url, download: name.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim() })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// --- Profil ---

let profile: Profil[] = []
let p: Profil
const kanal = 'BroadcastChannel' in window ? new BroadcastChannel('songkarten') : null
let speichert: Promise<unknown> = Promise.resolve()

function sichere(): void {
  const stand = structuredClone(p)
  speichert = speichert.then(() => sichereProfil(stand)).then(
    () => kanal?.postMessage(stand.id),
    () => zeige('allgemein', 'Dein Browser speichert gerade nichts, vielleicht wegen eines privaten Fensters oder vollem Speicher. Sichere dein Profil als Datei, bevor du die Seite schließt.'),
  )
}
let uhr: ReturnType<typeof setTimeout> | undefined
/** Beim Tippen nicht jeden Buchstaben einzeln speichern. */
function sichereGleich(): void {
  clearTimeout(uhr)
  uhr = setTimeout(() => { uhr = undefined; sichere() }, 400)
}
addEventListener('pagehide', () => { if (uhr) { clearTimeout(uhr); sichere() } })
// Dasselbe Profil in einem zweiten Tab: den neueren Stand übernehmen statt ihn später zu überschreiben.
kanal?.addEventListener('message', async (e) => {
  if (e.data !== p?.id || laeuft) return
  profile = await alleProfile()
  const frisch = profile.find((x) => x.id === p.id)
  if (!frisch) return location.reload()
  const offen = offeneListe?.id
  p = frisch
  offeneListe = p.listen.find((l) => l.id === offen) ?? null
  if (!offeneListe) dialog('liste').close()
  // Offene Fenster zeigen sonst auf den alten Stand.
  dialog('faerben').close()
  if (bearbeitet) bearbeitet = p.sets.find((s) => s.id === bearbeitet!.id) ?? null
  maleAlles()
})

function oeffne(profil: Profil): void {
  sucher.halt = true
  p = profil
  try { localStorage.setItem('songkarten.profil', p.id) } catch { /* privater Modus */ }
  $('willkommen').hidden = true
  $('seite').hidden = false
  $('profilname').textContent = p.name
  angekreuzt.clear()
  formular(null)
  maleAlles()
}
function willkommen(): void {
  $('seite').hidden = true
  $('willkommen').hidden = false
  $('abbruchneu').hidden = !profile.length
  eingabe('neuname').value = ''
  zeige('neufehler')
}
$('neuform').onsubmit = async (e) => {
  e.preventDefault()
  const name = eingabe('neuname').value.trim()
  if (!name) { zeige('neufehler', 'Gib deinem Profil einen Namen.'); return eingabe('neuname').focus() }
  if (profile.some((x) => x.name.toLowerCase() === name.toLowerCase())) return zeige('neufehler', 'Ein Profil mit diesem Namen gibt es hier schon.')
  aufnehmen(neuesProfil(name))
}
function aufnehmen(profil: Profil): void {
  profile.push(profil)
  oeffne(profil)
  sichere()
  void navigator.storage?.persist?.().catch(() => {})
}
$('abbruchneu').onclick = () => oeffne(p)
function maleProfile(): void {
  $('profile').replaceChildren(...profile.map((x) => {
    const r = neu('input', { type: 'radio', name: 'profilwahl', checked: x.id === p.id, id: `p-${x.id}` })
    r.onchange = () => { oeffne(x); maleProfile() }
    return neu('div', { className: 'liste' }, neu('span', { className: 'wahl' }, r), neu('label', { htmlFor: r.id }, neu('b', { textContent: x.name })),
      neu('span', { className: 'leise klein', textContent: anzahl(x.listen.length, 'Liste', 'Listen') }))
  }))
}

// --- Listen ---

const angekreuzt = new Set<string>()
let offeneListe: Liste | null = null

/** Die fertige Liste steht immer als Vorschlag da, solange sie nicht im Profil ist. */
let vorlage: Song[] = []
function maleVorschlag(): void {
  $('vorschlag').hidden = p.listen.some((l) => l.id === config.vorlage.id)
  $('vorlagename').textContent = config.vorlage.name
  $('vorlagetext').textContent = `${vorlage.length ? `${vorlage.length} Lieder. ` : ''}${config.vorlage.text}`
}
async function ladeVorlage(): Promise<Song[]> {
  if (vorlage.length) return vorlage
  const a = await fetch(`${GRUND}vorlagen/${config.vorlage.datei}`)
  if (!a.ok) throw new Error('nicht da')
  return (vorlage = liesCsv(config.vorlage.name, new Uint8Array(await a.arrayBuffer())))
}
void ladeVorlage().then(() => { if (p) maleVorschlag() }).catch(() => {})

function maleListen(): void {
  maleVorschlag()
  $('listenhilfe').textContent = p.listen.length ? 'Tippe auf eine Liste, um Lieder zu ändern. Kreuze an, was in dein Set soll.' : 'Leg eine Liste an und such dir Lieder aus. Oder übernimm eine Playlist aus Spotify.'
  $('listen').replaceChildren(...p.listen.map((l) => {
    const k = neu('input', { type: 'checkbox', checked: angekreuzt.has(l.id), sage: `${l.name} ins Set` })
    k.onchange = () => { if (k.checked) angekreuzt.add(l.id); else angekreuzt.delete(l.id); maleSumme() }
    const auf = neu('button', { type: 'button', className: 'oeffnen' }, neu('b', { textContent: l.name }))
    auf.onclick = () => zeigeListe(l)
    const weg = neu('button', { type: 'button', className: 'weg', textContent: '×', sage: `Liste ${l.name} löschen` })
    weg.onclick = async () => {
      const in_sets = p.sets.filter((s) => s.listen.includes(l.id)).map((s) => `„${s.name}“`)
      if (!await frage(`Liste „${l.name}“ mit ${anzahl(l.songs.length, 'Lied', 'Liedern')} löschen?${in_sets.length ? ` Die Lieder fehlen dann auch in ${in_sets.join(', ')}.` : ''}`, 'Löschen')) return
      p.listen = p.listen.filter((x) => x.id !== l.id)
      p.sets.forEach((s) => { s.listen = s.listen.filter((x) => x !== l.id) })
      angekreuzt.delete(l.id)
      sichere()
      maleAlles()
    }
    return neu('div', { className: 'liste' }, neu('label', { className: 'wahl' }, k), auf, neu('span', { className: 'leise klein', textContent: anzahl(l.songs.length, 'Lied', 'Lieder') }), weg)
  }))
  maleSumme()
}
function maleSumme(): void {
  const s = songsAus(p.listen, [...angekreuzt])
  $('summe').textContent = angekreuzt.size ? `Im Set: ${anzahl(s.length, 'Lied', 'verschiedene Lieder')} aus ${anzahl(angekreuzt.size, 'Liste', 'Listen')}` : ''
  maleFarbtabelle()
}
async function nimmDateien(dateien: File[]): Promise<void> {
  const fehler: string[] = []
  for (const d of dateien) {
    try {
      if (d.size > 50e6) throw new Error(`„${d.name}“ ist zu groß.`)
      for (const { name, songs } of liesDatei(d.name, new Uint8Array(await d.arrayBuffer()))) {
        const l: Liste = { id: neueId(), name: freierName(name), songs: ohneDoppelte(songs) }
        uebernehmeBekanntes(l.songs)
        p.listen.push(l)
        angekreuzt.add(l.id)
      }
    } catch (e) { fehler.push(meldung(e)) }
  }
  sichere()
  maleAlles()
  zeige('listenfehler', fehler.join(' '))
}
function freierName(name: string): string {
  let n = name
  for (let i = 2; p.listen.some((l) => l.name === n); i++) n = `${name} ${i}`
  return n
}
/** Was schon einmal gefunden wurde, muss nicht noch einmal gesucht werden. */
function uebernehmeBekanntes(songs: Song[]): void {
  const bekannt = new Map(p.listen.flatMap((l) => l.songs).filter((s) => s.itunes).flatMap((s) => schluessel(s).map((k) => [k, s] as const)))
  for (const s of songs) {
    const b = !s.gesucht && schluessel(s).map((k) => bekannt.get(k)).find(Boolean)
    if (b) Object.assign(s, { titel: b.titel, interpret: b.interpret, itunes: b.itunes, jahr: s.jahr || b.jahr, gesucht: true })
  }
}
eingabe('csvdatei').onchange = async () => { const d = [...eingabe('csvdatei').files ?? []]; eingabe('csvdatei').value = ''; await nimmDateien(d) }
addEventListener('dragover', (e) => { e.preventDefault(); if (p) $('listenfeld').classList.add('ziehen') })
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('listenfeld').classList.remove('ziehen') })
addEventListener('drop', (e) => {
  e.preventDefault()
  $('listenfeld').classList.remove('ziehen')
  if (p && !$('seite').hidden && e.dataTransfer?.files.length) void (dialog('spotify').open ? nimmSpotify : nimmDateien)([...e.dataTransfer.files])
})

// --- Spotify-Playlist übernehmen ---

/** Hierhin kommen die Lieder. null = neue Liste. */
let ziel: Liste | null = null
let playlistName = ''
function zeigeSpotify(l: Liste | null): void {
  ziel = l
  playlistName = ''
  $('spotifyziel').textContent = l ? `Die Lieder kommen in deine Liste „${l.name}“ dazu.` : 'Jede Playlist wird eine neue Liste.'
  eingabe('plink').value = ''
  $<HTMLTextAreaElement>('ptext').value = ''
  zeige('spotifyfehler')
  pruefeText()
  dialog('spotify').showModal()
}
const textfolge = () => $<HTMLSelectElement>('pfolge').value as Folge
function pruefeText(): void {
  const text = $<HTMLTextAreaElement>('ptext').value
  $('ptextzeile').hidden = !text.trim()
  $('pvorschau').textContent = ''
  if (!text.trim()) return
  try {
    const s = liesText(text, textfolge())
    $('pvorschau').textContent = `${anzahl(s.length, 'Lied', 'Lieder')} erkannt. Das erste: Titel „${s[0].titel}“, Interpret „${s[0].interpret}“. Stimmt das nicht, ändere die Reihenfolge.`
  } catch (e) { $('pvorschau').textContent = meldung(e) }
}
$('ptext').oninput = $('pfolge').onchange = pruefeText
eingabe('plink').onchange = async () => {
  const link = playlistLink(eingabe('plink').value)
  playlistName = ''
  if (!link) return
  // Nur für den Namen der neuen Liste. Klappt das nicht, geht es auch ohne.
  const a = await fetch(`https://open.spotify.com/oembed?url=${encodeURIComponent(link)}`).then((x) => x.json()).catch(() => null)
  if (typeof a?.title === 'string') playlistName = a.title.slice(0, 60)
}
/** Alles in die gewählte Liste, oder jede Playlist in eine eigene neue. */
function uebernimm(teile: { name: string; songs: Song[] }[]): void {
  const neue: Song[] = []
  let doppelt = 0
  const listen = (ziel ? [{ name: ziel.name, songs: teile.flatMap((t) => t.songs) }] : teile).map(({ name, songs }) => {
    const l: Liste = ziel ?? { id: neueId(), name: freierName(name || 'Spotify-Playlist'), songs: [] }
    const dazu = ohneDoppelte(songs, l.songs)
    uebernehmeBekanntes(dazu)
    l.songs.push(...dazu)
    if (!ziel) p.listen.push(l)
    angekreuzt.add(l.id)
    neue.push(...dazu)
    doppelt += songs.length - dazu.length
    return l
  })
  dialog('spotify').close()
  dialog('liste').close()
  sichere()
  maleAlles()
  zeige('listeninfo', `${anzahl(neue.length, 'Lied', 'Lieder')} in ${listen.length === 1 ? `„${listen[0].name}“` : `${listen.length} Listen`} übernommen.${doppelt ? ` ${doppelt} doppelte ausgelassen.` : ''}`)
  void sucheFehlende(neue)
}
async function nimmSpotify(dateien: File[]): Promise<void> {
  if (!dateien.length) return
  try {
    const teile = []
    for (const d of dateien) {
      if (d.size > 50e6) throw new Error(`„${d.name}“ ist zu groß.`)
      teile.push(.../\.txt$/i.test(d.name) ? [{ name: d.name.replace(/\.txt$/i, ''), songs: liesText(await d.text(), textfolge()) }] : liesDatei(d.name, new Uint8Array(await d.arrayBuffer())))
    }
    if (playlistName && teile.length === 1) teile[0].name = playlistName
    uebernimm(teile)
  } catch (e) { zeige('spotifyfehler', meldung(e)) }
}
eingabe('spotifydatei').onchange = () => { const d = [...eingabe('spotifydatei').files ?? []]; eingabe('spotifydatei').value = ''; void nimmSpotify(d) }

// --- Liste bearbeiten ---

function zeigeListe(l: Liste): void {
  offeneListe = l
  eingabe('listenname').value = l.name
  eingabe('lied').value = eingabe('listenfilter').value = ''
  $('trefferfeld').hidden = true
  zeige('liedfehler')
  maleSongs()
  dialog('liste').showModal()
  if (!l.songs.length) eingabe('lied').focus()
}
eingabe('listenname').oninput = () => { if (offeneListe) { offeneListe.name = eingabe('listenname').value.trim() || 'Liste'; sichereGleich() } }
dialog('liste').onclose = () => { stille(); offeneListe = null; if (p) maleAlles() }

const problem = (s: Song): string => (!s.gesucht ? 'Noch nicht bei iTunes gesucht' : !s.itunes ? 'Kein Ton gefunden, wird nicht gedruckt' : !jahrGueltig(s.jahr) ? 'Jahr fehlt, wird nicht gedruckt' : '')
function maleSongs(): void {
  const l = offeneListe
  if (!l) return
  $('songzahl').textContent = l.songs.length ? anzahl(l.songs.length, 'Lied', 'Lieder') : 'Noch keine Lieder'
  $('fehlende').hidden = laeuft || !l.songs.some((s) => !s.gesucht)
  const wort = eingabe('listenfilter').value.trim().toLowerCase()
  const sichtbar = l.songs.filter((s) => `${s.titel} ${s.interpret} ${s.jahr}`.toLowerCase().includes(wort))
  $('listenfilter').hidden = l.songs.length < 2 && !wort
  if (!sichtbar.length && wort) return $('songs').replaceChildren(neu('li', {}, neu('span'), neu('span', { className: 'leise', textContent: 'Nicht in dieser Liste.' })))
  $('songs').replaceChildren(...sichtbar.map((s) => {
    const hinweis = neu('small', { textContent: problem(s), hidden: !problem(s) })
    const pruefe = () => { hinweis.textContent = problem(s); hinweis.hidden = !problem(s); $('fehlende').hidden = laeuft || !l.songs.some((x) => !x.gesucht); sichereGleich() }
    const feld = (f: 'titel' | 'interpret' | 'jahr', name: string) => {
      const i = neu('input', { type: 'text', value: s[f], sage: name })
      if (f === 'jahr') { i.inputMode = 'numeric'; i.maxLength = 4 }
      i.oninput = () => {
        if (!i.value.trim() && f !== 'jahr') return
        s[f] = i.value.trim()
        if (f !== 'jahr' && !s.itunes) s.gesucht = false
        pruefe()
      }
      i.onblur = () => { i.value = s[f] }
      return i
    }
    const li = neu('li', { className: s.aus ? 'aus' : '' })
    const aus = neu('button', { type: 'button', className: 'knapp', textContent: s.aus ? 'Doch drucken' : 'Auslassen' })
    aus.onclick = () => { if (s.aus) delete s.aus; else s.aus = true; aus.textContent = s.aus ? 'Doch drucken' : 'Auslassen'; li.className = s.aus ? 'aus' : ''; sichereGleich() }
    const weg = neu('button', { type: 'button', className: 'weg', textContent: '×', sage: `${s.titel} aus der Liste nehmen` })
    weg.onclick = () => { l.songs.splice(l.songs.indexOf(s), 1); sichereGleich(); maleSongs(); malen.forEach((x) => x()) }
    const h = hoerknopf(s.titel, () => itunes(s.itunes))
    h.style.visibility = s.itunes ? '' : 'hidden'
    li.append(h, feld('titel', 'Titel'), feld('interpret', 'Interpret'), feld('jahr', 'Jahr'), aus, weg, hinweis)
    return li
  }))
}
eingabe('listenfilter').oninput = maleSongs
let suchlauf = 0
$('suchform').onsubmit = async (e) => {
  e.preventDefault()
  const begriff = eingabe('lied').value.trim()
  if (!begriff || !offeneListe) return
  const meiner = ++suchlauf
  zeige('liedfehler')
  $('trefferfeld').hidden = false
  $('treffer').replaceChildren(neu('li', { textContent: 'Sucht …' }))
  try {
    const treffer = await frageItunes(begriff)
    if (meiner !== suchlauf || !offeneListe) return
    maleTreffer(treffer)
    if (!treffer.length) $('treffer').replaceChildren(neu('li', { textContent: 'Nichts gefunden. Versuch es mit Titel und Interpret zusammen.' }))
  } catch {
    if (meiner !== suchlauf) return
    $('trefferfeld').hidden = true
    zeige('liedfehler', 'iTunes antwortet gerade nicht. Warte kurz und versuch es noch einmal.')
  }
}
let malen: (() => void)[] = []
function maleTreffer(liste: Treffer[]): void {
  malen = []
  $('treffer').replaceChildren(...liste.map((t) => {
    const dazu = neu('button', { type: 'button', className: 'knopf' })
    const drin = () => offeneListe!.songs.find((s) => s.itunes === t.id || schluessel(s).some((k) => schluessel(t).includes(k)))
    const male = () => { const d = !!drin(); dazu.textContent = d ? 'Wegnehmen' : 'Dazu'; dazu.classList.toggle('drin', d); dazu.setAttribute('aria-label', d ? `${t.titel} aus der Liste nehmen` : `${t.titel} hinzufügen`) }
    dazu.onclick = () => {
      const l = offeneListe!
      const alt = drin()
      if (alt) l.songs.splice(l.songs.indexOf(alt), 1)
      else l.songs.unshift(neuerSong({ titel: t.titel, interpret: t.interpret, jahr: t.jahr, itunes: t.id, dauer: t.dauer }))
      sichereGleich()
      maleSongs()
      malen.forEach((x) => x()) // zwei Treffer können dasselbe Lied sein
    }
    malen.push(male)
    male()
    return neu('li', {}, hoerknopf(t.titel, async () => t.ton), neu('span', {}, t.titel, neu('small', { textContent: t.interpret })), neu('span', { textContent: t.jahr }), dazu)
  }))
}

// --- Reinhören ---

const STILLE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA='
const ton = new Audio()
let tonKnopf: HTMLButtonElement | null = null
function stille(): void {
  ton.pause()
  if (tonKnopf) { tonKnopf.textContent = '▶'; tonKnopf.classList.remove('an'); tonKnopf = null }
}
function hoerknopf(titel: string, adresse: () => Promise<string | undefined>): HTMLButtonElement {
  const k = neu('button', { type: 'button', className: 'hoeren', textContent: '▶', sage: `${titel} anhören` })
  k.onclick = async () => {
    const gleich = tonKnopf === k
    stille()
    if (gleich) return
    tonKnopf = k
    k.textContent = '■'
    k.classList.add('an')
    zeige('liedfehler')
    // iOS erlaubt Ton nur direkt im Tippen. Darum hier schon starten und die Adresse danach austauschen.
    ton.src = STILLE
    void ton.play().catch(() => {})
    try {
      const url = await adresse()
      if (tonKnopf !== k) return
      if (!url?.startsWith('https://')) throw new Error('Zu diesem Lied gibt es keine Vorschau.')
      ton.src = url
      await ton.play()
    } catch (e) {
      if (tonKnopf !== k) return
      stille()
      zeige('liedfehler', meldung(e).startsWith('Zu diesem') ? meldung(e) : 'Der Ton lässt sich gerade nicht abspielen.')
    }
  }
  return k
}
ton.onended = () => { if (ton.src !== STILLE) stille() }

// --- Suche im Hintergrund ---

const sucher = new Sucher()
let laeuft = false
async function sucheFehlende(songs: Song[]): Promise<void> {
  if (laeuft || !songs.some((s) => !s.gesucht)) return
  laeuft = true
  const profil = p
  let wach: WakeLockSentinel | undefined
  wach = await navigator.wakeLock?.request('screen').catch(() => undefined)
  zeige('allgemein')
  $('lauf').hidden = false
  if (offeneListe) maleSongs()
  try {
    await sucher.alle(songs, (fertig, gesamt, s) => {
      $('lauftext').textContent = `${fertig} von ${gesamt} Liedern gesucht: ${s.titel.split(' | ')[0]}`
      $('balken').style.width = `${(100 * fertig) / gesamt}%`
      if (fertig && fertig % 5 === 0 && p === profil) { sichere(); maleSets() }
    })
  } catch {
    zeige('allgemein', 'iTunes antwortet gerade nicht. Was gefunden wurde, ist gespeichert. Klick später beim Set auf „Weitersuchen“.')
  }
  laeuft = false
  void wach?.release().catch(() => {})
  $('lauf').hidden = true
  if (p === profil) { sichere(); maleAlles() } else await sichereProfil(profil).catch(() => {})
}

// --- Set gestalten ---

let zeichen = ['note']
const TEILNAMEN: Record<Teil, string> = { grund: 'Hintergrund', zahl: 'Jahr', interpret: 'Interpret', titel: 'Lied' }
const leereWahl = (): Required<Farbwahl> => ({ stil: 'gruen', farben: ['#7a1f3d'], alle: {}, jahrzehnte: {}, einzeln: {} })
/** Die Farben im Formular. */
let wahl = leereWahl()
/** Diesen Zeitraum zeigt die Vorschau bei „Jedes Jahrzehnt anders“. */
let gezeigt = 0
let bearbeitet: KartenSet | null = null
let emojis: [string, string, string][] = []
const VORSCHLAEGE = ['#7a1f3d', '#1f4e8c', '#e0a526', '#2f6b3a', '#5b3b8c', '#b5482a']

function bild(z: string): Element {
  if (!(z in SYMBOLE)) return neu('img', { className: 'zeichen', src: `${GRUND}emoji/${z}.png`, alt: '', loading: 'lazy' })
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  s.setAttribute('class', 'zeichen')
  s.setAttribute('fill', 'currentColor')
  s.style.padding = '.18em'
  u.setAttribute('href', `#s-${z}`)
  s.append(u)
  return s
}
function maleZeichen(): void {
  const knopf = neu('button', { type: 'button', className: 'knopf', textContent: 'Emoji wählen' })
  knopf.onclick = async () => {
    eingabe('suche').value = ''
    dialog('waehler').showModal()
    if (!emojis.length) emojis = await fetch(`${GRUND}emoji/index.json`).then((a) => a.json()).catch(() => [])
    maleAuswahl()
  }
  $('chips').replaceChildren(...zeichen.map((z) => {
    const c = neu('button', { type: 'button', className: 'chip', sage: `${SYMBOLE[z] ?? 'Emoji'} entfernen` }, bild(z), neu('span', { textContent: '×' }))
    c.onclick = () => { zeichen = zeichen.filter((x) => x !== z); maleZeichen() }
    return c
  }), knopf)
  const da = zeichen.length ? zeichen : ['note']
  const ort = vorderseite(da.length)
  const prozent = (n: number) => `${n * 100}%`
  $('vorschau').replaceChildren(...da.map((z, i) => {
    const b = bild(z) as HTMLElement
    const g = ort.groesse * (z in SYMBOLE ? 0.8 : 1)
    const [x, y] = ort.plaetze[i]
    Object.assign(b.style, { padding: '0', width: prozent(g), height: prozent(g), left: prozent(x - g / 2), top: prozent(y - g / 2) })
    return b
  }))
  const qr = document.querySelector<SVGElement>('.vorn .qr')!
  Object.assign(qr.style, { width: prozent(ort.qr), left: prozent((1 - ort.qr) / 2), top: prozent(ort.oben) })
}
function maleAuswahl(): void {
  const wort = eingabe('suche').value.trim().toLowerCase()
  const gruppen = new Map<string, [string, string, string][]>([['Schlicht', Object.entries(SYMBOLE).map(([z, n]) => [z, '', n.toLowerCase()])]])
  for (const e of emojis) gruppen.set(e[1], [...(gruppen.get(e[1]) ?? []), e])
  const teile: Node[] = []
  for (const [g, liste] of gruppen) {
    const passend = liste.filter((e) => !wort || e[2].includes(wort))
    if (wort) passend.sort((a, b) => Number(b[2].startsWith(wort)) - Number(a[2].startsWith(wort)))
    if (!passend.length) continue
    teile.push(neu('h3', { textContent: g }), neu('div', { className: 'gitter' }, ...passend.map(([z, , name]) => {
      const b = neu('button', { type: 'button', title: name.split(' ').slice(0, 3).join(' '), sage: name }, bild(z))
      b.dataset.z = z
      b.onclick = () => {
        zeichen = zeichen.includes(z) ? zeichen.filter((x) => x !== z) : [...zeichen, z].slice(-4)
        markiere()
        maleZeichen()
      }
      return b
    })))
  }
  $('auswahl').replaceChildren(...(teile.length ? teile : [neu('p', { className: 'leise', textContent: 'Nichts gefunden. Versuch ein anderes Wort.' })]))
  markiere()
}
const markiere = () => $('auswahl').querySelectorAll('button').forEach((b) => { const an = zeichen.includes(b.dataset.z!); b.className = an ? 'an' : ''; b.setAttribute('aria-pressed', String(an)) })
eingabe('suche').oninput = maleAuswahl

/** Ein Farbfeld. `lies` liefert die gerade geltende Farbe. */
function farbfeld(name: string, lies: () => string, setze: (f: string) => void): HTMLElement & { frisch(): void } {
  const w = neu('input', { type: 'color', value: lies(), sage: name })
  w.oninput = () => setze(w.value)
  return Object.assign(neu('span', { className: 'farbe' }, w), { frisch: () => { w.value = lies() } })
}
/** Hintergründe, die sich abwechseln. */
function maleFarben(): void {
  const { farben } = wahl
  const mehr = neu('button', { type: 'button', className: 'knopf', textContent: 'Farbe dazu', hidden: farben.length > 5 })
  mehr.onclick = () => { farben.push(VORSCHLAEGE.find((f) => !farben.includes(f)) ?? '#444444'); maleFarben() }
  $('farben').replaceChildren(...farben.map((f, i) => {
    const w = neu('input', { type: 'color', value: f, sage: `Hintergrund ${i + 1} ändern` })
    w.oninput = () => { farben[i] = w.value; maleStil(i) }
    const x = neu('button', { type: 'button', textContent: '×', hidden: farben.length < 2, sage: `Hintergrund ${i + 1} entfernen` })
    x.onclick = () => { farben.splice(i, 1); maleFarben() }
    return neu('span', { className: 'farbe' }, w, x)
  }), mehr)
  maleFarbtabelle()
  maleStil(farben.length - 1)
}
const beispiel = (z: number) => ({ jahr: z ? String(z + (z < 1900 ? 50 : 5)) : '1818', itunes: '', titel: '', interpret: '' })
/** Zeilen: alle Karten oder ein Jahrzehnt. Spalten: Hintergrund, Jahr, Interpret, Lied. */
function maleFarbtabelle(): void {
  const teile = wahl.stil === 'eigen' ? TEILE.slice(1) : TEILE
  const felder: { frisch(): void }[] = []
  const zeile = (name: string, z: number, setze: (t: Teil, f: string) => void) => [neu('b', { textContent: name }), ...teile.map((t) => {
    const feld = farbfeld(`${TEILNAMEN[t]}, ${name}`, () => rueckfarben(wahl, beispiel(z), 0)[t], (f) => { setze(t, f); if (z) gezeigt = z; felder.forEach((x) => { if (x !== feld) x.frisch() }); maleStil() })
    felder.push(feld)
    return feld
  })]
  const kopf = [neu('span'), ...teile.map((t) => neu('span', { className: 'kopf', textContent: TEILNAMEN[t] }))]
  $('farbtabelle').classList.toggle('ohne', wahl.stil === 'eigen')
  if (wahl.stil !== 'bunt') return $('farbtabelle').replaceChildren(...kopf, ...zeile(wahl.stil === 'eigen' ? 'Schrift' : 'Alle Karten', 0, (t, f) => { wahl.alle[t] = f }))
  const da = new Set(songsAus(p.listen, [...angekreuzt]).filter((s) => jahrGueltig(s.jahr)).map((s) => zeitraum(Number(s.jahr))))
  const alle = da.size ? [...da].sort((a, b) => a - b) : [1960, 1970, 1980, 1990, 2000, 2010, 2020]
  if (!alle.includes(gezeigt)) gezeigt = alle[alle.length - 1]
  const setze = (z: number, t: Teil, f: string) => { (wahl.jahrzehnte[z] ??= {})[t] = f }
  $('farbtabelle').replaceChildren(...kopf, ...zeile('Alle auf einmal', 0, (t, f) => alle.forEach((z) => setze(z, t, f))),
    ...alle.flatMap((z) => zeile(zeitraumName(z), z, (t, f) => setze(z, t, f))))
}
function maleStil(nr = 0): void {
  $('farben').hidden = wahl.stil !== 'eigen'
  const r = $('rueck')
  const karte = beispiel(wahl.stil === 'bunt' ? gezeigt : 0)
  const f = rueckfarben(wahl, karte, nr)
  const [zahl, interpret, titel] = [r.querySelector('strong')!, r.querySelector('b')!, r.querySelector('i')!]
  r.style.background = f.grund
  ;[zahl.style.color, interpret.style.color, titel.style.color] = [f.zahl, f.interpret, f.titel]
  zahl.textContent = karte.jahr
  interpret.textContent = karte.jahr === '1818' ? 'Wiener Sängerknaben' : 'Interpret'
  titel.textContent = karte.jahr === '1818' ? 'Stille Nacht' : 'Lied'
  $('vorn').style.borderColor = $('vorschau').style.color = rahmenfarbe(wahl)
  $('lesbar').hidden = !schlechtLesbar(f)
  $('standard').hidden = !Object.keys(wahl.stil === 'bunt' ? wahl.jahrzehnte : wahl.alle).length
}
document.querySelectorAll<HTMLInputElement>('[name=stil]').forEach((r) => { r.onchange = () => { wahl.stil = r.value as Stil; maleFarbtabelle(); maleStil() } })

function formular(s: KartenSet | null): void {
  bearbeitet = s
  $('t2').textContent = s ? `„${s.name}“ ändern` : 'Neues Karten-Set'
  $('los').textContent = s ? 'Änderungen speichern' : 'Set erstellen'
  $('abbrechen').hidden = !s
  eingabe('name').value = s?.name ?? ''
  zeichen = [...(s?.zeichen ?? ['note'])]
  wahl = leereWahl()
  if (s) wahl = { ...wahl, ...structuredClone({ stil: s.stil, alle: s.alle ?? {}, jahrzehnte: s.jahrzehnte ?? {}, einzeln: s.einzeln ?? {} }), farben: s.farben.length ? [...s.farben] : wahl.farben }
  gezeigt = 0
  eingabe('mischen').checked = s?.mischen ?? true
  document.querySelector<HTMLInputElement>(`[name=stil][value=${s?.stil ?? 'gruen'}]`)!.checked = true
  if (s) { angekreuzt.clear(); s.listen.forEach((l) => angekreuzt.add(l)) }
  zeige('formfehler')
  maleListen()
  maleZeichen()
  maleFarben()
}
$('abbrechen').onclick = () => { angekreuzt.clear(); formular(null) }
$('form').onsubmit = (e) => { e.preventDefault(); speichereSet() }
function speichereSet(): KartenSet | undefined {
  const name = eingabe('name').value.trim()
  const listen = p.listen.map((l) => l.id).filter((id) => angekreuzt.has(id))
  const fehler = !name ? 'Gib dem Set einen Namen.' : !listen.length ? 'Kreuz links mindestens eine Liste an.'
    : p.sets.some((s) => s !== bearbeitet && s.name.toLowerCase() === name.toLowerCase()) ? 'Ein Set mit diesem Namen gibt es schon.'
      : !songsAus(p.listen, listen).length ? 'In den gewählten Listen sind noch keine Lieder.' : ''
  zeige('formfehler', fehler)
  if (fehler) return undefined
  const daten = { name, listen, zeichen: zeichen.length ? [...zeichen] : ['note'], ...structuredClone(wahl), mischen: eingabe('mischen').checked }
  let s = bearbeitet
  if (s) Object.assign(s, daten)
  else p.sets.push((s = { id: neueId(), ...daten }))
  sichere()
  angekreuzt.clear()
  formular(null)
  maleSets()
  zeige('setmeldung')
  $('t3').scrollIntoView({ block: 'nearest' })
  void sucheFehlende(songsAus(p.listen, s.listen))
  return s
}

// --- Sets drucken ---

let druckt = false
/** Die Karten eines Sets in der Reihenfolge, in der sie gedruckt werden. */
function imDruck(s: KartenSet): Song[] {
  const songs = songsAus(p.listen, s.listen).filter(druckbar)
  return s.mischen ? mische(songs, s.name) : songs
}
function maleSets(): void {
  if (!p.sets.length) return $('sets').replaceChildren(neu('p', { className: 'leise', textContent: 'Noch kein Set. Kreuz oben Listen an, gib einen Namen ein und tippe auf „Set erstellen“.' }))
  $('sets').replaceChildren(...p.sets.map((s) => {
    const songs = songsAus(p.listen, s.listen)
    const gut = songs.filter(druckbar).length
    const offen = songs.filter((x) => !x.gesucht).length
    const tu = (text: string, fn: () => unknown, klasse = 'knopf') => { const k = neu('button', { type: 'button', className: klasse, textContent: text }); k.onclick = () => void fn(); return k }
    const infos = [anzahl(gut, 'Karte', 'Karten'), `${Math.ceil(gut / 12)} Blatt`]
    if (offen) infos.push(`${offen} noch nicht gesucht`)
    if (songs.length - gut - offen > 0) infos.push(`${songs.length - gut - offen} ohne Ton oder Jahr`)
    const pdf = (farbig: boolean) => { const k = tu(farbig ? 'PDF farbig' : 'PDF schlicht', () => drucke(s, farbig), farbig && !offen ? 'knopf haupt' : 'knopf'); k.disabled = druckt; return k }
    return neu('article', { className: 'fertig' }, neu('div', { className: 'marke' }, ...s.zeichen.map(bild)),
      neu('div', {}, neu('h3', { textContent: s.name }), neu('p', { className: 'leise klein', textContent: infos.join(' · ') })),
      neu('div', { className: 'zeile' },
        !!offen && !laeuft && tu('Weitersuchen', () => sucheFehlende(songsAus(p.listen, s.listen)), 'knopf haupt'),
        !!gut && pdf(true), !!gut && pdf(false),
        !!songs.length && tu('Karten färben', () => zeigeFaerben(s)),
        tu('Ändern', () => { formular(s); $('form').scrollIntoView({ block: 'start' }) }),
        tu('Löschen', async () => {
          if (!await frage(`Set „${s.name}“ löschen? Deine Listen bleiben erhalten.`, 'Löschen')) return
          p.sets = p.sets.filter((x) => x !== s)
          if (bearbeitet === s) formular(null)
          sichere()
          maleSets()
        }, 'text')))
  }))
}
async function drucke(s: KartenSet, farbig: boolean): Promise<void> {
  druckt = true
  maleSets()
  zeige('setmeldung', 'Das PDF wird erstellt …')
  $('setmeldung').classList.remove('schlecht')
  try {
    const { kartenPdf } = await import('./pdf')
    const songs = imDruck(s)
    const blob = await kartenPdf(songs, { ...s, farbig, druck: p.druck, adresse: location.origin + GRUND, titel: s.name },
      (n, von) => zeige('setmeldung', `Das PDF wird erstellt: Blatt ${n + 1} von ${von}`))
    lade(blob, `${s.name} ${farbig ? 'farbig' : 'schlicht'}.pdf`)
    zeige('setmeldung', `Das PDF mit ${anzahl(songs.length, 'Karte', 'Karten')} ist fertig. Druck es beidseitig in 100 % Größe, an der langen Kante gespiegelt.`)
  } catch (e) {
    $('setmeldung').classList.add('schlecht')
    zeige('setmeldung', `Das PDF ließ sich nicht erstellen. ${meldung(e)}`)
  } finally {
    druckt = false
    maleSets()
  }
}

// --- Karten einzeln färben ---

let gefaerbt: KartenSet
let markiert = new Set<Song>()
let kacheln: { song: Song; male(): void }[] = []
let kartenfelder: { frisch(): void }[] = []
const kartennr = new Map<Song, number>()
function zeigeFaerben(s: KartenSet): void {
  gefaerbt = s
  s.einzeln ??= {}
  markiert = new Set()
  kartennr.clear()
  imDruck(s).forEach((song, nr) => kartennr.set(song, nr))
  $('faerbtitel').textContent = `Karten in „${s.name}“ färben`
  eingabe('kartensuche').value = ''
  const eine = () => [...markiert][0]
  const felder = TEILE.map((t) => farbfeld(`${TEILNAMEN[t]} der gewählten Karten`, () => (eine() ? rueckfarben(s, eine(), kartennr.get(eine()) ?? 0)[t] : '#000000'), (f) => {
    for (const song of markiert) {
      const neuer: Farbsatz = { ...einzelfarben(s, song), [t]: f }
      s.einzeln![farbschluessel(song)] = neuer
    }
    kartenfelder.forEach((x) => { if (x !== felder[TEILE.indexOf(t)]) x.frisch() })
    nachFarbe()
  }))
  kartenfelder = felder
  $('kartenfarben').replaceChildren(...felder.map((f, i) => neu('label', {}, TEILNAMEN[TEILE[i]], f)))
  maleWand()
  dialog('faerben').showModal()
}
function nachFarbe(): void {
  kacheln.forEach((k) => k.male())
  maleAuswahlleiste()
  sichereGleich()
}
function maleWand(): void {
  const s = gefaerbt
  const wort = eingabe('kartensuche').value.trim().toLowerCase()
  const songs = songsAus(p.listen, s.listen).filter((x) => jahrGueltig(x.jahr) && `${x.titel} ${x.interpret} ${x.jahr}`.toLowerCase().includes(wort))
    .sort((a, b) => Number(a.jahr) - Number(b.jahr))
  kacheln = []
  $('kartenwand').replaceChildren(...(songs.length ? songs.map((song) => {
    const [interpret, zahl, titel] = [neu('span', { textContent: song.interpret.split(' | ')[0] }), neu('strong', { textContent: song.jahr }), neu('span', { textContent: song.titel.split(' | ')[0] })]
    const k = neu('button', { type: 'button', title: `${titel.textContent} – ${interpret.textContent}` }, interpret, zahl, titel)
    const male = () => {
      const f = rueckfarben(s, song, kartennr.get(song) ?? 0)
      k.style.background = f.grund
      ;[interpret.style.color, zahl.style.color, titel.style.color] = [f.interpret, f.zahl, f.titel]
      k.setAttribute('aria-pressed', String(markiert.has(song)))
    }
    k.onclick = () => { if (!markiert.delete(song)) markiert.add(song); male(); kartenfelder.forEach((x) => x.frisch()); maleAuswahlleiste() }
    kacheln.push({ song, male })
    male()
    return k
  }) : [neu('p', { className: 'leise', textContent: 'Keine Karte gefunden. Karten ohne Jahr stehen hier nicht.' })]))
  maleAuswahlleiste()
}
function maleAuswahlleiste(): void {
  const n = markiert.size
  $('gewaehlt').textContent = n ? `${anzahl(n, 'Karte', 'Karten')} gewählt. Klick auf ein Farbfeld:` : 'Tippe unten auf eine oder mehrere Karten. Dann erscheinen hier ihre Farben.'
  $('kartenfarben').hidden = $('auswahlweg').hidden = !n
  $('kartestandard').hidden = ![...markiert].some((x) => einzelfarben(gefaerbt, x))
  $('kartelesbar').hidden = ![...markiert].some((x) => schlechtLesbar(rueckfarben(gefaerbt, x, kartennr.get(x) ?? 0)))
  $('allewaehlen').textContent = 'Alle auswählen'
}
eingabe('kartensuche').oninput = maleWand

// --- Drucker, Knöpfe, Start ---

function druckAendern(): void {
  const mm = (id: string) => Math.max(-20, Math.min(20, Number(eingabe(id).value) || 0))
  p.druck = { duplex: eingabe('kurz').checked ? 'kurze_kante' : 'lange_kante', versatzX: mm('vx'), versatzY: mm('vy') }
  sichereGleich()
}
for (const id of ['kurz', 'vx', 'vy']) eingabe(id).oninput = druckAendern

const aktionen: Record<string, () => unknown> = {
  'neue-liste': () => { const l: Liste = { id: neueId(), name: freierName('Meine Liste'), songs: [] }; p.listen.push(l); angekreuzt.add(l.id); sichere(); maleListen(); zeigeListe(l) },
  csv: () => eingabe('csvdatei').click(),
  spotify: () => zeigeSpotify(null),
  'spotify-dazu': () => zeigeSpotify(offeneListe),
  vorlage: async () => {
    zeige('listenfehler')
    let songs: Song[]
    try { songs = structuredClone(await ladeVorlage()) } catch { return zeige('listenfehler', 'Die Liste lässt sich gerade nicht laden. Bist du online?') }
    p.listen.unshift({ id: config.vorlage.id, name: freierName(config.vorlage.name), songs })
    angekreuzt.add(config.vorlage.id)
    sichere()
    maleAlles()
    zeige('listeninfo', `„${config.vorlage.name}“ ist jetzt deine eigene Liste. Du kannst Lieder ändern, wegnehmen und dazutun.`)
  },
  exportify: () => { open('https://exportify.app/', '_blank', 'noopener,noreferrer') },
  'spotify-datei': () => eingabe('spotifydatei').click(),
  'spotify-text': () => {
    try { uebernimm([{ name: playlistName, songs: liesText($<HTMLTextAreaElement>('ptext').value, textfolge()) }]) } catch (e) { zeige('spotifyfehler', meldung(e)) }
  },
  'spotify-holen': () => {
    const link = playlistLink(eingabe('plink').value)
    if (!link) { zeige('spotifyfehler', 'Füge zuerst den Link deiner Playlist ein.'); return eingabe('plink').focus() }
    eingabe('plink').value = link
    zeige('spotifyfehler')
    void navigator.clipboard?.writeText(link).catch(() => zeige('spotifyfehler', 'Der Link ließ sich nicht kopieren. Kopiere ihn von Hand.'))
    open('https://www.chosic.com/spotify-playlist-exporter/', '_blank', 'noopener,noreferrer')
  },
  'treffer-zu': () => { suchlauf++; $('trefferfeld').hidden = true },
  fehlende: () => { const l = offeneListe!; dialog('liste').close(); return sucheFehlende(l.songs) },
  'liste-speichern': () => lade(alsCsv(offeneListe!.songs), `${offeneListe!.name}.csv`, 'text/csv'),
  stopp: () => { sucher.halt = true; $('lauftext').textContent = 'Wird angehalten …' },
  profil: () => { maleProfile(); dialog('profil').showModal() },
  'profil-neu': () => { dialog('profil').close(); willkommen(); eingabe('neuname').focus() },
  'profil-speichern': () => lade(profilAlsDatei(p), `Songkarten ${p.name}.json`, 'application/json'),
  'profil-laden': () => eingabe('profildatei').click(),
  'profil-weg': async () => {
    if (!await frage(`Profil „${p.name}“ mit allen Listen und Sets löschen? Das lässt sich nicht rückgängig machen.`, 'Löschen')) return
    dialog('profil').close()
    sucher.halt = true
    clearTimeout(uhr)
    const id = p.id
    await speichert
    await loescheProfil(id)
    profile = profile.filter((x) => x.id !== id)
    if (profile.length) oeffne(profile[0])
    else willkommen()
  },
  einzeln: () => { const s = speichereSet(); if (s) zeigeFaerben(s) },
  'farben-standard': () => { if (wahl.stil === 'bunt') wahl.jahrzehnte = {}; else wahl.alle = {}; maleFarbtabelle(); maleStil() },
  'alle-waehlen': () => {
    kacheln.forEach((k) => { markiert.add(k.song); k.male() })
    kartenfelder.forEach((x) => x.frisch())
    maleAuswahlleiste()
  },
  'auswahl-weg': () => { markiert.clear(); kacheln.forEach((k) => k.male()); maleAuswahlleiste() },
  'karte-standard': () => {
    for (const x of markiert) for (const k of [farbschluessel(x), schluessel(x)[0]]) delete gefaerbt.einzeln![k]
    kartenfelder.forEach((x) => x.frisch())
    nachFarbe()
  },
  aktualisieren: () => { clearTimeout(uhr); sichere(); void speichert.then(() => ladeNeueVersion(true)); setTimeout(() => location.reload(), 2500) },
  druck: () => {
    eingabe('kurz').checked = p.druck.duplex === 'kurze_kante'
    eingabe('vx').value = String(p.druck.versatzX)
    eingabe('vy').value = String(p.druck.versatzY)
    dialog('druck').showModal()
  },
  testseite: async () => { druckAendern(); const { testseite } = await import('./pdf'); lade(await testseite(p.druck), 'Testseite.pdf') },
}
document.addEventListener('click', (e) => {
  const k = (e.target as Element).closest<HTMLElement>('[data-tu]')
  if (k) void Promise.resolve(aktionen[k.dataset.tu!]?.()).catch((f) => zeige('allgemein', meldung(f)))
  ;(e.target as Element).closest('[data-zu]')?.closest('dialog')?.close()
})
eingabe('profildatei').onchange = async () => {
  const d = eingabe('profildatei').files?.[0]
  eingabe('profildatei').value = ''
  if (!d) return
  const start = $('seite').hidden
  try {
    const x = profilAusDatei(await d.text())
    const name = x.name
    for (let i = 2; profile.some((y) => y.name === x.name); i++) x.name = `${name} ${i}`
    dialog('profil').close()
    aufnehmen(x)
  } catch (e) {
    dialog('profil').close()
    zeige(start ? 'neufehler' : 'allgemein', meldung(e))
  }
}
$('stand').textContent = `Version vom ${__STAND__}`
// Diese Seite wird oft direkt geöffnet. Frisch geladen holt sie sich die neue Version selbst, später fragt sie.
const geladen = Date.now()
const ladeNeueVersion = registerSW({
  immediate: true,
  onNeedRefresh() {
    if (Date.now() - geladen < 8000 && !laeuft && !document.querySelector('dialog[open]')) void ladeNeueVersion(true)
    else $('neuversion').hidden = false
  },
})

function maleAlles(): void { maleListen(); maleSets(); if (offeneListe) maleSongs() }

{ // Muster für die Kartenvorschau, kein echter QR-Code
  let [d, z] = ['', 5]
  const ecke = (x: number, y: number) => ((x < 8 || x > 16) && y < 8) || (x < 8 && y > 16)
  for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) { z = (z * 1103515245 + 12345) % 2147483648; if (!ecke(x, y) && z / 2147483648 > 0.52) d += `M${x} ${y}h1v1h-1z` }
  for (const [x, y] of [[0, 0], [18, 0], [0, 18]]) d += `M${x} ${y}h7v7h-7zm1 1v5h5v-5zm1 1h3v3h-3z`
  document.getElementById('qr')!.setAttribute('d', d)
}

try {
  profile = await alleProfile()
} catch {
  zeige('neufehler', 'Dein Browser erlaubt hier kein Speichern, vielleicht wegen eines privaten Fensters.')
}
let zuletzt: string | null = null
try { zuletzt = localStorage.getItem('songkarten.profil') } catch { /* privater Modus */ }
const start = profile.find((x) => x.id === zuletzt) ?? profile[0]
if (start) oeffne(start)
else willkommen()
