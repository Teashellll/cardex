import type { Move } from './portfolio.ts'

/** Offres Cardmarket les plus basses PAR LANGUE (service TCGGO, via RapidAPI). Le prix bas officiel mélange toutes les langues. */
export const LANG_API = 'https://pokemon-tcg-api.p.rapidapi.com'
export type LangKind = 'cards' | 'products'
export type LangPrices = Partial<Record<'EN' | 'FR' | 'DE' | 'ES' | 'IT', number>>
const LANGS = ['EN', 'FR', 'DE', 'ES', 'IT'] as const
export const BATCH = 20 // limite du service par demande

/** Pourquoi une demande s'est arrêtée : clé refusée, quota du jour atteint, ou panne. */
export type LangStatus = 'ok' | 'key' | 'quota' | 'error'

interface Row { cardmarket_id?: number | null; prices?: { cardmarket?: Record<string, unknown> | null } | null }

/** Cartes : lowest_near_mint_FR. Items : lowest_FR. Sans suffixe : anglais. */
export function parseLangRows(kind: LangKind, body: unknown): Map<number, LangPrices> {
  const out = new Map<number, LangPrices>(), rows = (body as { data?: Row[] } | null)?.data
  if (!Array.isArray(rows)) return out
  const base = kind === 'cards' ? 'lowest_near_mint' : 'lowest'
  for (const r of rows) {
    const cm = r?.prices?.cardmarket
    if (!r?.cardmarket_id || !cm || (cm.currency && cm.currency !== 'EUR')) continue
    const p: LangPrices = {}
    for (const l of LANGS) { const v = cm[l === 'EN' ? base : `${base}_${l}`]; if (typeof v === 'number' && v > 0) p[l] = v }
    out.set(r.cardmarket_id, p)
  }
  return out
}

/** Interroge le service par paquets de 20, sans jamais dépasser `budget` demandes. */
export async function fetchLangPrices(kind: LangKind, ids: number[], key: string, budget: number): Promise<{ prices: Map<number, LangPrices>; used: number; status: LangStatus }> {
  const prices = new Map<number, LangPrices>(), list = [...new Set(ids)]
  let used = 0
  for (let i = 0; i < list.length; i += BATCH) {
    if (used >= budget) return { prices, used, status: 'quota' }
    const chunk = list.slice(i, i + BATCH)
    used++
    try {
      const r = await fetch(`${LANG_API}/${kind}?cardmarket_ids=${chunk.join(',')}&per_page=${BATCH}`, { headers: { 'x-rapidapi-key': key, 'x-rapidapi-host': LANG_API.slice(8) }, signal: AbortSignal.timeout(15000) })
      if (r.status === 401 || r.status === 403) return { prices, used, status: 'key' }
      if (r.status === 429) return { prices, used, status: 'quota' }
      if (!r.ok) return { prices, used, status: 'error' }
      const got = parseLangRows(kind, await r.json())
      for (const id of chunk) prices.set(id, got.get(id) ?? {}) // vide = produit connu sans offre, inutile de redemander
    } catch { return { prices, used, status: 'error' } }
  }
  return { prices, used, status: 'ok' }
}

/** Langue d'une fiche : celle de la dernière entrée en stock, français par défaut. */
export const assetLang = (assetId: string, txs: Move[]) => lastBuy(assetId, txs, 'lang') ?? 'FR'
/** État d'une fiche : celui de la dernière entrée en stock, Near Mint par défaut. */
export const assetCondition = (assetId: string, txs: Move[]) => lastBuy(assetId, txs, 'condition') ?? 'NM'

function lastBuy(assetId: string, txs: Move[], field: 'lang' | 'condition'): string | undefined {
  let last: Move | undefined
  for (const t of txs) if (!t.deleted && t.assetId === assetId && (t.type === 'buy' || t.type === 'pull') && t[field] && (!last || t.date > last.date || (t.date === last.date && t.updatedAt > last.updatedAt))) last = t
  return last?.[field]
}
