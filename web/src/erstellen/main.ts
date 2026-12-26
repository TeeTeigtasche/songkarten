import '@fontsource-variable/bricolage-grotesque/index.css'
import './stil.css'
import { itunes } from '../vorschau'
import { druckbar, jahrGueltig, mische, ohneDoppelte, schluessel, songsAus, type Treffer } from './abgleich'
import { alsCsv, liesDatei } from './csv'
import { alleProfile, loescheProfil, neueId, neuerSong, neuesProfil, profilAlsDatei, profilAusDatei, sichereProfil, SYMBOLE, type KartenSet, type Liste, type Profil, type Song, type Stil } from './daten'
import { rahmenfarbe, schriftfarbe } from './farben'
import { frageItunes, Sucher } from './suche'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const eingabe = (id: string) => $<HTMLInputElement>(id)
const dialog = (id: string) => $<HTMLDialogElement>(id)
const GRUND = import.meta.env.BASE_URL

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

function maleListen(): void {
  $('listenhilfe').textContent = p.listen.length ? 'Tippe auf eine Liste, um Lieder zu ändern. Kreuze an, was in dein Set soll.' : 'Leg eine Liste an und such dir Lieder aus. Oder lade eine CSV, zum Beispiel aus Spotify über exportify.app.'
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
  if (p && !$('seite').hidden && e.dataTransfer?.files.length) void nimmDateien([...e.dataTransfer.files])
})

// --- Liste bearbeiten ---

function zeigeListe(l: Liste): void {
  offeneListe = l
  eingabe('listenname').value = l.name
  eingabe('lied').value = ''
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
  $('songs').replaceChildren(...l.songs.map((s) => {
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
    weg.onclick = () => { l.songs.splice(l.songs.indexOf(s), 1); sichereGleich(); maleSongs() }
    const h = hoerknopf(s.titel, () => itunes(s.itunes))
    h.style.visibility = s.itunes ? '' : 'hidden'
    li.append(h, feld('titel', 'Titel'), feld('interpret', 'Interpret'), feld('jahr', 'Jahr'), aus, weg, hinweis)
    return li
  }))
}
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
function maleTreffer(liste: Treffer[]): void {
  $('treffer').replaceChildren(...liste.map((t) => {
    const dazu = neu('button', { type: 'button', className: 'knopf' })
    const drin = () => offeneListe!.songs.find((s) => s.itunes === t.id || schluessel(s).some((k) => schluessel(t).includes(k)))
    const male = () => { const d = !!drin(); dazu.textContent = d ? 'Ist dabei' : 'Dazu'; dazu.disabled = d; dazu.setAttribute('aria-label', d ? `${t.titel} ist in der Liste` : `${t.titel} hinzufügen`) }
    dazu.onclick = () => {
      offeneListe!.songs.unshift(neuerSong({ titel: t.titel, interpret: t.interpret, jahr: t.jahr, itunes: t.id, dauer: t.dauer }))
      sichereGleich()
      maleSongs()
      male()
    }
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
let farben = ['#7a1f3d']
let bearbeitet: KartenSet | null = null
let emojis: [string, string, string][] = []
const VORSCHLAEGE = ['#7a1f3d', '#1f4e8c', '#e0a526', '#2f6b3a', '#5b3b8c', '#b5482a']
const stil = () => (document.querySelector<HTMLInputElement>('[name=stil]:checked')!.value as Stil)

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
  $('vorschau').replaceChildren(...(zeichen.length ? zeichen : ['note']).map(bild))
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
        zeichen = zeichen.includes(z) ? zeichen.filter((x) => x !== z) : [...zeichen, z].slice(-3)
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

function maleFarben(): void {
  const mehr = neu('button', { type: 'button', className: 'knopf', textContent: 'Farbe dazu', hidden: farben.length > 5 })
  mehr.onclick = () => { farben.push(VORSCHLAEGE.find((f) => !farben.includes(f)) ?? '#444444'); maleFarben() }
  $('farben').replaceChildren(...farben.map((f, i) => {
    const w = neu('input', { type: 'color', value: f, sage: `Farbe ${i + 1} ändern` })
    w.oninput = () => { farben[i] = w.value; maleStil(i) }
    const x = neu('button', { type: 'button', textContent: '×', hidden: farben.length < 2, sage: `Farbe ${i + 1} entfernen` })
    x.onclick = () => { farben.splice(i, 1); maleFarben() }
    return neu('span', { className: 'farbe' }, w, x)
  }), mehr)
  maleStil(farben.length - 1)
}
function maleStil(nr = 0): void {
  const eigen = stil() === 'eigen'
  $('farben').hidden = $('farbhinweis').hidden = !eigen
  const r = $('rueck')
  const [grund, text, zahl] = eigen ? [farben[nr] ?? farben[0], ...Array(2).fill(schriftfarbe(farben[nr] ?? farben[0]))] : stil() === 'gruen' ? ['#14302b', '#f4ead5', '#ff7a45'] : ['#3a3a3a', '#fff', '#fff']
  r.style.background = grund
  r.style.color = text
  r.querySelector('strong')!.style.color = zahl
  $('vorn').style.borderColor = $('vorschau').style.color = rahmenfarbe(stil(), farben)
}
document.querySelectorAll<HTMLInputElement>('[name=stil]').forEach((r) => { r.onchange = () => maleStil() })

function formular(s: KartenSet | null): void {
  bearbeitet = s
  $('t2').textContent = s ? `„${s.name}“ ändern` : 'Neues Karten-Set'
  $('los').textContent = s ? 'Änderungen speichern' : 'Set erstellen'
  $('abbrechen').hidden = !s
  eingabe('name').value = s?.name ?? ''
  zeichen = [...(s?.zeichen ?? ['note'])]
  farben = s?.farben.length ? [...s.farben] : ['#7a1f3d']
  eingabe('mischen').checked = s?.mischen ?? true
  document.querySelector<HTMLInputElement>(`[name=stil][value=${s?.stil ?? 'gruen'}]`)!.checked = true
  if (s) { angekreuzt.clear(); s.listen.forEach((l) => angekreuzt.add(l)) }
  zeige('formfehler')
  maleListen()
  maleZeichen()
  maleFarben()
}
$('abbrechen').onclick = () => { angekreuzt.clear(); formular(null) }
$('form').onsubmit = (e) => {
  e.preventDefault()
  const name = eingabe('name').value.trim()
  const listen = p.listen.map((l) => l.id).filter((id) => angekreuzt.has(id))
  const fehler = !name ? 'Gib dem Set einen Namen.' : !listen.length ? 'Kreuz links mindestens eine Liste an.'
    : p.sets.some((s) => s !== bearbeitet && s.name.toLowerCase() === name.toLowerCase()) ? 'Ein Set mit diesem Namen gibt es schon.'
      : !songsAus(p.listen, listen).length ? 'In den gewählten Listen sind noch keine Lieder.' : ''
  zeige('formfehler', fehler)
  if (fehler) return
  const daten = { name, listen, zeichen: zeichen.length ? [...zeichen] : ['note'], stil: stil(), farben: [...farben], mischen: eingabe('mischen').checked }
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
}

// --- Sets drucken ---

let druckt = false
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
    let songs = songsAus(p.listen, s.listen).filter(druckbar)
    if (s.mischen) songs = mische(songs, s.name)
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
