import { existsSync, readdirSync } from 'node:fs'
import { expect, test } from 'vitest'
import { leseHitster, passenderTreffer } from './hitster'
import { leseKarte } from './karte'
import { itunesSuchadresse } from './vorschau'

test('die iTunes-Suche funktioniert auch auf dem iPhone', () => {
  expect(itunesSuchadresse('a & b')).toContain('term=a%20%26%20b&entity=song')
  expect(itunesSuchadresse('a')).not.toContain('media=')
})

test('liest alle Schreibweisen der Hitster-Codes', () => {
  expect(leseHitster('https://www.hitstergame.com/de/00237')).toEqual({ liste: 'de', nummer: '237' })
  expect(leseHitster('http://www.hitstergame.com/de/aaaa0012/00007')).toEqual({ liste: 'de-aaaa0012', nummer: '7' })
  expect(leseHitster('www.hitstergame.com/de-aaaa0012/237')).toEqual({ liste: 'de-aaaa0012', nummer: '237' })
  expect(leseHitster('https://app.hitsternordics.com/resources/songs/83')).toEqual({ liste: 'nordics', nummer: '83' })
  for (const t of ['https://hitstergame.com/de-de/', 'https://boese.com/hitstergame.com/de/1', 'https://hitstergame.com.boese.de/de/1']) expect(leseHitster(t)).toBeNull()
  expect(leseKarte('https://www.hitstergame.com/de/00237')).toEqual({ hitster: { liste: 'de', nummer: '237' } })
})

test('jede Liste liegt als Datei vor', () => {
  const dateien = readdirSync('public/hitster').filter((d) => d.endsWith('.json'))
  expect(dateien.length).toBe(19)
  for (const d of dateien) {
    const [land, sku] = d.replace('.json', '').split('-')
    if (land !== 'nordics') expect(leseHitster(`https://www.hitstergame.com/${land}/${sku ? sku + '/' : ''}1`)?.liste).toBe(d.replace('.json', ''))
  }
  expect(existsSync('public/hitster/LIZENZ.txt')).toBe(true)
})

test('wählt das Original statt Karaoke, Live oder fremder Songs', () => {
  const lied = { interpret: 'Queen, David Bowie', titel: 'Under Pressure (Remastered 2011)', isrc: '' }
  const l = [['Under Pressure', 'Karaoke Queen'], ['Under Pressure (Live)', 'Queen'], ['Pressure', 'Queen'], ['Under Pressure', 'Shawn Mendes'], ['Under Pressure - Remastered', 'Queen & David Bowie']]
  expect(passenderTreffer(lied, l, (t) => t[0], (t) => t[1])).toBe(l[4])
  expect(passenderTreffer(lied, l.slice(0, 4), (t) => t[0], (t) => t[1])).toBeUndefined()
})
