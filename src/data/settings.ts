import { useSyncExternalStore } from 'react'
import { DEMO } from './env.ts'

/** Préférences propres à cet appareil (non synchronisées : chaque écran garde son style et son mode). */
export interface Settings {
  style: string
  mode: 'auto' | 'light' | 'dark'
  /** Clé du service de prix par langue. */
  langKey: string
  view: 'list' | 'grid'
  notifications: boolean
  syncRepo: string
  syncToken: string
  lastSync: number
  /** Des changements de cet appareil ne sont pas encore partis. */
  dirty: boolean
  lastRefresh: number
}
const DEFAULTS: Settings = { style: 'recre', mode: 'auto', langKey: '', view: 'list', notifications: false, syncRepo: '', syncToken: '', lastSync: 0, dirty: false, lastRefresh: 0 }
const KEY = DEMO ? 'cardex-demo-settings' : 'cardex-settings'

let state: Settings = DEFAULTS
try { state = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { /* stockage bloqué */ }
const listeners = new Set<() => void>()

export const settings = () => state
export function setSettings(p: Partial<Settings>) {
  state = { ...state, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* stockage bloqué */ }
  listeners.forEach((f) => f())
}
export const useSettings = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => state)
