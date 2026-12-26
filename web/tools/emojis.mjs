// Entpackt die Emoji-Bilder des Generators nach public/emoji. Läuft automatisch vor „dev“ und „build“.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

const ziel = new URL('../public/emoji/', import.meta.url)
if (!existsSync(new URL('index.json', ziel))) {
  mkdirSync(ziel, { recursive: true })
  const dateien = unzipSync(readFileSync(new URL('../../generator/oberflaeche/emojis.zip', import.meta.url)))
  for (const [name, inhalt] of Object.entries(dateien)) if (name !== 'index.json') writeFileSync(new URL(name, ziel), inhalt)
  writeFileSync(new URL('index.json', ziel), dateien['index.json'])
  console.log(`${Object.keys(dateien).length - 1} Emojis entpackt.`)
}
