import { expect, test } from 'vitest'
import { besterTreffer, kartentext, mische, normal, ohneDoppelte, songsAus, titelPasst, titelSaeubern, type Treffer } from './abgleich'
import { alsCsv, liesCsv } from './csv'
import { neuerSong, neuesProfil, profilAlsDatei, profilAusDatei } from './daten'
import { JE_SEITE, platz, qrText, umbrechen } from './pdf'
import { rahmenfarbe, schriftfarbe } from './farben'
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
  expect(rahmenfarbe('eigen', ['#ffee00'])).toBe('#14302b')
})
test('Profil-Datei: hin und zurück, Fremdes wird aussortiert', () => {
  const p = neuesProfil('Ich')
  p.listen.push({ id: 'l', name: 'L', songs: [neuerSong({ titel: 'a', interpret: 'b', jahr: '1999', itunes: '5' })] })
  p.sets.push({ id: 's', name: 'S', listen: ['l'], zeichen: ['kreuz', '1f54a'], stil: 'eigen', farben: ['#123456'], mischen: false })
  const q = profilAusDatei(profilAlsDatei(p))
  expect({ ...q, id: p.id, sets: [{ ...q.sets[0], id: 's' }] }).toEqual(p)
  const boese = profilAusDatei(JSON.stringify({ art: 'songkarten-profil', name: 1, listen: [{ songs: [{ titel: 'a', interpret: 'b', itunes: '1&x=2', jahr: 'x' }, null] }, 'x'], sets: [{ zeichen: ['../../x'], farben: ['red;'], stil: 'eigen' }], druck: { versatzX: 'x' } }))
  expect(boese.listen[0].songs[0].itunes).toBe('')
  expect([boese.sets[0].zeichen, boese.sets[0].stil, boese.druck.versatzX]).toEqual([['note'], 'gruen', 0])
  expect(() => profilAusDatei('[]')).toThrow('kein Songkarten-Profil')
})
