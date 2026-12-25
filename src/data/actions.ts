import { all, dump, get, onWrite, put, putAll, putStamped, remove, uid } from './db.ts'
import { DEMO } from './env.ts'
import { setSettings } from './settings.ts'
import { getCard, getSealed, type CardRef } from './catalog/index.ts'
import { assetsToQuote, runDaily } from '../core/daily.ts'
import { isBasis, kindOf, type PriceBasis } from '../core/quotes.ts'
import { assetLang } from '../core/langprice.ts'
import { longDate, plural } from '../core/format.ts'
import { shortfall } from '../core/portfolio.ts'
import { effectiveQuote } from '../core/valuation.ts'
import { langEnabled, langPrices } from './langPrices.ts'
import { fetchQuotes, fetchUsdToEur } from '../core/tcgdex.ts'
import { today } from '../core/dates.ts'
import { restorePlan } from '../core/restore.ts'
import type { AlertEvent, Asset, Dump, Quote, Transaction, Valuation, Variant } from '../core/types.ts'

/** Toutes les actions métier de l'app. Les écrans n'écrivent jamais directement dans la base. */

export const cardAssetId = (cardId: string, variant: Variant, grade?: string) => `card:${cardId}:${variant}${grade ? ':' + grade : ''}`

function cardAsset(c: CardRef, variant: Variant, grade?: string): Omit<Asset, 'updatedAt'> {
  return { id: cardAssetId(c.id, variant, grade), kind: 'card', name: c.name, cardId: c.id, localId: c.localId, setId: c.set.id, setName: c.set.name, serieId: c.set.serieId, setOfficial: c.set.official, type: c.type, variant, grade: grade || undefined }
}
export async function ensureCardAsset(c: CardRef, variant: Variant, grade?: string): Promise<Asset> {
  const a = cardAsset(c, variant, grade), cur = get('assets', a.id)
  if (cur) return cur
  await put('assets', a)
  return a as Asset
}
export interface Purchase { card: CardRef; variant: Variant; qty: number; unitPrice?: number; date: string; condition: string; lang: string }
/** Enregistre toute une pile d'achats en une seule opération : tout passe, ou rien. */
export function addPurchases(list: Purchase[]) {
  const assets = new Map<string, Omit<Asset, 'updatedAt'>>()
  const transactions = list.map((p) => {
    const a = cardAsset(p.card, p.variant)
    if (!get('assets', a.id)) assets.set(a.id, a)
    return { id: uid(), assetId: a.id, type: 'buy' as const, qty: p.qty, unitPrice: p.unitPrice ?? 0, ...(p.unitPrice == null ? { priceUnknown: true } : {}), fees: 0, date: p.date, condition: p.condition, lang: p.lang }
  })
  return putAll({ assets: [...assets.values()], transactions })
}
export async function createItem(name: string, itemType: string, marketId?: number): Promise<Asset> {
  const same = all('assets').find((a) => a.kind === 'item' && (marketId ? a.marketId === marketId : a.name === name && a.itemType === itemType))
  if (same) return same
  const a = { id: `item:${uid()}`, kind: 'item' as const, name, itemType, marketId }
  await put('assets', a)
  return a as Asset
}
type Movement = Omit<Transaction, 'id' | 'updatedAt'> & { id?: string }
const movementsOf = (assetId: string) => all('transactions').filter((t) => t.assetId === assetId)

/** Refuse un changement qui laisserait une vente sans carte à vendre. Une situation déjà fausse peut toujours être réparée. */
function refusal(assetId: string, next: Transaction[]): string | undefined {
  const after = shortfall(next)
  if (after.missing <= shortfall(movementsOf(assetId)).missing) return undefined
  return `Le ${longDate(after.date!)}, il te manquerait ${plural(after.missing, 'exemplaire')} pour cette vente. Vérifie les dates et les quantités.`
}
export function movementRefusal(t: Movement): string | undefined {
  const id = t.id ?? 'nouveau'
  return refusal(t.assetId, [...movementsOf(t.assetId).filter((x) => x.id !== id), { ...t, id, updatedAt: 0 }])
}
export const deletionRefusal = (t: Transaction) => refusal(t.assetId, movementsOf(t.assetId).filter((x) => x.id !== t.id))
export const saveTransaction = (t: Movement) => put('transactions', { ...t, id: t.id ?? uid() })
export const deleteTransaction = (id: string) => remove('transactions', id)

/** Prix retenu d'une fiche : noté à la main, sinon automatique. */
export const quoteOf = (id: string) => effectiveQuote(get('quotes', id), get('valuations', id))

export function setManualPrice(assetId: string, price: number) {
  const at = Date.now(), auto = get('quotes', assetId)
  return applyDaily([], [{ id: assetId, updatedAt: at, at, price, ...(auto ? { market: { price: auto.price, kind: kindOf(auto) } } : {}) }])
}
/** Page Cardmarket exacte d'une fiche ; undefined la retire. */
export const setMarketLink = (assetId: string, url?: string) => (url ? put('links', { id: assetId, url }) : remove('links', assetId))
/** Abandonne la cote saisie à la main et revient à la cote automatique. */
export async function clearManualPrice(assetId: string) {
  const v = get('valuations', assetId)
  if (v) await applyDaily([], [{ ...v, deleted: true }])
  return refreshQuotes({ only: [assetId] })
}

/** Type de cote, commun à tous les appareils : sinon ils se corrigeraient l'un l'autre. */
export const getBasis = (): PriceBasis => { const v = get('prefs', 'basis')?.value; return isBasis(v) ? v : DEMO ? 'trend' : 'lang' }
export const setBasis = (value: PriceBasis) => put('prefs', { id: 'basis', value })

/** Image d'une fiche ; undefined revient à l'illustration automatique. */
export const setPhotoOf = (assetId: string, src?: string) => (src ? put('photos', { id: assetId, src }) : remove('photos', assetId))

/** Revient exactement à une sauvegarde, sur cet appareil et sur les autres. */
export const applyRestore = (backup: Dump) => putStamped(restorePlan(dump(), backup, Date.now()).writes)

const alertListeners = new Set<(e: AlertEvent[]) => void>()
export const onAlerts = (f: (e: AlertEvent[]) => void) => { alertListeners.add(f); return () => { alertListeners.delete(f) } }

let busy = false // évite que les écritures du cycle relancent le cycle
async function applyDaily(fresh: Quote[], noted: Valuation[] = []) {
  if (DEMO) fresh = fresh.map((q) => ({ ...q, source: 'demo' }))
  const at = Date.now()
  const r = runDaily({ assets: all('assets'), transactions: all('transactions'), quotes: all('quotes'), history: all('history'), alertRules: all('alertRules'), valuations: all('valuations') }, fresh, today(), at, noted)
  busy = true
  try {
    await putAll({ ...r })
  } finally { busy = false }
  if (r.alertEvents.length) alertListeners.forEach((f) => f(r.alertEvents))
}

export interface RefreshReport { updated: number; missing: number; failed: number }
let running: Promise<RefreshReport> | undefined

/** Met à jour les cotes du stock et des cartes surveillées. Un seul rafraîchissement à la fois. */
export async function refreshQuotes(o: { only?: string[]; onProgress?: (d: number, t: number) => void } = {}): Promise<RefreshReport> {
  if (running && !o.only) return running
  const job = (async () => {
    let assets = assetsToQuote({ assets: all('assets'), transactions: all('transactions'), alertRules: all('alertRules') })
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
    if (busy || !t.some((x) => x === 'transactions' || x === 'alertRules')) return
    clearTimeout(timer)
    timer = setTimeout(() => void applyDaily([]), 600)
  })
}
