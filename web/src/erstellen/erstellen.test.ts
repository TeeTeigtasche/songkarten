import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { config } from '../config'
import { besterTreffer, druckbar, kartentext, mische, normal, ohneDoppelte, songsAus, titelPasst, titelSaeubern, type Treffer } from './abgleich'
import { alsCsv, liesCsv, liesText, playlistLink } from './csv'
import { erneuere, neuerSong, neuesProfil, profilAlsDatei, profilAusDatei } from './daten'
import { JE_SEITE, platz, qrText, umbrechen } from './pdf'
import { rahmenfarbe, rueckfarben, schlechtLesbar, schriftfarbe, vorderseite, zeitraum, zeitraumName } from './farben'
import { Sucher } from './suche'
import { leseKarte } from '../karte'

const bytes = (s: string) => new TextEncoder().encode(s)
const t = (titel: string, interpret: string, mehr: Partial<Treffer> = {}): Treffer => ({ id: '1', titel, interpret, dauer: 0, jahr: '2001', ton: 'https://x', ...mehr })

test('räumt Titel auf und erkennt Fassungen', () => {
  expect(titelSaeubern('Heroes - 2017 Remaster')).toBe('Heroes')
  expect(titelSaeubern('Song (Remastered 2011) [Bonus Track]')).toBe('Song')
  expect(titelSaeubern('Live Forever')).toBe('Live Forever')
  expect(titelPasst('Gratitude', 'Gratitude (Live)')).toBe(false)
  expect(titelPasst('PRAISES (feat. X)', 'Praises')).toBe(true)
  expect(normal('Größe & Café!')).toBe('grosse and cafe')
})
test('nimmt nur sichere Treffer', () => {
  expect(besterTreffer('Stille Nacht', 'Helene Fischer', 0, [t('Stille Nacht', 'Karaoke Band'), t('Stille Nacht', 'Helene Fischer', { id: '2' })])?.id).toBe('2')
  expect(besterTreffer('A', 'B', 200000, [t('A', 'B', { dauer: 300000 })])).toBeUndefined()
})
test('kürzt den Kartentext', () => {
  expect(kartentext('fire (feat. ZVC)', 'Josiah Queen, ZVC')).toEqual(['fire', 'Josiah Queen, ZVC'])
  expect(kartentext('X', 'A, B, C, D, E')[1]).toBe('A, B, C u. a.')
})
test('liest und schreibt CSV', () => {
  const s = liesCsv('x', bytes('\ufeffTitel;Interpret;Jahr;iTunes-ID\r\n"Er sagte ""Ja""; oder";"A, B";1818;77\r\nZwei;C;abc;\r\n'))
  expect(s.map((x) => [x.titel, x.interpret, x.jahr, x.itunes, x.gesucht])).toEqual([['Er sagte "Ja"; oder', 'A, B', '1818', '77', true], ['Zwei', 'C', '', '', false]])
  expect(liesCsv('x', bytes(alsCsv(s)))).toEqual(s)
  const e = liesCsv('x', bytes('"Track-URI","Track-Name","Künstlername(n)","Veröffentlichungsdatum des Albums","Track-Dauer (ms)"\nspotify:track:1234567890123456789012,Lied - 2011 Remaster,"A;B",1999-01-02,2000\n'))[0]
  expect([e.spotify, e.titel, e.interpret, e.datum, e.dauer]).toEqual(['1234567890123456789012', 'Lied', 'A, B', '1999-01-02', 2000])
  expect(liesCsv('x', new Uint8Array([...bytes('Titel;Interpret\nGr'), 0xfc, ...bytes('n;X\n')]))[0].titel).toBe('Grün')
  expect(() => liesCsv('x', bytes('a;b\n1;2\n'))).toThrow('keine Spalten')
})
test('erkennt Playlist-Links und eingefügte Listen', () => {
  const id = '37i9dQZF1DXcBWIGoYBM5M'
  for (const l of [`https://open.spotify.com/playlist/${id}?si=abc`, `https://open.spotify.com/intl-de/playlist/${id}`, `spotify:playlist:${id}`]) expect(playlistLink(l)).toBe(`https://open.spotify.com/playlist/${id}`)
  expect(playlistLink(`https://open.spotify.com/track/${id}`)).toBeNull()
  const kurz = (t: string, f: 'interpret-titel' | 'titel-interpret' = 'interpret-titel') => liesText(t, f).map((s) => [s.titel, s.interpret])
  expect(kurz('1. Lecrae - Coming In Hot\nA-ha – Take On Me - 2015 Remaster\nohne Trenner')).toEqual([['Coming In Hot', 'Lecrae'], ['Take On Me', 'A-ha']])
  expect(kurz('Oceans - Hillsong UNITED', 'titel-interpret')).toEqual([['Oceans', 'Hillsong UNITED']])
  expect(() => liesText(`https://open.spotify.com/track/${id}`, 'interpret-titel')).toThrow('nur Links')
  expect(() => liesText(`https://open.spotify.com/playlist/${id}`, 'interpret-titel')).toThrow('nicht die Liederliste')
  const c = liesText(`"#","Song","Artist","Album Date","Duration","Spotify Track Id"\n1,"Way Maker","Leeland","2019-08-16","08:23","${id}"`, 'interpret-titel')[0]
  expect([c.titel, c.interpret, c.datum, c.dauer, c.spotify]).toEqual(['Way Maker', 'Leeland', '2019-08-16', 503000, id])
})
test('die vorgeschlagene Liste ist vollständig', () => {
  const s = liesCsv('x', readFileSync(`public/vorlagen/${config.vorlage.datei}`))
  expect(s.length).toBeGreaterThan(300)
  expect(s.filter((x) => !druckbar(x))).toEqual([])
  expect(ohneDoppelte(s)).toHaveLength(s.length)
})
test('sucht mit Ausweich-Interpreten und gibt bei Störung auf', async () => {
  const fragen: string[] = []
  const s = neuerSong({ titel: 'T1 | T2', interpret: 'A | B', jahr: '1818' })
  await new Sucher(async (q) => { fragen.push(q); return q === 'B T2' ? [t('T2', 'B', { id: '9' })] : [] }, 0, []).alle([s], () => {})
  expect(fragen).toEqual(['A T1', 'A T2', 'B T1', 'B T2'])
  expect([s.titel, s.interpret, s.jahr, s.itunes, s.gesucht]).toEqual(['T1', 'B', '1818', '9', true])
  const weg = neuerSong({ titel: 'X', interpret: 'Y' })
  let versuche = 0
  await expect(new Sucher(async () => { versuche++; throw new Error('aus') }, 0, [0, 0]).alle([weg], () => {})).rejects.toThrow()
  expect([versuche, weg.gesucht]).toEqual([3, false])
})
test('hält sofort an, auch mitten im Warten', async () => {
  const s = [1, 2, 3].map((n) => neuerSong({ titel: `X${n}`, interpret: 'Y' }))
  const sucher = new Sucher(async () => [], 60_000)
  setTimeout(() => { sucher.halt = true }, 50)
  await sucher.alle(s, () => {})
  expect(s.map((x) => x.gesucht)).toEqual([true, false, false])
})
test('nimmt das frühere Jahr aus Spotify und iTunes', async () => {
  const s = neuerSong({ titel: 'X', interpret: 'Y', datum: '1999-05-01' })
  await new Sucher(async () => [t('X', 'Y')], 0, []).ergaenze(s)
  expect(s.jahr).toBe('1999')
})
test('führt Listen ohne Doppelte zusammen und mischt immer gleich', () => {
  const [a, b, c] = ['A', 'B', 'C'].map((x) => neuerSong({ titel: x, interpret: 'I', itunes: '1' }))
  const listen = [{ id: '1', name: '', songs: [a, b] }, { id: '2', name: '', songs: [neuerSong({ titel: 'b!', interpret: 'I, J' }), { ...c, aus: true }] }]
  expect(songsAus(listen, ['1', '2'])).toEqual([a, b])
  expect(ohneDoppelte([a, a])).toHaveLength(1)
  const viele = Array.from({ length: 50 }, (_, i) => i)
  expect(mische(viele, 'Set')).toEqual(mische(viele, 'Set'))
  expect(mische(viele, 'Set')).not.toEqual(viele)
  expect([...mische(viele, 'Set')].sort((x, y) => x - y)).toEqual(viele)
})
test('Rückseiten liegen nach dem Wenden hinter den Vorderseiten', () => {
  expect(JE_SEITE).toBe(12)
  for (let i = 0; i < JE_SEITE; i++) {
    const [x, y] = platz(i, false, 'lange_kante')
    expect(platz(i, true, 'lange_kante')).toEqual([210 - x - 60, y])
    expect(platz(i, true, 'kurze_kante')).toEqual([x, 297 - y - 60])
  }
})
test('der QR-Text ist eine Karte, die das Spiel versteht', () => {
  expect(leseKarte(qrText(neuerSong({ titel: 'a', interpret: 'b', itunes: '42' }), 'https://x.github.io/songkarten/'))).toEqual({ spotify: undefined, deezer: undefined, itunes: '42' })
})
test('Text bleibt im Rahmen, Schrift ist lesbar', () => {
  const [z, g] = umbrechen('Donaudampfschifffahrtsgesellschaft '.repeat(9), (s, gr) => s.length * gr, 12, 6, 100, 3)
  expect([z.length, g, z.every((x) => x.length * g <= 100)]).toEqual([3, 6, true])
  expect([schriftfarbe('#ffee00'), schriftfarbe('#7a1f3d')]).toEqual(['#111111', '#ffffff'])
  expect(rahmenfarbe({ stil: 'eigen', farben: ['#ffee00'] })).toBe('#14302b')
})
test('jedes Zeichen hat seine Seite und Abstand zum QR-Code', () => {
  for (const n of [1, 2, 3, 4]) {
    const v = vorderseite(n)
    expect(new Set(v.plaetze.map(String)).size).toBe(n)
    if (n === 1) continue
    for (const [x, y] of v.plaetze) expect((Math.max(Math.abs(x - 0.5), Math.abs(y - 0.5)) - v.groesse / 2 - v.qr / 2) * 60).toBeGreaterThan(3.5)
  }
})
test('Farbe: einzelne Karte vor Jahrzehnt vor Standard', () => {
  expect([1529, 1899, 1900, 1987, 2026].map(zeitraum)).toEqual([1500, 1800, 1900, 1980, 2020])
  expect([zeitraumName(1500), zeitraumName(1980)]).toEqual(['16. Jh.', '1980er'])
  const k = (jahr: string, itunes: string) => ({ jahr, itunes, titel: 'Lied', interpret: 'Wer' })
  const f = { stil: 'bunt' as const, farben: [], alle: { zahl: '#999999' }, jahrzehnte: { 1980: { grund: '#ffee00', titel: '#ff0000' } }, einzeln: { 7: { grund: '#112233', zahl: '#00ff00' }, 'lied|wer': { interpret: '#0000ff' } } }
  expect(rueckfarben(f, k('1987', '7'), 0)).toEqual({ grund: '#112233', zahl: '#00ff00', interpret: '#ffffff', titel: '#ff0000' })
  expect(rueckfarben({ ...f, einzeln: {} }, k('1987', '8'), 0)).toEqual({ grund: '#ffee00', zahl: '#111111', interpret: '#111111', titel: '#ff0000' })
  expect(rueckfarben(f, k('1997', ''), 0)).toEqual({ grund: '#17705f', zahl: '#ffffff', interpret: '#0000ff', titel: '#ffffff' })
  expect(rueckfarben({ stil: 'gruen', farben: [] }, k('1997', '8'), 0)).toEqual({ grund: '#14302b', zahl: '#ff7a45', interpret: '#f4ead5', titel: '#f4ead5' })
  expect(rueckfarben({ stil: 'eigen', farben: ['#ffffff', '#000000'], alle: { zahl: '#ff0000' } }, k('1997', '8'), 3)).toEqual({ grund: '#000000', zahl: '#ff0000', interpret: '#ffffff', titel: '#ffffff' })
  expect(schlechtLesbar({ grund: '#ffffff', zahl: '#ffee00', interpret: '#000000', titel: '#000000' })).toBe(true)
  const alt = neuesProfil('x')
  alt.sets.push({ id: 's', name: 'S', listen: [], zeichen: [], stil: 'bunt', farben: [], mischen: true, jahrzehnte: { 1980: '#ff0000' } as never })
  expect(erneuere(alt).sets[0].jahrzehnte).toEqual({ 1980: { grund: '#ff0000' } })
})
test('Profil-Datei: hin und zurück, Fremdes wird aussortiert', () => {
  const p = neuesProfil('Ich')
  p.listen.push({ id: 'l', name: 'L', songs: [neuerSong({ titel: 'a', interpret: 'b', jahr: '1999', itunes: '5' })] })
  p.sets.push({ id: 's', name: 'S', listen: ['l'], zeichen: ['kreuz', '1f54a'], stil: 'eigen', farben: ['#123456'], alle: { zahl: '#abcdef' }, jahrzehnte: { 1980: { grund: '#ff0000', titel: '#000000' } }, einzeln: { 5: { interpret: '#00ff00' }, 'lied|wer': { grund: '#00ff00' } }, mischen: false })
  const q = profilAusDatei(profilAlsDatei(p))
  expect({ ...q, id: p.id, sets: [{ ...q.sets[0], id: 's' }] }).toEqual(p)
  const boese = profilAusDatei(JSON.stringify({ art: 'songkarten-profil', name: 1, listen: [{ songs: [{ titel: 'a', interpret: 'b', itunes: '1&x=2', jahr: 'x' }, null] }, 'x'], sets: [{ zeichen: ['../../x'], farben: ['red;'], stil: 'eigen', jahrzehnte: { 1980: 'url(x)', 1990: { grund: 'red;', x: '#ff0000' } }, einzeln: 'x' }], druck: { versatzX: 'x' } }))
  expect(boese.listen[0].songs[0].itunes).toBe('')
  expect([boese.sets[0].zeichen, boese.sets[0].stil, boese.druck.versatzX]).toEqual([['note'], 'gruen', 0])
  expect([boese.sets[0].jahrzehnte, boese.sets[0].einzeln]).toEqual([{}, {}])
  expect(() => profilAusDatei('[]')).toThrow('kein Songkarten-Profil')
})
