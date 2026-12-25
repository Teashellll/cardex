import type { ISODate, PriceHistory, Quote, Variant } from './types.ts'
import { addDays, daysBetween } from './dates.ts'

type Num = number | null | undefined
/** Forme de `card.pricing` dans l'API TCGdex. Tout y est facultatif : on ne fait confiance à rien. */
export interface RawPricing {
  cardmarket?: (Record<string, Num | string> & { updated?: string }) | null
  tcgplayer?: ({ updated?: string; unit?: string } & Record<string, unknown>) | null
}
/** Une impression précise de la carte (illimitée, 1re édition, sans ombre…), avec son propre produit chez Cardmarket. */
export interface RawPrinting { type?: string; subtype?: string; size?: string; stamp?: string[]; thirdParty?: { cardmarket?: number }; pricing?: RawPricing }
export type RawVariants = Partial<Record<Variant, boolean>>
/** « lang » : offre la plus basse dans la langue de la carte, sinon tendance. */
export type PriceBasis = 'lang' | 'trend' | 'avg7' | 'avg30'
export const isBasis = (s?: string): s is PriceBasis => s === 'lang' || s === 'trend' || s === 'avg7' || s === 'avg30'
/** Les cotes d'avant ce champ étaient des tendances. Un prix américain converti n'est jamais comparé à un prix Cardmarket. */
export const kindOf = (q: Quote) => (q.source === 'manual' || q.source === 'tcgplayer' ? q.source : q.kind ?? 'trend')
/** Deux cotes de la même série se comparent ; sinon l'historique repart de zéro, pour ne pas prendre un changement de source pour une hausse. */
export const sameSeries = (a: Quote, b: Quote) => kindOf(a) === kindOf(b) && (kindOf(a) === 'manual' || (!!a.approx === !!b.approx && (!a.productId || !b.productId || a.productId === b.productId)))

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
    if (r) return { ...r, source: 'cardmarket', sourceDate: cm.updated, approx: !exact || undefined, approxWhy: exact ? undefined : 'version', kind: basis === 'lang' ? 'trend' : basis, productId: pos(cm.idProduct) }
  }
  const tp = pricing?.tcgplayer
  if (tp && usdToEur) {
    const keys = { normal: ['normal', 'unlimited'], holo: ['holofoil', 'holo', 'unlimited-holofoil'], reverse: ['reverse-holofoil', 'reverse'], firstEdition: ['1st-edition-holofoil', '1st-edition', '1st-edition-normal'] }[variant]
    const val = (k: string) => {
      const v = tp[k] as Record<string, unknown> | undefined
      return v && typeof v === 'object' ? pos(v.marketPrice) ?? pos(v.midPrice) : undefined
    }
    const exact = keys.map(val).find(Boolean)
    const price = exact ?? ['normal', 'unlimited', 'holofoil', 'holo', 'unlimited-holofoil', 'reverse-holofoil'].map(val).find(Boolean)
    if (price) return { price: Math.round(price * usdToEur * 100) / 100, source: 'tcgplayer', sourceDate: tp.updated, approx: !exact || undefined, approxWhy: exact ? undefined : 'version', kind: 'tcgplayer' }
  }
  return undefined
}

const isFirst = (p: RawPrinting) => !!p.stamp?.some((s) => /^1(st|re|ère)?[\s-]*[ée]dition$/i.test(s.trim()))
const idOf = (p: RawPrinting) => pos(p.pricing?.cardmarket?.idProduct) ?? p.thirdParty?.cardmarket

/**
 * Cote d'une carte complète, impression par impression.
 * 1re édition : son propre produit Cardmarket s'il existe. Dans le Set de Base il est partagé avec la version sans ombre ;
 * dans la plupart des autres extensions Cardmarket mélange 1re édition et illimitée. Dans ces deux cas la cote est signalée approchée.
 */
export function cardQuote(card: { pricing?: RawPricing; variants?: RawVariants; variants_detailed?: RawPrinting[] }, variant: Variant, basis: PriceBasis, usdToEur?: number) {
  const prints = (card.variants_detailed ?? []).filter((p) => !p.size || /^standard$/i.test(p.size))
  const first = prints.filter((p) => isFirst(p) && p.pricing?.cardmarket), plain = prints.filter((p) => !p.stamp?.length)
  if (variant === 'firstEdition') {
    const main = pos(card.pricing?.cardmarket?.idProduct)
    const own = first.find((p) => idOf(p) !== main)
    if (own && main) {
      const q = pickQuote({ cardmarket: own.pricing!.cardmarket }, { holo: true }, 'holo', basis)
      const shared = plain.some((p) => idOf(p) === idOf(own))
      if (q) return { ...q, approx: q.approx || shared || undefined, approxWhy: shared ? 'shadowless' as const : q.approxWhy }
    }
    const q = pickQuote(card.pricing?.cardmarket ? card.pricing : first[0]?.pricing ?? card.pricing, card.variants, 'firstEdition', basis, usdToEur)
    return q && q.source === 'cardmarket' ? { ...q, approx: true, approxWhy: 'editions' as const } : q
  }
  if (card.pricing?.cardmarket) return pickQuote(card.pricing, card.variants, variant, basis, usdToEur)
  // Cote absente de la fiche principale mais présente sur une impression.
  const p = plain.find((x) => x.pricing?.cardmarket) ?? first[0]
  const q = p && pickQuote({ cardmarket: p.pricing!.cardmarket }, card.variants, variant, basis)
  return q ? (isFirst(p) ? { ...q, approx: true, approxWhy: 'editions' as const } : q) : pickQuote(card.pricing, card.variants, variant, basis, usdToEur)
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
