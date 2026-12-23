import { useSyncExternalStore } from 'react'
import { fetchLangPrices, type LangKind, type LangPrices, type LangStatus } from '../core/langprice.ts'
import { today } from '../core/dates.ts'
import { settings } from './settings.ts'
import { DEMO } from './env.ts'

/** Au-delà de 100 demandes par jour l'offre gratuite est facturée : on s'arrête bien avant, sur chaque appareil. */
export const DAILY_LIMIT = 40
interface Day { day: string; used: number; status: LangStatus | 'none'; rows: Record<string, LangPrices> }
const KEY = 'cardex-langues'
let state: Day = { day: '', used: 0, status: 'none', rows: {} }
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { /* stockage bloqué */ }
const listeners = new Set<() => void>()
function save(p: Partial<Day>) {
  state = { ...state, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* stockage bloqué */ }
  listeners.forEach((f) => f())
}
const fresh = () => { if (state.day !== today()) save({ day: today(), used: 0, status: 'none', rows: {} }) }
export const useLangState = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => state)
export const langEnabled = () => !DEMO && !!settings().langKey

let queue: Promise<unknown> = Promise.resolve()
/** Prix par langue, demandés une seule fois par jour et par produit. */
export function langPrices(kind: LangKind, ids: number[]): Promise<Map<number, LangPrices>> {
  const job = queue.then(async () => {
    fresh()
    const k = (id: number) => kind[0] + id
    const todo = ids.filter((id) => !state.rows[k(id)])
    if (todo.length && langEnabled() && state.status !== 'key') {
      const left = DAILY_LIMIT - state.used
      if (left <= 0) save({ status: 'quota' })
      else {
        const r = await fetchLangPrices(kind, todo, settings().langKey, left)
        save({ used: state.used + r.used, status: r.status, rows: { ...state.rows, ...Object.fromEntries([...r.prices].map(([id, p]) => [k(id), p])) } })
      }
    }
    return new Map(ids.flatMap((id) => (state.rows[k(id)] ? [[id, state.rows[k(id)]] as const] : [])))
  })
  queue = job.catch(() => {})
  return job
}

/** Vérifie la clé avec une vraie demande, même si le stock est vide. */
export async function testLangKey() {
  fresh()
  const { c733794: _, ...rows } = state.rows
  save({ status: 'none', rows })
  await langPrices('cards', [733794])
  return state.status
}
