import { createRoot } from 'react-dom/client'
import './ui/base.css'
import { App } from './app/App.tsx'
import { applyTheme, watchSystemTheme } from './app/theme.ts'
import { modules } from './app/registry.ts'
import { openDatabase } from './data/db.ts'
import { refreshQuotes, startAutoSnapshot } from './data/actions.ts'
import { startSync } from './data/sync/index.ts'
import { settings } from './data/settings.ts'
import { DEMO } from './data/env.ts'

import.meta.glob('./themes/*/style.css', { eager: true })

async function boot() {
  applyTheme()
  watchSystemTheme()
  await openDatabase()
  if (DEMO) await (await import('./data/demo/seed.ts')).seedDemo()
  startAutoSnapshot()
  modules().forEach((m) => m.start?.())
  createRoot(document.getElementById('root')!).render(<App />)
  if (!DEMO) {
    await startSync() // d'abord récupérer l'autre appareil, puis coter
    const stale = () => Date.now() - settings().lastRefresh > 6 * 36e5
    if (stale()) void refreshQuotes()
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && stale()) void refreshQuotes() })
  } else void refreshQuotes()
}
void boot()
