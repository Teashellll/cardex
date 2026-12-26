import { useSyncExternalStore } from 'react'
import { absorb, dump, onWrite } from '../db.ts'
import { settings, setSettings } from '../settings.ts'
import { DEMO } from '../env.ts'
import { fingerprint, mergeDumps } from '../../core/merge.ts'
import { ConflictError, githubStore, RetryError } from './github.ts'
import type { Dump, TableName } from '../../core/types.ts'

/** Un lieu de stockage partagé. Pour en ajouter un (Drive, Supabase…), il suffit d'écrire ces deux méthodes. */
export interface RemoteStore {
  /** `stale` : le contenu vient d'être converti ou complété, il faut le réenregistrer. */
  pull(): Promise<{ data?: Dump; rev?: string; stale?: boolean }>
  push(data: Dump, rev?: string): Promise<void>
}

export type SyncState = { status: 'off' | 'idle' | 'busy' | 'error'; message?: string }
let state: SyncState = { status: 'off' }
const listeners = new Set<() => void>()
const set = (s: SyncState) => { state = s; listeners.forEach((f) => f()) }
export const syncState = () => state
export const useSyncState = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, syncState)

export const syncConfigured = () => !DEMO && !!settings().syncRepo && !!settings().syncToken

/** Récupère, fusionne, renvoie. Si l'autre appareil a écrit entre-temps, on recommence. */
export async function syncWith(store: RemoteStore) {
  for (let attempt = 0; ; attempt++) {
    const { data, rev, stale } = await store.pull()
    if (data) await absorb(data)
    // On renvoie la fusion, pas la seule base locale : les données d'une version plus récente sont conservées.
    const next = data ? mergeDumps(data, dump()) : dump()
    if (data && !stale && fingerprint(next) === fingerprint(data)) return
    try { return await store.push(next, rev) } catch (e) {
      if (!(e instanceof ConflictError) || attempt >= 3) throw e
    }
  }
}

let current: Promise<void> | undefined, again = false, writes = 0, failures = 0
let timer: ReturnType<typeof setTimeout> | undefined
const later = (ms: number) => { clearTimeout(timer); timer = setTimeout(() => { timer = undefined; void syncNow() }, ms) }

export function syncNow(): Promise<void> {
  if (!syncConfigured()) { set({ status: 'off' }); return Promise.resolve() }
  if (current) { again = true; return current }
  clearTimeout(timer); timer = undefined
  set({ status: 'busy' })
  const seen = writes
  current = syncWith(githubStore(settings().syncRepo, settings().syncToken))
    .then(() => {
      failures = 0
      // Une écriture arrivée pendant l'envoi reste « à envoyer ».
      setSettings({ lastSync: Date.now(), ...(writes === seen ? { dirty: false } : {}) })
      if (writes !== seen) again = true
      set({ status: 'idle' })
    })
    .catch((e) => {
      set({ status: 'error', message: e instanceof Error ? e.message : 'Synchronisation impossible' })
      if (e instanceof RetryError) later([15, 60, 300][Math.min(failures++, 2)] * 1000) // panne passagère : on réessaie seul
    })
    .finally(() => { current = undefined; if (again) { again = false; void syncNow() } })
  return current
}

/** Ce que tu saisis part vite ; les mises à jour automatiques peuvent attendre d'être groupées. */
const TYPED = new Set<TableName>(['transactions', 'assets', 'valuations', 'links', 'photos', 'alertRules', 'wishes', 'prefs', 'openings'])

export function startSync() {
  onWrite((tables) => {
    writes++
    if (!settings().dirty) setSettings({ dirty: true })
    if (tables.some((t) => TYPED.has(t))) later(2500)
    else if (!timer) later(8000) // une cote qui arrive ne repousse pas l'envoi d'une saisie
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' ? settings().dirty || Date.now() - settings().lastSync > 60_000 : settings().dirty) void syncNow()
  })
  window.addEventListener('online', () => void syncNow())
  return syncNow()
}
