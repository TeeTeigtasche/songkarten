import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// GitHub Pages liefert unter /<repo-name>/ aus. Der Workflow setzt BASE_PATH automatisch.
const base = `${(process.env.BASE_PATH ?? '').replace(/\/$/, '')}/`

export default defineConfig({
  base,
  build: {
    target: 'es2022',
    // jsPDF lädt diese drei nur für HTML und SVG nach. Beides nutzen wir nicht.
    rollupOptions: { input: ['index.html', 'erstellen.html'], external: ['html2canvas', 'dompurify', 'canvg'] },
  },
  define: { __STAND__: JSON.stringify(new Date().toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })) },
  plugins: [
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['apple-touch-icon.png', 'favicon.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,png,woff2,wasm,json,csv}'], globIgnores: ['emoji/**'] },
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
