import type { ISODate, PriceHistory, Quote, Variant } from './types.ts'
import { addDays, daysBetween } from './dates.ts'

type Num = number | null | undefined
/** Forme de `card.pricing` dans l'API TCGdex. Tout y est facultatif : on ne fait confiance à rien. */
export interface RawPricing {
  cardmarket?: (Record<string, Num | string> & { updated?: string }) | null
  tcgplayer?: ({ updated?: string; unit?: string } & Record<string, unknown>) | null
}
export type RawVariants = Partial<Record<Variant, boolean>>
/** « lang » : offre la plus basse dans la langue de la carte, sinon tendance. */
export type PriceBasis = 'lang' | 'trend' | 'avg7' | 'avg30'
export const isBasis = (s?: string): s is PriceBasis => s === 'lang' || s === 'trend' || s === 'avg7' || s === 'avg30'
/** Les cotes d'avant ce champ étaient des tendances. */
export const kindOf = (q: Quote) => (q.source === 'manual' ? 'manual' : q.kind ?? 'trend')

const pos = (n: unknown) => (typeof n === 'number' && isFinite(n) && n > 0 ? n : undefined)

/**
 * Choisit la cote d'une version de carte.
 * Cardmarket donne deux colonnes : la version de base, et « -holo » pour la version brillante.
 * Quand une carte n'existe QU'EN holo (ex, V, illustrations…), son prix est dans la colonne de base.
 */
export function pickQuote(
  pricing: RawPricing | undefined, variants: RawVariants | undefined, variant: Variant, basis: PriceBasis, usdToEur?: number,
): Omit<Quote, 'id' | 'updatedAt' | 'fetchedAt'> | undefined {
  const cm = pricing?.cardmarket
  if (cm) {
    const read = (sfx: string) => {
      const g = (k: string) => pos(cm[k + sfx])
      const price = g(basis) ?? g('trend') ?? g('avg7') ?? g('avg30') ?? g('avg')
      return price == null ? undefined : { price, low: g('low'), avg1: g('avg1'), avg7: g('avg7'), avg30: g('avg30') }
    }
    const wantsHolo = variant === 'reverse' || (variant === 'holo' && !!variants?.normal)
    const exact = read(wantsHolo ? '-holo' : '')
    const r = exact ?? read(wantsHolo ? '' : '-holo')
    if (r) return { ...r, source: 'cardmarket', sourceDate: cm.updated, approx: !exact || undefined, kind: basis === 'lang' ? 'trend' : basis, productId: pos(cm.idProduct) }
  }
  const tp = pricing?.tcgplayer
  if (tp && usdToEur) {
    const keys = { normal: ['normal'], holo: ['holofoil', 'holo'], reverse: ['reverse-holofoil', 'reverse'], firstEdition: ['1st-edition-holofoil', '1st-edition'] }[variant]
    const val = (k: string) => {
      const v = tp[k] as Record<string, unknown> | undefined
      return v && typeof v === 'object' ? pos(v.marketPrice) ?? pos(v.midPrice) : undefined
    }
    const exact = keys.map(val).find(Boolean)
    const price = exact ?? ['normal', 'holofoil', 'holo', 'reverse-holofoil'].map(val).find(Boolean)
    if (price) return { price: Math.round(price * usdToEur * 100) / 100, source: 'tcgplayer', sourceDate: tp.updated, approx: !exact || undefined }
  }
  return undefined
}

/** Prix de référence il y a `days` jours : notre historique d'abord, sinon la moyenne fournie par Cardmarket. */
export function referencePrice(days: number, now: ISODate, quote?: Quote, history?: PriceHistory): number | undefined {
  const target = addDays(now, -days)
  const slack = Math.max(1, Math.round(days * 0.3)) // point le plus proche, avec une tolérance
  let best: number | undefined, gap = Infinity
  for (const [d, p] of Object.entries(history?.points ?? {})) {
    const g = Math.abs(daysBetween(d, target))
    if (history?.since && d < history.since) continue
    if (d < now && g <= slack && g < gap) [best, gap] = [p, g]
  }
  if (best) return best
  if (quote && !['trend', 'avg7', 'avg30'].includes(kindOf(quote))) return undefined // moyennes toutes langues : pas comparables
  return days === 1 ? quote?.avg1 : days === 7 ? quote?.avg7 : quote?.avg30
}

export function variation(days: number, now: ISODate, quote?: Quote, history?: PriceHistory): number | undefined {
  const ref = referencePrice(days, now, quote, history)
  return quote && ref ? (quote.price - ref) / ref : undefined
}

/** Garde un point par jour sur 90 jours, puis un par semaine : l'historique reste léger pendant des années. */
export function compactPoints(points: Record<ISODate, number>, now: ISODate): Record<ISODate, number> {
  const out: Record<ISODate, number> = {}
  let lastWeek = -1
  for (const d of Object.keys(points).sort()) {
    const age = daysBetween(d, now)
    if (age > 90) {
      const week = Math.floor(daysBetween('2000-01-03', d) / 7)
      if (week === lastWeek) continue
      lastWeek = week
    }
    out[d] = points[d]
  }
  return out
}
