import { useSyncExternalStore } from 'react'
import type { PriceBasis } from '../core/quotes.ts'
import { DEMO } from './env.ts'

/** Préférences propres à cet appareil (non synchronisées : chaque écran garde son style et son mode). */
export interface Settings {
  style: string
  mode: 'auto' | 'light' | 'dark'
  basis: PriceBasis
  view: 'list' | 'grid'
  notifications: boolean
  syncRepo: string
  syncToken: string
  lastSync: number
  lastRefresh: number
}
const DEFAULTS: Settings = { style: 'recre', mode: 'auto', basis: 'trend', view: 'list', notifications: false, syncRepo: '', syncToken: '', lastSync: 0, lastRefresh: 0 }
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
