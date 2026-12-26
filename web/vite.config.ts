import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages liefert unter /<repo-name>/ aus. Der Workflow setzt BASE_PATH automatisch.
const base = `${(process.env.BASE_PATH ?? '').replace(/\/$/, '')}/`

export default defineConfig({
  base,
  build: { target: 'es2022' },
  define: { __STAND__: JSON.stringify(new Date().toISOString().slice(0, 10).split('-').reverse().join('.')) },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png', 'favicon.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2,wasm,json}'] },
      manifest: {
        name: 'Songkarten',
        short_name: 'Songkarten',
        description: 'Karte scannen, Song hören, Jahr raten.',
        lang: 'de',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#14302b',
        theme_color: '#14302b',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
})
