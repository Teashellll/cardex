import { createRoot } from 'react-dom/client'
import './ui/base.css'
import { Root } from './app/Root.tsx'
import { watchUpdates } from './app/update.ts'
import { applyTheme, watchSystemTheme } from './app/theme.ts'
import { modules } from './app/registry.ts'
import { openDatabase, saveDailyCopy, storageStatus } from './data/db.ts'
import { refreshQuotes, startAutoSnapshot } from './data/actions.ts'
import { startSync } from './data/sync/index.ts'
import { settings } from './data/settings.ts'
import { DEMO } from './data/env.ts'

import.meta.glob('./themes/*/style.css', { eager: true })

/** Les cotes n'attendent pas indéfiniment la synchronisation. */
const atMost = (p: Promise<unknown>, ms: number) => Promise.race([p, new Promise((r) => setTimeout(r, ms))])

async function boot() {
  applyTheme()
  watchSystemTheme()
  watchUpdates()
  createRoot(document.getElementById('root')!).render(<Root />)
  await openDatabase()
  if (storageStatus() === 'closed') return
  if (DEMO) await (await import('./data/demo/seed.ts')).seedDemo()
  await saveDailyCopy()
  startAutoSnapshot()
  modules().forEach((m) => m.start?.())
  if (DEMO) return void refreshQuotes()
  await atMost(startSync(), 8000)
  const stale = () => Date.now() - settings().lastRefresh > 6 * 36e5
  if (stale()) void refreshQuotes()
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && stale()) void refreshQuotes() })
}
void boot()
