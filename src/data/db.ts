import { openDB, type IDBPDatabase } from 'idb'
import { useMemo, useSyncExternalStore } from 'react'
import { TABLES, type Dump, type Rec, type TableName, type Tables } from '../core/types.ts'
import { emptyDump, mergeRec } from '../core/merge.ts'
import { migrate } from '../core/schema.ts'
import { DEMO } from './env.ts'

/** Base locale : tout est en mémoire pour l'affichage, et recopié dans IndexedDB à chaque écriture. */
type Mem = { [K in TableName]: Map<string, Tables[K]> }
export type Writes = Partial<Record<TableName, Rec[]>>
const mem = Object.fromEntries(TABLES.map((t) => [t, new Map()])) as unknown as Mem
const table = (t: TableName) => mem[t] as unknown as Map<string, Rec>
const versions = Object.fromEntries(TABLES.map((t) => [t, 0])) as Record<TableName, number>
const listeners = new Set<() => void>()
const writeHooks = new Set<(t: TableName[]) => void>()
let idb: IDBPDatabase | undefined

/**
 * État du stockage, affiché par l'app :
 * opening, ready | blocked : un ancien onglet empêche la mise à jour | closed : un onglet plus récent a pris la main
 * unavailable : stockage refusé par le navigateur | failing : une écriture a échoué, l'appareil ne conserve plus tout.
 */
export type StorageStatus = 'opening' | 'ready' | 'blocked' | 'closed' | 'unavailable' | 'failing'
let status: StorageStatus = 'opening'
const statusListeners = new Set<() => void>()
const setStatus = (s: StorageStatus) => { status = s; statusListeners.forEach((f) => f()) }
export const storageStatus = () => status
export const useStorageStatus = () => useSyncExternalStore((f) => { statusListeners.add(f); return () => { statusListeners.delete(f) } }, storageStatus)

const DB_VERSION = 5
const connect = () => openDB('cardex', DB_VERSION, {
  upgrade(db) {
    // Nouvelle table : augmenter DB_VERSION, les magasins manquants sont créés ici.
    for (const s of [...TABLES, 'cache', 'backups']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, s === 'cache' || s === 'backups' ? undefined : { keyPath: 'id' })
  },
  blocked: () => setStatus('blocked'),
  // Une version plus récente veut s'ouvrir ailleurs : on lui laisse la place au lieu de la bloquer.
  blocking: () => { idb?.close(); idb = undefined; setStatus('closed') },
  // iOS coupe parfois la connexion en arrière-plan : on se reconnecte à la prochaine écriture.
  terminated: () => { idb = undefined },
})

export async function openDatabase() {
  if (DEMO) return setStatus('ready')
  try {
    idb = await connect()
    const d = emptyDump()
    await Promise.all(TABLES.map(async (t) => { (d[t] as Rec[]) = await idb!.getAll(t) }))
    const m = migrate(d)
    if (m.changed) await saveCopy('mise à jour', d) // copie de l'état d'avant conversion
    for (const t of TABLES) for (const r of m.dump[t] as Rec[]) table(t).set(r.id, r)
    setStatus('ready')
    if (m.changed) await persist({ quotes: m.dump.quotes, assets: m.dump.assets, valuations: m.dump.valuations, links: m.dump.links })
    navigator.storage?.persist?.().catch(() => {})
  } catch (e) {
    console.error('Stockage local indisponible', e)
    setStatus('unavailable')
  }
}

/** Écrit tout ou rien : une seule transaction pour l'ensemble des tables concernées. */
async function persist(w: Writes) {
  const names = (Object.keys(w) as TableName[]).filter((t) => w[t]!.length)
  if (!names.length || DEMO || status === 'unavailable' || status === 'closed') return
  for (let attempt = 0; ; attempt++) {
    try {
      idb ??= await connect()
      const tx = idb.transaction(names, 'readwrite')
      await Promise.all([...names.flatMap((t) => w[t]!.map((r) => tx.objectStore(t).put(r))), tx.done])
      if (status === 'failing') { setStatus('ready'); void persist(Object.fromEntries(TABLES.map((t) => [t, [...table(t).values()]]))) } // rattrape ce qui manquait
      return
    } catch (e) {
      if (attempt === 0) { idb = undefined; continue } // connexion perdue : une seconde chance
      console.error('Écriture locale impossible', e)
      return setStatus('failing')
    }
  }
}

function show(w: Writes) {
  for (const t of Object.keys(w) as TableName[]) {
    if (!w[t]!.length) continue
    for (const r of w[t]!) table(t).set(r.id, r)
    versions[t]++
  }
  listeners.forEach((f) => f())
}

export const all = <T extends TableName>(t: T): Tables[T][] => [...(mem[t] as Map<string, Tables[T]>).values()].filter((r) => !r.deleted)
export const get = <T extends TableName>(t: T, id: string): Tables[T] | undefined => {
  const r = (mem[t] as Map<string, Tables[T]>).get(id)
  return r?.deleted ? undefined : r
}

/** Écriture telle quelle, sans date ni synchronisation (données de démonstration, conversions). */
export function putRaw(w: Writes) { show(w); return persist(w) }

type Unstamped = { [K in TableName]?: Omit<Tables[K], 'updatedAt'>[] }
/** Écriture faite par la personne ou par le cycle de cote : horodatée, enregistrée en bloc et envoyée à la synchronisation. */
export function putAll(w: Unstamped): Promise<void> {
  const now = Date.now(), out: Writes = {}
  for (const t of Object.keys(w) as TableName[]) {
    if (!w[t]?.length) continue
    // Toujours plus récent que la ligne remplacée, même si l'autre appareil a une horloge en avance.
    out[t] = w[t]!.map((r) => ({ ...r, updatedAt: Math.max(now, (table(t).get(r.id)?.updatedAt ?? 0) + 1) }))
  }
  const names = Object.keys(out) as TableName[]
  if (!names.length) return Promise.resolve()
  const p = putRaw(out)
  writeHooks.forEach((f) => f(names))
  return p
}
export const put = <T extends TableName>(t: T, ...rows: Omit<Tables[T], 'updatedAt'>[]) => putAll({ [t]: rows } as Unstamped)
export const remove = (t: TableName, ...ids: string[]) =>
  put(t, ...(ids.map((id) => table(t).get(id)).filter((r): r is Rec => !!r).map((r) => ({ ...r, deleted: true })) as never[]))
/** Écriture déjà datée qui doit aussi partir vers les autres appareils (restauration). */
export function putStamped(w: Writes) {
  const p = putRaw(w)
  writeHooks.forEach((f) => f(Object.keys(w) as TableName[]))
  return p
}
/** Prévient après chaque écriture locale (synchronisation, photo du portefeuille…). */
export const onWrite = (f: (t: TableName[]) => void) => { writeHooks.add(f); return () => { writeHooks.delete(f) } }

export function dump(): Dump {
  const d = emptyDump()
  d.exportedAt = Date.now()
  for (const t of TABLES) (d[t] as Rec[]) = [...table(t).values()]
  return d
}
/**
 * Fusionne un contenu extérieur dans la base locale. La comparaison se fait d'une traite avec l'état présent, sans attente :
 * une modification faite pendant la synchronisation ne peut donc pas être recouverte.
 */
export function absorb(other: Dump): Promise<void> {
  const w: Writes = {}
  for (const t of TABLES) for (const r of other[t] as Rec[]) {
    const cur = table(t).get(r.id), next = cur ? mergeRec(t, cur, r) : r
    if (next !== cur) (w[t] ??= []).push(next)
  }
  return putRaw(w)
}

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export function useTable<T extends TableName>(t: T): Tables[T][] {
  const v = useSyncExternalStore(subscribe, () => versions[t])
  return useMemo(() => all(t), [t, v])
}
export const useRecord = <T extends TableName>(t: T, id: string) => { useSyncExternalStore(subscribe, () => versions[t]); return get(t, id) }

/* ---------- Copies de sécurité sur l'appareil ---------- */
export type CopyReason = 'jour' | 'mise à jour' | 'avant import' | 'avant restauration'
export interface Copy { key: string; at: number; reason: CopyReason; count: number }
const KEEP = { jour: 7, autre: 5 }
const parseKey = (key: string): Copy => { const [at, reason, count] = key.split('|'); return { key, at: Number(at), reason: reason as CopyReason, count: Number(count) } }

export async function listCopies(): Promise<Copy[]> {
  return ((await idb?.getAllKeys('backups').catch(() => [])) ?? []).map((k) => parseKey(String(k))).sort((a, b) => b.at - a.at)
}
export const readCopy = (key: string) => idb?.get('backups', key) as Promise<unknown>
/** Renvoie faux si la copie n'a pas pu être écrite : l'appelant décide alors s'il continue. */
export async function saveCopy(reason: CopyReason, d = dump()): Promise<boolean> {
  try {
    idb ??= await connect()
    await idb.put('backups', d, `${Date.now()}|${reason}|${d.transactions.filter((t) => !t.deleted).length}`)
    const list = await listCopies(), day = list.filter((c) => c.reason === 'jour'), rest = list.filter((c) => c.reason !== 'jour')
    for (const c of [...day.slice(KEEP.jour), ...rest.slice(KEEP.autre)]) await idb.delete('backups', c.key)
    return true
  } catch (e) { console.error('Copie de sécurité impossible', e); return false }
}
/** Une copie par jour, à l'ouverture, avant toute synchronisation. */
export async function saveDailyCopy() {
  if (DEMO || !all('transactions').length) return
  const last = (await listCopies()).find((c) => c.reason === 'jour')
  if (!last || new Date(last.at).toDateString() !== new Date().toDateString()) await saveCopy('jour')
}

/** Cache des réponses de l'API : sert la copie récente, et la copie ancienne si le réseau échoue. */
const memCache = new Map<string, { at: number; data: unknown }>()
export async function cached<T>(key: string, ttlHours: number, load: () => Promise<T>): Promise<T> {
  const hit = memCache.get(key) ?? (await idb?.get('cache', key).catch(() => undefined))
  if (hit && Date.now() - hit.at < ttlHours * 36e5) return hit.data as T
  try {
    const data = await load()
    const entry = { at: Date.now(), data }
    memCache.set(key, entry)
    idb?.put('cache', entry, key).catch(() => {})
    return data
  } catch (e) {
    if (hit) return hit.data as T
    throw e
  }
}
export const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36))
