/** Modèle de données de Cardex. Ce dossier `core` ne dépend ni de React ni du navigateur :
 *  il est partagé par l'application, les tests et le veilleur automatique (tools/veilleur.ts). */

export type ISODate = string // AAAA-MM-JJ, date locale

/** Tout enregistrement synchronisable porte ces champs : c'est ce qui permet la fusion entre appareils. */
export interface Rec {
  id: string
  updatedAt: number
  deleted?: boolean
}

export type Variant = 'normal' | 'holo' | 'reverse' | 'firstEdition'
export type AssetKind = 'card' | 'item'

/** Une chose que l'on peut posséder : une carte précise (version, gradation) ou un item scellé. */
export interface Asset extends Rec {
  kind: AssetKind
  name: string
  // Carte
  cardId?: string
  localId?: string
  setId?: string
  setName?: string
  serieId?: string
  setOfficial?: number
  type?: string
  variant?: Variant
  grade?: string // « PSA 10 » : une carte gradée a sa propre cote, saisie à la main
  // Item
  itemType?: string
  /** Identifiant produit Cardmarket : donne une cote quotidienne au scellé. */
  marketId?: number
}

/** Une ligne d'achat ou de vente. Le stock n'est jamais saisi : il est calculé à partir de ces lignes. */
export interface Transaction extends Rec {
  assetId: string
  type: 'buy' | 'sell'
  qty: number
  unitPrice: number
  /** Achat dont on a oublié le prix : unitPrice vaut 0 mais ce n'est pas un cadeau, la pièce reste hors du calcul du gain. */
  priceUnknown?: boolean
  fees: number
  date: ISODate
  condition?: string
  lang?: string
  note?: string
}

export type QuoteSource = 'cardmarket' | 'tcgplayer' | 'manual' | 'demo'

export interface Quote extends Rec {
  price: number
  low?: number
  avg1?: number
  avg7?: number
  avg30?: number
  source: QuoteSource
  /** Date de la cote chez la source. */
  sourceDate?: string
  fetchedAt: number
  /** Vrai si la version exacte n'est pas cotée et que l'on a pris une version voisine. */
  approx?: boolean
  /** Pourquoi : version voisine, 1re édition mêlée à l'illimitée, ou 1re édition mêlée à la version sans ombre. */
  approxWhy?: 'version' | 'editions' | 'shadowless'
  /** Nature du prix : « trend », « avg7 », « avg30 » ou « lang:FR ». On ne compare jamais deux natures entre elles. */
  kind?: string
  /** Jour du relevé par langue. */
  langDate?: ISODate
  /** Aucun prix connu dans cette langue : la cote affichée est la tendance toutes langues. */
  langMissing?: string
  /** Identifiant Cardmarket du produit. */
  productId?: number
}

/** Historique de cote d'un asset : { "2026-12-22": 12.5 } */
export interface PriceHistory extends Rec {
  points: Record<ISODate, number>
  /** Début de la série comparable : date du dernier changement de nature de cote. */
  since?: ISODate
}

/** Photo quotidienne du portefeuille, id = date. */
export interface Snapshot extends Rec {
  value: number
  invested: number
}

export type AlertKind = 'above' | 'below' | 'rise' | 'drop' | 'move'
/** Référence des variations : nombre de jours, ou prix de revient. */
export type AlertWindow = 1 | 7 | 30 | 'cost'

export interface AlertRule extends Rec {
  /** « all » = tout le stock, sinon un asset précis. */
  target: 'all' | string
  kind: AlertKind
  threshold: number
  window: AlertWindow
  /** Pour « all » : ignore les cartes sous ce prix. */
  minPrice?: number
  enabled: boolean
  /** Assets pour lesquels la condition est déjà remplie : évite de répéter la même alerte chaque jour. */
  fired: Record<string, ISODate>
}

export interface AlertEvent extends Rec {
  ruleId: string
  assetId: string
  title: string
  body: string
  at: number
  up: boolean
  read: boolean
}

export interface Wish extends Rec {
  // id = cardId
  name: string
  setName: string
}

/** Image choisie par la personne ou photo de produit : adresse web, ou petite image intégrée. id = asset. */
export interface Photo extends Rec {
  src: string
}

/** Réglage commun à tous les appareils. id = nom du réglage. */
export interface Pref extends Rec {
  value: string
}

/** Prix noté à la main, prioritaire sur la cote automatique. id = asset. */
export interface Valuation extends Rec {
  price: number
  /** Moment du relevé. */
  at: number
  /** Cote automatique à ce moment-là : permet de dire si le marché a bougé depuis. */
  market?: { price: number; kind: string }
}

/** Page Cardmarket exacte, collée par la personne. id = asset. */
export interface MarketLinkRec extends Rec {
  url: string
}

/** Une carte ou un item sorti d'un produit ouvert. */
export interface Pulled {
  assetId: string
  qty: number
  /** Valeur estimée à l'unité le jour de l'ouverture : sert à répartir le coût du produit. */
  value?: number
  condition?: string
  lang?: string
}
/** Ouverture d'un produit scellé, avec tout ce qui en est sorti. Une seule ligne : elle se modifie et s'annule d'un bloc. */
export interface Opening extends Rec {
  assetId: string
  qty: number
  date: ISODate
  note?: string
  contents: Pulled[]
}

/** Liste des tables. Ajouter une table = une ligne ici + une entrée dans TABLES. */
export interface Tables {
  assets: Asset
  transactions: Transaction
  quotes: Quote
  history: PriceHistory
  snapshots: Snapshot
  alertRules: AlertRule
  alertEvents: AlertEvent
  wishes: Wish
  photos: Photo
  prefs: Pref
  valuations: Valuation
  links: MarketLinkRec
  openings: Opening
}
export type TableName = keyof Tables
export const TABLES: TableName[] = ['assets', 'transactions', 'quotes', 'history', 'snapshots', 'alertRules', 'alertEvents', 'wishes', 'photos', 'prefs', 'valuations', 'links', 'openings']

/** Format des données. L'augmenter impose une conversion dans core/schema.ts ; une app plus ancienne refusera alors d'écrire. */
export const VERSION = 2

/** Contenu complet : format des sauvegardes et du fichier de synchronisation. */
export type Dump = { app: 'cardex'; version: number; exportedAt: number } & { [K in TableName]: Tables[K][] }
