import { all, get, onWrite, put, remove, uid } from './db.ts'
import { DEMO } from './env.ts'
import { setSettings } from './settings.ts'
import { getCard, getSealed, type CardRef } from './catalog/index.ts'
import { assetsToQuote, runDaily } from '../core/daily.ts'
import { isBasis, type PriceBasis } from '../core/quotes.ts'
import { assetLang } from '../core/langprice.ts'
import { langEnabled, langPrices } from './langPrices.ts'
import { fetchQuotes, fetchUsdToEur } from '../core/tcgdex.ts'
import { today } from '../core/dates.ts'
import type { AlertEvent, Asset, Quote, Transaction, Variant } from '../core/types.ts'

/** Toutes les actions métier de l'app. Les écrans n'écrivent jamais directement dans la base. */

export const cardAssetId = (cardId: string, variant: Variant, grade?: string) => `card:${cardId}:${variant}${grade ? ':' + grade : ''}`

export async function ensureCardAsset(c: CardRef, variant: Variant, grade?: string): Promise<Asset> {
  const id = cardAssetId(c.id, variant, grade)
  const cur = get('assets', id)
  if (cur) return cur
  const a: Omit<Asset, 'updatedAt'> = { id, kind: 'card', name: c.name, cardId: c.id, localId: c.localId, setId: c.set.id, setName: c.set.name, serieId: c.set.serieId, setOfficial: c.set.official, type: c.type, variant, grade: grade || undefined }
  await put('assets', a)
  return a as Asset
}
export async function createItem(name: string, itemType: string, marketId?: number): Promise<Asset> {
  const same = all('assets').find((a) => a.kind === 'item' && (marketId ? a.marketId === marketId : a.name === name && a.itemType === itemType))
  if (same) return same
  const a = { id: `item:${uid()}`, kind: 'item' as const, name, itemType, marketId }
  await put('assets', a)
  return a as Asset
}
export const saveTransaction = (t: Omit<Transaction, 'id' | 'updatedAt'> & { id?: string }) => put('transactions', { ...t, id: t.id ?? uid() })
export const deleteTransaction = (id: string) => remove('transactions', id)

export async function setManualPrice(assetId: string, price: number) {
  const at = Date.now()
  await applyDaily([{ id: assetId, updatedAt: at, fetchedAt: at, price, source: 'manual', productId: get('quotes', assetId)?.productId }])
}
/** Page Cardmarket exacte d'une fiche ; undefined la retire. */
export async function setMarketLink(assetId: string, marketLink?: string) {
  const a = get('assets', assetId)
  if (a) await put('assets', { ...a, marketLink })
}
/** Abandonne la cote saisie à la main et revient à la cote automatique. */
export async function clearManualPrice(assetId: string) {
  await remove('quotes', assetId)
  return refreshQuotes({ only: [assetId] })
}

/** Type de cote, commun à tous les appareils : sinon ils se corrigeraient l'un l'autre. */
export const getBasis = (): PriceBasis => { const v = get('prefs', 'basis')?.value; return isBasis(v) ? v : DEMO ? 'trend' : 'lang' }
export const setBasis = (value: PriceBasis) => put('prefs', { id: 'basis', value })

/** Image d'une fiche ; undefined revient à l'illustration automatique. */
export const setPhotoOf = (assetId: string, src?: string) => (src ? put('photos', { id: assetId, src }) : remove('photos', assetId))

const alertListeners = new Set<(e: AlertEvent[]) => void>()
export const onAlerts = (f: (e: AlertEvent[]) => void) => { alertListeners.add(f); return () => { alertListeners.delete(f) } }

let busy = false // évite que les écritures du cycle relancent le cycle
async function applyDaily(fresh: Quote[]) {
  if (DEMO) fresh = fresh.map((q) => (q.source === 'manual' ? q : { ...q, source: 'demo' }))
  const at = Date.now()
  const r = runDaily({ assets: all('assets'), transactions: all('transactions'), quotes: all('quotes'), history: all('history'), alertRules: all('alertRules') }, fresh, today(), at)
  busy = true
  try {
    await Promise.all([put('quotes', ...r.quotes), put('history', ...r.history), put('snapshots', ...r.snapshots), put('alertRules', ...r.alertRules), put('alertEvents', ...r.alertEvents)])
  } finally { busy = false }
  if (r.alertEvents.length) alertListeners.forEach((f) => f(r.alertEvents))
}

export interface RefreshReport { updated: number; missing: number; failed: number }
let running: Promise<RefreshReport> | undefined

/** Met à jour les cotes du stock et des cartes surveillées. Un seul rafraîchissement à la fois. */
export async function refreshQuotes(o: { only?: string[]; onProgress?: (d: number, t: number) => void } = {}): Promise<RefreshReport> {
  if (running && !o.only) return running
  const job = (async () => {
    let assets = assetsToQuote({ assets: all('assets'), transactions: all('transactions'), quotes: all('quotes'), alertRules: all('alertRules') })
    if (o.only) assets = assets.filter((a) => o.only!.includes(a.id))
    const sealedFile = assets.some((a) => a.marketId) ? await getSealed() : undefined
    const r = await fetchQuotes(assets, {
      basis: getBasis(), at: Date.now(), now: today(), langPrices: langEnabled() ? langPrices : undefined, langOf: (id) => assetLang(id, all('transactions')), previous: new Map(all('quotes').map((q) => [q.id, q])), getCard, usdToEur: fetchUsdToEur, onProgress: o.onProgress,
      sealed: sealedFile && new Map(sealedFile.products.map((p) => [p[0], p])), sealedDate: sealedFile?.updated,
    })
    if (r.quotes.length) await applyDaily(r.quotes)
    if (!o.only && r.failed.length < Math.max(1, assets.length)) setSettings({ lastRefresh: Date.now() })
    return { updated: r.quotes.length, missing: r.missing.length, failed: r.failed.length }
  })()
  if (!o.only) running = job.finally(() => { running = undefined })
  return job
}

/** Après un achat, une vente ou une nouvelle alerte : photo du jour et alertes recalculées. */
export function startAutoSnapshot() {
  let timer: ReturnType<typeof setTimeout> | undefined
  onWrite((t) => {
    if (busy || (t !== 'transactions' && t !== 'alertRules')) return
    clearTimeout(timer)
    timer = setTimeout(() => void applyDaily([]), 600)
  })
}
