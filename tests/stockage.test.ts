import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDump } from '../src/core/merge'
import { FakeGithub, json } from './fake-github'
import type { Asset, Dump, Transaction } from '../src/core/types'

/** Base locale, actions et synchronisation réelles, avec un faux navigateur et un faux GitHub. */
const tx = (p: Partial<Transaction> = {}): Transaction => ({ id: 'T', updatedAt: 1, assetId: 'a', type: 'buy', qty: 1, unitPrice: 10, fees: 0, date: '2026-05-10', ...p })
const card = (p: object = {}) => ({ id: 'a', updatedAt: 1, kind: 'card', name: 'X', cardId: 'x', variant: 'holo', ...p }) as Asset
const V1 = ['assets', 'transactions', 'quotes', 'history', 'snapshots', 'alertRules', 'alertEvents', 'wishes', 'photos', 'prefs']
let hub: FakeGithub

/** Un appareil neuf : sa propre base, ses propres réglages, ses propres modules. */
async function device(open = true) {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) })
  vi.resetModules()
  const db = await import('../src/data/db'), actions = await import('../src/data/actions'), sync = await import('../src/data/sync/index'), settings = await import('../src/data/settings')
  settings.setSettings({ syncRepo: 'moi/d', syncToken: 'cle' })
  if (open) await db.openDatabase()
  return { db, actions, sync, settings }
}
const freshIdb = () => { globalThis.indexedDB = new IDBFactory() }
beforeEach(() => {
  freshIdb()
  hub = new FakeGithub()
  vi.stubGlobal('location', { search: '' })
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.includes('api.github.com') ? hub.handle(url, init) : json({}, 500)))
})

it('une base de la version précédente est reprise sans perte, avec une copie de sécurité', async () => {
  const old = await openDB('cardex', 3, { upgrade(db) { for (const t of V1) db.createObjectStore(t, { keyPath: 'id' }); db.createObjectStore('cache') } })
  await old.put('assets', card({ marketLink: 'https://x' })); await old.put('transactions', tx()); await old.put('quotes', { id: 'a', updatedAt: 5, fetchedAt: 5, price: 104.5, source: 'manual' }); await old.put('photos', { id: 'a', updatedAt: 1, src: 'data:' })
  old.close()
  const { db, actions } = await device()
  expect(db.storageStatus()).toBe('ready')
  expect(actions.quoteOf('a')).toMatchObject({ price: 104.5, source: 'manual' })
  expect(db.get('links', 'a')?.url).toBe('https://x')
  expect(db.all('transactions')).toHaveLength(1)
  expect(db.all('photos')).toHaveLength(1)
  const [copy] = await db.listCopies()
  expect(copy).toMatchObject({ reason: 'mise à jour', count: 1 })
  expect(((await db.readCopy(copy.key)) as Dump).quotes[0].source).toBe('manual')
  // Et tout est encore là après fermeture et réouverture.
  const again = await device()
  expect(again.actions.quoteOf('a')?.price).toBe(104.5)
  expect(await again.db.listCopies()).toHaveLength(1)
})
it('une correction faite pendant une synchronisation est gardée', async () => {
  const { db } = await device()
  await db.put('transactions', tx())
  const p = db.absorb({ ...emptyDump(), assets: Array.from({ length: 3000 }, (_, i) => card({ id: 'z' + i })), transactions: [tx({ updatedAt: 1, unitPrice: 5 })] })
  await db.put('transactions', { ...tx(), unitPrice: 99 })
  await p
  expect(db.get('transactions', 'T')?.unitPrice).toBe(99)
  expect((await device()).db.get('transactions', 'T')?.unitPrice).toBe(99)
})
it('restaure une sauvegarde après une suppression, et la copie garde le reste', async () => {
  const { db, actions } = await device()
  await db.putAll({ assets: [card()], transactions: [tx()] })
  const backup = structuredClone(db.dump())
  await actions.deleteTransaction('T')
  expect(db.all('transactions')).toHaveLength(0)
  await actions.applyRestore(backup)
  expect(db.all('transactions')).toHaveLength(1)
  expect((await device()).db.all('transactions')).toHaveLength(1)
})
it('limite le nombre de copies et n’en fait qu’une par jour', async () => {
  const { db } = await device()
  await db.put('transactions', tx())
  await db.saveDailyCopy(); await db.saveDailyCopy()
  expect(await db.listCopies()).toHaveLength(1)
  for (let i = 0; i < 8; i++) { await db.saveCopy('avant import'); await new Promise((r) => setTimeout(r, 2)) }
  expect((await db.listCopies()).filter((c) => c.reason === 'avant import')).toHaveLength(5)
  expect((await db.listCopies()).filter((c) => c.reason === 'jour')).toHaveLength(1)
})
it('refuse une vente antidatée et une suppression qui casserait une vente', async () => {
  const { db, actions } = await device()
  await db.putAll({ assets: [card()], transactions: [tx()] })
  const sale = { assetId: 'a', type: 'sell' as const, qty: 1, unitPrice: 50, fees: 0, date: '2026-05-01' }
  expect(actions.movementRefusal(sale)).toContain('1 mai')
  expect(actions.movementRefusal({ ...sale, date: '2026-05-11' })).toBeUndefined()
  await actions.saveTransaction({ ...sale, date: '2026-05-11' })
  expect(actions.deletionRefusal(db.get('transactions', 'T')!)).toBeTruthy()
  expect(actions.movementRefusal({ ...tx(), date: '2026-06-01' })).toBeTruthy()
})
it('enregistre une pile d’achats en bloc', async () => {
  const { db, actions } = await device()
  const c = { id: 'sv03.5-199', localId: '199', name: 'Dracaufeu-ex', set: { id: 'sv03.5', name: '151', serieId: 'sv', official: 165 } } as never
  await actions.addPurchases([1, 2, 3].map(() => ({ card: c, variant: 'holo' as const, qty: 1, unitPrice: 5, date: '2026-05-10', condition: 'NM', lang: 'FR' })))
  expect(db.all('transactions')).toHaveLength(3)
  expect(db.all('assets')).toHaveLength(1)
})
it('une écriture impossible est signalée, puis rattrapée', async () => {
  const { db } = await device()
  const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => { throw new Error('QuotaExceeded') })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await db.put('transactions', tx())
  expect(db.storageStatus()).toBe('failing')
  expect(db.all('transactions')).toHaveLength(1)
  spy.mockRestore()
  await db.put('transactions', tx({ id: 'U' }))
  expect(db.storageStatus()).toBe('ready')
  await new Promise((r) => setTimeout(r, 50))
  expect((await device()).db.all('transactions')).toHaveLength(2)
})

it('reprend l’ancien fichier partagé sans jamais l’écrire, même si un appareil pas à jour continue de s’en servir', async () => {
  const { valuations: _, links: __, ...v1 } = emptyDump()
  const legacy = { ...v1, version: 1, assets: [card({ marketLink: 'https://x' })], transactions: [tx()], quotes: [{ id: 'a', updatedAt: 5, fetchedAt: 5, price: 104.5, source: 'manual' }] }
  hub.write('cardex.json', legacy)
  const before = hub.files.get('cardex.json')
  const { db, actions, sync } = await device()
  await sync.syncNow()
  expect(actions.quoteOf('a')?.price).toBe(104.5)
  expect(hub.read('cardex-v2.json').links).toHaveLength(1)
  expect(hub.files.get('cardex.json')).toBe(before)
  const puts = hub.puts
  await sync.syncNow()
  expect(hub.puts).toBe(puts) // rien de neuf, rien d'envoyé
  // L'ancien appareil écrase le prix noté par une cote automatique et ajoute un achat.
  hub.write('cardex.json', { ...legacy, transactions: [tx(), tx({ id: 'vieux', updatedAt: 50 })], quotes: [{ id: 'a', updatedAt: 60, fetchedAt: 60, price: 121, source: 'cardmarket' }] })
  await sync.syncNow()
  expect(db.all('transactions')).toHaveLength(2)
  expect(actions.quoteOf('a')?.price).toBe(104.5)
})
it('deux appareils à jour convergent, conflit compris', async () => {
  const phone = await device()
  await phone.db.putAll({ assets: [card()], transactions: [tx()] })
  await phone.sync.syncNow()
  freshIdb()
  const pc = await device()
  await pc.sync.syncNow()
  expect(pc.db.all('transactions')).toHaveLength(1)
  await pc.actions.setManualPrice('a', 42)
  await phone.db.put('transactions', tx({ id: 'U' }))
  hub.conflictOnce = true
  await pc.sync.syncNow(); await phone.sync.syncNow(); await pc.sync.syncNow()
  expect(phone.actions.quoteOf('a')?.price).toBe(42)
  expect(pc.db.all('transactions')).toHaveLength(2)
  expect(phone.sync.syncState().status).toBe('idle')
})
it('n’écrit rien par-dessus un fichier plus récent ou illisible, et le dit', async () => {
  for (const content of [{ ...emptyDump(), version: 3 }, '{"coup']) {
    hub.write('cardex-v2.json', content)
    const { db, sync } = await device()
    await db.put('transactions', tx())
    await sync.syncNow()
    expect(sync.syncState()).toMatchObject({ status: 'error' })
    expect(hub.puts).toBe(0)
    freshIdb()
  }
})
it('une clé expirée laisse les changements marqués « à envoyer »', async () => {
  const { sync, settings, db } = await device()
  hub.status = 401
  vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible' }); vi.stubGlobal('window', { addEventListener() {} })
  await sync.startSync()
  await db.put('transactions', tx())
  await sync.syncNow()
  expect(sync.syncState()).toMatchObject({ status: 'error', message: expect.stringContaining('expirée') })
  expect(settings.settings().dirty).toBe(true)
  hub.status = 0
  await sync.syncNow()
  expect(settings.settings().dirty).toBe(false)
})
it('une cote qui arrive juste après une saisie ne retarde pas son envoi', async () => {
  const { sync, db } = await device()
  vi.stubGlobal('document', { addEventListener() {}, visibilityState: 'visible' }); vi.stubGlobal('window', { addEventListener() {} })
  await sync.startSync()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await db.put('transactions', tx())
  await db.put('quotes', { id: 'a', price: 5, source: 'cardmarket', fetchedAt: 1 })
  vi.advanceTimersByTime(2600)
  vi.useRealTimers()
  await vi.waitFor(() => expect(hub.read('cardex-v2.json').transactions).toHaveLength(1))
  await vi.waitFor(() => expect(sync.syncState().status).toBe('idle'))
})
