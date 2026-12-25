import type { Asset, Quote, Variant } from '../core/types.ts'
import type { Doubt } from '../core/valuation.ts'

export const VARIANTS: Record<Variant, string> = { normal: 'Normale', holo: 'Holo', reverse: 'Reverse', firstEdition: '1ʳᵉ édition' }
export const CONDITIONS = [['MT', 'Mint'], ['NM', 'Near Mint'], ['EX', 'Excellent'], ['GD', 'Good'], ['LP', 'Light Played'], ['PL', 'Played'], ['PO', 'Poor']] as const
export const LANGS = [['FR', 'Français'], ['EN', 'Anglais'], ['JP', 'Japonais'], ['DE', 'Allemand'], ['IT', 'Italien'], ['ES', 'Espagnol'], ['KR', 'Coréen'], ['CN', 'Chinois']] as const
export const ITEM_TYPES = ['Display', 'ETB', 'Coffret', 'Booster', 'Blister', 'Tripack', 'Tin', 'Accessoire', 'Autre']
export const SOURCES = { cardmarket: 'Cardmarket', tcgplayer: 'TCGplayer, converti en euros', manual: 'saisie à la main', demo: 'fictive' }

export const DOUBTS: Record<Doubt, string> = { none: 'sans cote', approx: 'approché', old: 'prix ancien', moved: 'à revoir' }
export const APPROX: Record<NonNullable<Quote['approxWhy']>, string> = {
  version: 'Cote d’une version voisine : celle-ci n’est pas cotée',
  editions: 'Cardmarket mélange ici la 1ʳᵉ édition et l’illimitée : la tienne vaut sans doute plus, note son prix à la main',
  shadowless: 'Cardmarket réunit ici la 1ʳᵉ édition et la version sans ombre',
}

/** Combien de pièces sont hors du calcul du gain. Après une vente partielle le nombre peut être une moyenne. */
export const unknownText = (unknown: number, qty: number) => unknown >= qty ? 'Prix payé inconnu : aucun gain n’est calculé.' : `Prix payé inconnu pour ${unknown.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} sur ${qty} : le gain et le prix moyen portent sur les autres.`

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
/** Nettoie un lien collé, même entouré de texte (partage depuis un téléphone). undefined si ce n'est pas une fiche produit Cardmarket. */
export function cleanMarketLink(text: string): string | undefined {
  const raw = text.match(/(?:https?:\/\/)?(?:www\.)?cardmarket\.com\/[^\s"'<>]+/i)?.[0]
  if (!raw) return undefined
  try {
    const u = new URL(raw.replace(/^(?:https?:\/\/)?(?:www\.)?/i, 'https://www.'))
    // Une fiche : /fr/Pokemon/Products/Singles/Extension/Carte. Une recherche ou une extension entière ne convient pas.
    if (!/^\/[a-z]{2}\/Pokemon\/Products\/(?!Search\b)[^/]+\/[^/]+/i.test(u.pathname) || (/\/Singles\//i.test(u.pathname) && !/\/Singles\/[^/]+\/[^/]+/i.test(u.pathname))) return undefined
    u.hash = ''
    return u.href
  } catch { return undefined }
}

/** Page Cardmarket filtrée comme un acheteur le ferait : langue, vendeur en France, état de la carte ou mieux.
 *  Les filtres déjà présents dans un lien collé sont respectés. */
export function marketUrl(a: { name: string; kind?: string; marketId?: number; marketLink?: string }, o: { productId?: number; lang?: string; condition?: string } = {}) {
  const id = o.productId ?? a.marketId
  if (!(a.marketLink && cleanMarketLink(a.marketLink)) && !id) return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(a.name)}`
  const u = new URL((a.marketLink && cleanMarketLink(a.marketLink)) || `https://www.cardmarket.com/fr/Pokemon/Products?idProduct=${id}`)
  const add = (k: string, v?: number) => { if (v && !u.searchParams.has(k)) u.searchParams.set(k, String(v)) }
  add('sellerCountry', CM_FRANCE)
  add('language', CM_LANG[o.lang ?? ''])
  if (a.kind === 'card') add('minCondition', CM_CONDITION.indexOf(o.condition ?? '') + 1)
  return u.href
}
