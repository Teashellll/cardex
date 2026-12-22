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
/** Recherche Cardmarket : fonctionne pour les cartes comme pour les items. */
export const marketUrl = (a: { name: string; marketId?: number }) => a.marketId ? `https://www.cardmarket.com/fr/Pokemon/Products?idProduct=${a.marketId}` : `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(a.name)}`
