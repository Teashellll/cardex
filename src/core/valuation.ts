import type { Quote, Valuation } from './types.ts'

/**
 * Prix retenu pour une fiche : ta valeur notée à la main si elle existe, sinon la cote automatique.
 * Les deux sont rangés dans des tables séparées : une actualisation ne peut donc jamais effacer une saisie.
 */
export function effectiveQuote(auto?: Quote, manual?: Valuation): Quote | undefined {
  if (!manual || manual.deleted) return auto?.deleted ? undefined : auto
  return { id: manual.id, updatedAt: manual.updatedAt, price: manual.price, source: 'manual', fetchedAt: manual.at, productId: auto?.productId }
}

export function effectiveQuotes(autos: Quote[], manuals: Valuation[] = []): Map<string, Quote> {
  const m = new Map(autos.filter((q) => !q.deleted).map((q) => [q.id, q]))
  for (const v of manuals) if (!v.deleted) m.set(v.id, effectiveQuote(m.get(v.id), v)!)
  return m
}
