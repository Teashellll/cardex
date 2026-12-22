import type { Asset, Quote } from './types.ts'
import { pickQuote, type PriceBasis, type RawPricing, type RawVariants } from './quotes.ts'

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
  variants_detailed?: { type?: string; thirdParty?: { cardmarket?: number }; pricing?: RawPricing }[]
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
  getCard: (id: string) => Promise<RawCard>
  sealed?: Map<number, SealedRow>
  sealedDate?: string
  usdToEur?: () => Promise<number | undefined>
  onProgress?: (done: number, total: number) => void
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
      const price = s && (o.basis === 'low' ? s[4] : o.basis === 'avg7' ? s[6] : o.basis === 'avg30' ? s[7] : s[3]) || s?.[3]
      if (s && price) quotes.push({ id: a.id, ...stamp, price, low: s[4], avg1: s[5], avg7: s[6], avg30: s[7], source: 'cardmarket', sourceDate: o.sealedDate })
      else missing.push(a.id)
    }
  }
  let rate: Promise<number | undefined> | undefined, done = 0
  await pool([...byCard], 6, async ([cardId, list]) => {
    try {
      const card = await o.getCard(cardId)
      for (const a of list) {
        const usd = !card.pricing?.cardmarket && card.pricing?.tcgplayer ? await (rate ??= o.usdToEur?.()) : undefined
        const q = pickQuote(card.pricing, card.variants, a.variant ?? 'normal', o.basis, usd)
        if (q) quotes.push({ id: a.id, ...stamp, ...q })
        else missing.push(a.id)
      }
    } catch { failed.push(...list.map((a) => a.id)) }
    o.onProgress?.(++done, byCard.size)
  })
  return { quotes, missing, failed }
}
