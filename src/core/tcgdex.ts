import type { Asset, ISODate, Quote } from './types.ts'
import type { LangKind, LangPrices } from './langprice.ts'
import { daysBetween } from './dates.ts'
import { cardQuote, type PriceBasis, type RawPricing, type RawPrinting, type RawVariants } from './quotes.ts'

export const TCGDEX = 'https://api.tcgdex.net/v2'

export interface RawCard {
  id: string
  localId: string
  name: string
  image?: string
  rarity?: string
  illustrator?: string
  hp?: number
  types?: string[]
  category?: string
  variants?: RawVariants
  variants_detailed?: RawPrinting[]
  pricing?: RawPricing
  set?: { id: string; name: string }
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal: signal ?? AbortSignal.timeout(15000) })
  if (!r.ok) throw new Error(`HTTP ${r.status}`)
  return r.json() as Promise<T>
}
export const fetchCard = (id: string, lang = 'fr') => getJson<RawCard>(`${TCGDEX}/${lang}/cards/${encodeURIComponent(id)}`)

/** Taux BCE du jour, uniquement pour les cartes absentes de Cardmarket. */
export async function fetchUsdToEur(): Promise<number | undefined> {
  try {
    const r = await getJson<{ rates?: { EUR?: number } }>('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR')
    return r.rates?.EUR
  } catch { return undefined }
}

/** Exécute `fn` sur la liste avec un nombre limité de requêtes simultanées : on reste poli avec l'API gratuite. */
export async function pool<T>(list: T[], size: number, fn: (x: T, i: number) => Promise<void>) {
  let i = 0
  await Promise.all(Array.from({ length: Math.min(size, list.length) }, async () => {
    while (i < list.length) { const k = i++; await fn(list[k], k) }
  }))
}

/** Ligne de sealed.json : [idProduit, nom, catégorie, tendance, prix bas, moy. 1 j, moy. 7 j, moy. 30 j] */
export type SealedRow = [number, string, string, number, number?, number?, number?, number?]
export interface SealedFile { updated: string; products: SealedRow[] }

export interface QuoteOptions {
  basis: PriceBasis
  at: number
  now: ISODate
  getCard: (id: string) => Promise<RawCard>
  sealed?: Map<number, SealedRow>
  sealedDate?: string
  usdToEur?: () => Promise<number | undefined>
  onProgress?: (done: number, total: number) => void
  /** Prix par langue ; absent si le service n'est pas configuré. */
  langPrices?: (kind: LangKind, ids: number[]) => Promise<Map<number, LangPrices>>
  langOf: (assetId: string) => string
  previous: Map<string, Quote>
}
const KEEP_DAYS = 14

/** Remplace la tendance par l'offre la plus basse dans la langue de la fiche. */
async function applyLang(assets: Asset[], base: Quote[], o: QuoteOptions): Promise<Quote[]> {
  const byId = new Map(assets.map((a) => [a.id, a])), out: Quote[] = []
  const todo: { q: Quote; kind: LangKind; lang: string; old?: Quote }[] = []
  for (const q of base) {
    const a = byId.get(q.id)!, lang = o.langOf(q.id), prev = o.previous.get(q.id), old = prev && !prev.deleted && prev.kind === `lang:${lang}` ? prev : undefined
    // Reverse et 1re édition partagent la page de la carte normale : le service ne les distingue pas.
    if (!q.productId || a.variant === 'reverse' || a.variant === 'firstEdition') { out.push({ ...q, langMissing: lang }); continue }
    if (old?.langDate === o.now) { out.push({ ...q, price: old.price, kind: old.kind, langDate: old.langDate }); continue }
    todo.push({ q, kind: a.kind === 'card' ? 'cards' : 'products', lang, old })
  }
  // Les relevés les plus anciens d'abord : un gros stock se met à jour par roulement.
  todo.sort((a, b) => (a.old?.langDate ?? '').localeCompare(b.old?.langDate ?? ''))
  for (const kind of ['cards', 'products'] as const) {
    const list = todo.filter((t) => t.kind === kind)
    const prices = list.length && o.langPrices ? await o.langPrices(kind, list.map((t) => t.q.productId!)) : new Map<number, LangPrices>()
    for (const { q, lang, old } of list) {
      const price = prices.get(q.productId!)?.[lang as keyof LangPrices]
      if (price) out.push({ ...q, price, kind: `lang:${lang}`, langDate: o.now, approx: undefined, approxWhy: undefined })
      // Pas de nouveau prix : on garde le dernier relevé plutôt que de sauter d'une nature de cote à l'autre.
      else if (old?.langDate && daysBetween(old.langDate, o.now) <= KEEP_DAYS) out.push({ ...q, price: old.price, kind: old.kind, langDate: old.langDate })
      else out.push({ ...q, langMissing: lang })
    }
  }
  return out
}

/** Va chercher les cotes. Une carte en erreur n'interrompt pas les autres : son ancienne cote est conservée. */
export async function fetchQuotes(assets: Asset[], o: QuoteOptions): Promise<{ quotes: Quote[]; missing: string[]; failed: string[] }> {
  const quotes: Quote[] = [], missing: string[] = [], failed: string[] = []
  const stamp = { updatedAt: o.at, fetchedAt: o.at }
  const byCard = new Map<string, Asset[]>()
  for (const a of assets) {
    if (a.cardId) byCard.set(a.cardId, [...(byCard.get(a.cardId) ?? []), a])
    else {
      const s = a.marketId ? o.sealed?.get(a.marketId) : undefined
      const price = s && (o.basis === 'avg7' ? s[6] : o.basis === 'avg30' ? s[7] : s[3]) || s?.[3]
      if (s && price) quotes.push({ id: a.id, ...stamp, price, low: s[4], avg1: s[5], avg7: s[6], avg30: s[7], source: 'cardmarket', sourceDate: o.sealedDate, kind: o.basis === 'lang' ? 'trend' : o.basis, productId: a.marketId })
      else missing.push(a.id)
    }
  }
  let rate: Promise<number | undefined> | undefined, done = 0
  await pool([...byCard], 6, async ([cardId, list]) => {
    try {
      const card = await o.getCard(cardId)
      for (const a of list) {
        const usd = !card.pricing?.cardmarket && card.pricing?.tcgplayer && !cardQuote(card, a.variant ?? 'normal', o.basis) ? await (rate ??= o.usdToEur?.()) : undefined
        const q = cardQuote(card, a.variant ?? 'normal', o.basis, usd)
        if (q) quotes.push({ id: a.id, ...stamp, ...q })
        else missing.push(a.id)
      }
    } catch { failed.push(...list.map((a) => a.id)) }
    o.onProgress?.(++done, byCard.size)
  })
  return { quotes: o.basis === 'lang' ? await applyLang(assets, quotes, o) : quotes, missing, failed }
}
