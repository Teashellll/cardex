import type { Asset, Variant } from '../core/types.ts'

export const VARIANTS: Record<Variant, string> = { normal: 'Normale', holo: 'Holo', reverse: 'Reverse', firstEdition: '1ʳᵉ édition' }
export const CONDITIONS = [['MT', 'Mint'], ['NM', 'Near Mint'], ['EX', 'Excellent'], ['GD', 'Good'], ['LP', 'Light Played'], ['PL', 'Played'], ['PO', 'Poor']] as const
export const LANGS = [['FR', 'Français'], ['EN', 'Anglais'], ['JP', 'Japonais'], ['DE', 'Allemand'], ['IT', 'Italien'], ['ES', 'Espagnol'], ['KR', 'Coréen'], ['CN', 'Chinois']] as const
export const ITEM_TYPES = ['Display', 'ETB', 'Coffret', 'Booster', 'Blister', 'Tripack', 'Tin', 'Accessoire', 'Autre']
export const SOURCES = { cardmarket: 'Cardmarket', tcgplayer: 'TCGplayer, converti en euros', manual: 'saisie à la main', demo: 'fictive' }

const RARITY: Record<string, string> = {
  Common: 'Commune', Uncommon: 'Peu commune', Rare: 'Rare', 'Holo Rare': 'Rare holo', 'Rare Holo': 'Rare holo', 'Double rare': 'Double rare', 'Ultra Rare': 'Ultra rare',
  'Illustration rare': 'Illustration rare', 'Special illustration rare': 'Illustration spéciale rare', 'Hyper rare': 'Hyper rare', 'Mega Hyper Rare': 'Méga hyper rare', 'Secret Rare': 'Rare secrète', Promo: 'Promo',
}
export const rarity = (r?: string) => (!r || r === 'None' ? '' : RARITY[r] ?? r)
export const cardNumber = (a: { localId?: string; setOfficial?: number }) => (a.localId ? `${a.localId}${a.setOfficial && /^\d+$/.test(a.localId) ? `/${a.setOfficial}` : ''}` : '')
export const assetSubtitle = (a: Asset) => a.kind === 'item' ? a.itemType ?? 'Item' : [`${a.setName}, ${cardNumber(a)}`, a.variant && a.variant !== 'normal' ? VARIANTS[a.variant] : '', a.grade].filter(Boolean).join(', ')
/** « français », « anglais »… d'après le code d'une langue. */
export const langName = (code: string) => (LANGS.find(([c]) => c === code)?.[1] ?? code).toLowerCase()
/** Numéros de langue des filtres Cardmarket. */
const CM_LANG: Record<string, number> = { EN: 1, FR: 2, DE: 3, ES: 4, IT: 5, JP: 7, KR: 10 }
const CM_CONDITION = ['MT', 'NM', 'EX', 'GD', 'LP', 'PL', 'PO'] // 1 à 7 sur Cardmarket
const CM_FRANCE = 12
/** Page Cardmarket du produit, filtrée comme un acheteur le ferait : langue, vendeur en France, état de la carte ou mieux. */
export function marketUrl(a: { name: string; kind?: string; marketId?: number }, o: { productId?: number; lang?: string; condition?: string } = {}) {
  const id = o.productId ?? a.marketId
  if (!id) return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(a.name)}`
  const q = new URLSearchParams({ idProduct: String(id), sellerCountry: String(CM_FRANCE) })
  if (o.lang && CM_LANG[o.lang]) q.set('language', String(CM_LANG[o.lang]))
  const c = CM_CONDITION.indexOf(o.condition ?? '')
  if (a.kind === 'card' && c >= 0) q.set('minCondition', String(c + 1))
  return `https://www.cardmarket.com/fr/Pokemon/Products?${q}`
}
