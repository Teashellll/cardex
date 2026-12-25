import type { ISODate, PriceHistory, Quote, Valuation } from './types.ts'
import { daysBetween, today } from './dates.ts'
import { kindOf } from './quotes.ts'

/** Prix retenu ; `market` porte la cote automatique quand c'est ta valeur notée qui compte. */
export type PricedQuote = Quote & { market?: Quote; noted?: Valuation }

/**
 * Prix retenu pour une fiche : ta valeur notée à la main si elle existe, sinon la cote automatique.
 * Les deux sont rangés dans des tables séparées : une actualisation ne peut donc jamais effacer une saisie.
 */
export function effectiveQuote(auto?: Quote, manual?: Valuation): PricedQuote | undefined {
  if (auto?.deleted) auto = undefined
  if (!manual || manual.deleted) return auto
  return { id: manual.id, updatedAt: manual.updatedAt, price: manual.price, source: 'manual', fetchedAt: manual.at, productId: auto?.productId, market: auto, noted: manual }
}

export function effectiveQuotes(autos: Quote[], manuals: Valuation[] = []): Map<string, PricedQuote> {
  const m = new Map<string, PricedQuote>(autos.filter((q) => !q.deleted).map((q) => [q.id, q]))
  for (const v of manuals) if (!v.deleted) m.set(v.id, effectiveQuote(m.get(v.id), v)!)
  return m
}

/**
 * Ce que surveillent les alertes et les variations : le marché. Une valeur notée ne bouge que quand on la change ;
 * si une cote automatique existe derrière, c'est elle qui est suivie, sans l'historique de la valeur notée.
 */
export function signal(q?: PricedQuote, history?: PriceHistory): { quote: Quote; history?: PriceHistory } | undefined {
  return q && (q.market ? { quote: q.market } : { quote: q, history })
}

export const STALE_DAYS = 30
export const MOVED = 0.15
export type Doubt = 'none' | 'approx' | 'old' | 'moved'
/** Peut-on se fier à ce prix ? Une valeur notée est à revoir après 30 jours, ou si le marché a bougé de 15 % depuis. */
export function doubt(q: PricedQuote | undefined, now: ISODate): { why?: Doubt; days?: number; move?: number } {
  if (!q) return { why: 'none' }
  if (q.source !== 'manual') return q.approx ? { why: 'approx' } : {}
  const days = daysBetween(today(new Date(q.fetchedAt)), now), ref = q.noted?.market
  const move = ref && q.market && ref.price > 0 && ref.kind === kindOf(q.market) ? (q.market.price - ref.price) / ref.price : undefined
  return { days, move, why: move != null && Math.abs(move) >= MOVED ? 'moved' : days > STALE_DAYS ? 'old' : undefined }
}
