import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { viteSingleFile } from 'vite-plugin-singlefile'

// npm run build        → dist/        application installable, à héberger
// npm run build:single → dist-single/ un seul fichier HTML, à ouvrir d'un double-clic
// npm run build:demo   → dist-demo/   démonstration autonome avec données fictives
const DEMO_META = '<meta name="claude:search" content="Démonstration interactive de Cardex, application de gestion de cartes Pokémon : stock, prix moyen, courbe investi et valeur, alertes de cote, scanner simulé et classeur de collection par extension. Trois styles graphiques au choix, en clair et en sombre. Stock et cotes fictifs.">'

export default defineConfig(({ mode }) => {
  const single = mode === 'single' || mode === 'demo'
  return {
    base: './',
    define: mode === 'demo' ? { 'import.meta.env.VITE_DEMO': '"1"' } : {},
    build: { outDir: mode === 'demo' ? 'dist-demo' : single ? 'dist-single' : 'dist', chunkSizeWarningLimit: 1500, target: 'es2022' },
    publicDir: single ? false : 'public',
    plugins: [react(), ...(single ? [viteSingleFile(), { name: 'sans-icones', transformIndexHtml: (h: string) => h.replace(/<link rel="(icon|apple-touch-icon)"[^>]*>\n/g, '').replace('</title>', mode === 'demo' ? `</title>\n${DEMO_META}` : '</title>') }] : [VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Cardex', short_name: 'Cardex', lang: 'fr', description: 'Stock, cotes, alertes et collection de cartes Pokémon',
        display: 'standalone', start_url: './', scope: './', background_color: '#f6eee0', theme_color: '#f6eee0',
        icons: [{ src: 'icon-192.png', sizes: '192x192', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png' }, { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }],
        shortcuts: [{ name: 'Scanner', url: './#scanner' }, { name: 'Stock', url: './#stock' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], maximumFileSizeToCacheInBytes: 6e6,
        runtimeCaching: [
          { urlPattern: ({ url }) => url.hostname === 'assets.tcgdex.net', handler: 'CacheFirst', options: { cacheName: 'illustrations', expiration: { maxEntries: 1500, maxAgeSeconds: 60 * 86400 }, cacheableResponse: { statuses: [0, 200] } } },
          { urlPattern: ({ url }) => url.hostname === 'cdn.jsdelivr.net', handler: 'CacheFirst', options: { cacheName: 'lecture', expiration: { maxEntries: 20 }, cacheableResponse: { statuses: [0, 200] } } },
        ],
      },
    })])],
  }
})
