import { expect, test } from 'vitest'
import { leseKarte } from './karte'

const id = '0123456789ABCDEFabcdef'

test('liest eigene Karten mit und ohne Adresse', () => {
  expect(leseKarte(`https://x.github.io/y/#K1.${id}.5.9`)).toEqual({ spotify: id, deezer: '5', itunes: '9' })
  expect(leseKarte('K1.-.5.-')).toEqual({ spotify: undefined, deezer: '5', itunes: undefined })
})
test('liest Spotify-Links', () => {
  expect(leseKarte(`spotify:track:${id}`)).toEqual({ spotify: id })
  expect(leseKarte(`https://open.spotify.com/intl-de/track/${id}?si=1`)).toEqual({ spotify: id })
})
test('lehnt alles andere ab', () => {
  for (const t of ['', 'K1.-.-.-', 'K1.-.5', 'K2.-.5.-', 'https://example.com', `https://boese.de/track/${id}`, 'K1.-.5.-<script>']) {
    expect(leseKarte(t)).toBeNull()
  }
})
