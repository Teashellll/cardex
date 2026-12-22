import { absorb, dump, onWrite } from '../db.ts'
import { settings, setSettings } from '../settings.ts'
import { DEMO } from '../env.ts'
import { fingerprint, mergeDumps } from '../../core/merge.ts'
import { ConflictError, githubStore } from './github.ts'
import type { Dump } from '../../core/types.ts'

/** Un lieu de stockage partagé. Pour en ajouter un (Drive, Supabase…), il suffit d'écrire ces deux méthodes. */
export interface RemoteStore {
  pull(): Promise<{ data?: Dump; rev?: string }>
  push(data: Dump, rev?: string): Promise<void>
}

export type SyncState = { status: 'off' | 'idle' | 'busy' | 'error'; message?: string }
let state: SyncState = { status: 'off' }
const listeners = new Set<() => void>()
const set = (s: SyncState) => { state = s; listeners.forEach((f) => f()) }
export const syncState = () => state
export const subscribeSync = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }

export const syncConfigured = () => !DEMO && !!settings().syncRepo && !!settings().syncToken

/** Récupère, fusionne, renvoie. Si l'autre appareil a écrit entre-temps, on recommence. */
export async function syncWith(store: RemoteStore) {
  for (let attempt = 0; ; attempt++) {
    const { data, rev } = await store.pull()
    if (data) await absorb(data)
    const mine = dump()
    if (data && fingerprint(mergeDumps(data, mine)) === fingerprint(data)) return
    try { return await store.push(mine, rev) } catch (e) {
      if (!(e instanceof ConflictError) || attempt >= 3) throw e
    }
  }
}

let current: Promise<void> | undefined, again = false
export function syncNow(): Promise<void> {
  if (!syncConfigured()) { set({ status: 'off' }); return Promise.resolve() }
  if (current) { again = true; return current }
  set({ status: 'busy' })
  current = syncWith(githubStore(settings().syncRepo, settings().syncToken))
    .then(() => { setSettings({ lastSync: Date.now() }); set({ status: 'idle' }) })
    .catch((e) => set({ status: 'error', message: e instanceof Error ? e.message : 'Synchronisation impossible' }))
    .finally(() => { current = undefined; if (again) { again = false; void syncNow() } })
  return current
}

export async function startSync() {
  let timer: ReturnType<typeof setTimeout> | undefined
  onWrite(() => { clearTimeout(timer); timer = setTimeout(() => void syncNow(), 8000) })
  document.addEventListener('visibilitychange', () => {
    clearTimeout(timer)
    if (document.visibilityState === 'visible' ? Date.now() - settings().lastSync > 60_000 : timer) void syncNow()
  })
  window.addEventListener('online', () => void syncNow())
  await syncNow()
}
