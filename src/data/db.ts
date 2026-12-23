import { openDB, type IDBPDatabase } from 'idb'
import { useMemo, useSyncExternalStore } from 'react'
import { TABLES, type Dump, type Rec, type TableName, type Tables } from '../core/types.ts'
import { emptyDump, mergeDumps } from '../core/merge.ts'
import { DEMO } from './env.ts'

/** Base locale : tout est en mémoire pour l'affichage, et recopié dans IndexedDB à chaque écriture. */
type Mem = { [K in TableName]: Map<string, Tables[K]> }
const mem = Object.fromEntries(TABLES.map((t) => [t, new Map()])) as unknown as Mem
const versions = Object.fromEntries(TABLES.map((t) => [t, 0])) as Record<TableName, number>
const listeners = new Set<() => void>()
const writeHooks = new Set<(t: TableName) => void>()
let idb: IDBPDatabase | undefined

export async function openDatabase() {
  if (DEMO) return
  try {
    idb = await openDB('cardex', 3, {
      upgrade(db) {
        // Nouvelle table : augmenter le numéro de version, les magasins manquants sont créés ici.
        for (const s of [...TABLES, 'cache']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, s === 'cache' ? undefined : { keyPath: 'id' })
      },
    })
    await Promise.all(TABLES.map(async (t) => {
      for (const r of await idb!.getAll(t)) (mem[t] as Map<string, Rec>).set(r.id, r)
    }))
    navigator.storage?.persist?.().catch(() => {})
  } catch (e) {
    console.error('Stockage local indisponible', e)
    storageError = true
  }
}
/** Vrai si le navigateur refuse le stockage (navigation privée…) : l'app prévient au lieu de perdre des données en silence. */
export let storageError = false

const bump = (t: TableName) => { versions[t]++; listeners.forEach((f) => f()) }

export const all = <T extends TableName>(t: T): Tables[T][] => [...(mem[t] as Map<string, Tables[T]>).values()].filter((r) => !r.deleted)
export const get = <T extends TableName>(t: T, id: string): Tables[T] | undefined => {
  const r = (mem[t] as Map<string, Tables[T]>).get(id)
  return r?.deleted ? undefined : r
}

export async function putRaw<T extends TableName>(t: T, rows: Tables[T][]) {
  if (!rows.length) return
  for (const r of rows) (mem[t] as Map<string, Tables[T]>).set(r.id, r)
  bump(t)
  if (!idb) return
  const tx = idb.transaction(t, 'readwrite')
  await Promise.all([...rows.map((r) => tx.store.put(r)), tx.done])
}
/** Écriture faite par la personne ou par le cycle de cote : horodatée et envoyée à la synchronisation. */
export async function put<T extends TableName>(t: T, ...rows: Omit<Tables[T], 'updatedAt'>[]) {
  const at = Date.now()
  const p = putRaw(t, rows.map((r) => ({ ...r, updatedAt: at })) as unknown as Tables[T][])
  if (rows.length) writeHooks.forEach((f) => f(t))
  await p
}
export async function remove(t: TableName, ...ids: string[]) {
  const rows = ids.map((id) => (mem[t] as Map<string, Rec>).get(id)).filter((r): r is Rec => !!r)
  await put(t, ...(rows.map((r) => ({ ...r, deleted: true })) as never[]))
}
/** Prévient après chaque écriture locale (synchronisation, photo du portefeuille…). */
export const onWrite = (f: (t: TableName) => void) => { writeHooks.add(f); return () => { writeHooks.delete(f) } }

export function dump(): Dump {
  const d = emptyDump()
  d.exportedAt = Date.now()
  for (const t of TABLES) (d[t] as Rec[]) = [...(mem[t] as Map<string, Rec>).values()]
  return d
}
/** Fusionne un contenu extérieur (autre appareil ou sauvegarde) dans la base locale. */
export async function absorb(other: Dump) {
  const merged = mergeDumps(dump(), other)
  for (const t of TABLES) await putRaw(t, merged[t] as never[])
}

const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f) } }
export function useTable<T extends TableName>(t: T): Tables[T][] {
  const v = useSyncExternalStore(subscribe, () => versions[t])
  return useMemo(() => all(t), [t, v])
}
export const useRecord = <T extends TableName>(t: T, id: string) => { useSyncExternalStore(subscribe, () => versions[t]); return get(t, id) }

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
