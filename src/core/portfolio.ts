import type { Asset, ISODate, Transaction } from './types.ts'
import type { PricedQuote } from './valuation.ts'

export interface Position {
  asset: Asset
  qty: number
  /** Prix de revient unitaire (frais inclus), méthode du coût moyen pondéré. */
  avgCost: number
  invested: number
  quote?: PricedQuote
  /** Valeur actuelle ; sans cote, on retient le prix payé pour ne pas inventer de perte. */
  value: number
  gain: number
  gainPct: number
  realized: number
  firstDate: ISODate
  lastDate: ISODate
  quoted: boolean
  /** Pièces en stock dont le prix payé est inconnu : comptées dans la valeur, pas dans le gain. */
  unknown: number
  /** Exemplaires vendus sans achat correspondant à cette date. */
  missing: number
}

export const round = (n: number) => Math.round(n * 1e6) / 1e6
/** Prix unitaire d'un lot, assez précis pour que quantité × unité redonne le total payé, même pour des milliers de cartes. */
export const lotUnit = (total: number, qty: number) => Math.round((total / qty) * 1e10) / 1e10
/**
 * Tout ce qui fait bouger le stock : achats et ventes saisis, plus les mouvements déduits des ouvertures (core/openings.ts).
 * open : un produit sort du stock. pull : ce qu'on y a trouvé y entre. Ces deux-là ne sont jamais enregistrés tels quels.
 */
export type Move = Omit<Transaction, 'type'> & {
  type: 'buy' | 'sell' | 'open' | 'pull'
  openingId?: string
  /** pull : produit d'origine, part de son coût, et proportion dont le prix payé est inconnu (0 à 1). */
  from?: string
  cost?: number
  blind?: number
  /** open : coût perdu, quand aucune carte n'a été gardée. */
  wasted?: number
}
const enters = (m: Move) => m.type === 'buy' || m.type === 'pull'
const RANK = { buy: 0, pull: 1, open: 2, sell: 3 }
/** À date égale les entrées passent avant les sorties, puis ordre de saisie. */
export const byDate = (a: Move, b: Move) => a.date.localeCompare(b.date) || RANK[a.type] - RANK[b.type] || a.id.localeCompare(b.id)

/** Un mouvement et l'état de la fiche juste après lui. */
export interface Step {
  tx: Move
  qty: number
  /** Part du stock achetée à un prix inconnu. Peut être fractionnaire après une vente, répartie au prorata. */
  unknown: number
  /** Coût des pièces dont le prix est connu. */
  cost: number
  realized: number
  /** Argent sorti (achat, frais compris) ou rentré (vente, frais déduits). */
  cash: number
  /** Part de `cash` d'une vente dont le prix d'achat est inconnu : encaissée, mais sans gain calculable. */
  cashUnknown: number
  /** Coût qui quitte la fiche, et proportion des pièces sorties dont le prix payé est inconnu. */
  out: number
  outBlind: number
}

/**
 * Déroule les mouvements d'un seul asset dans l'ordre des dates. Le coût moyen ne change pas à la vente.
 * Une vente puise dans les pièces à prix connu et inconnu à proportion du stock : rien ne permet de savoir laquelle est partie.
 */
export function ledger(txs: Move[]): Step[] {
  let qty = 0, unknown = 0, cost = 0
  return [...txs].sort(byDate).map((tx) => {
    if (tx.type === 'buy') {
      const cash = tx.priceUnknown ? 0 : tx.qty * tx.unitPrice + tx.fees
      qty += tx.qty
      if (tx.priceUnknown) unknown += tx.qty
      cost += cash
      return { tx, qty, unknown, cost, realized: 0, cash, cashUnknown: 0, out: 0, outBlind: 0 }
    }
    if (tx.type === 'pull') {
      qty += tx.qty
      unknown += tx.qty * (tx.blind ?? 0)
      cost += tx.cost ?? 0
      return { tx, qty, unknown, cost, realized: 0, cash: 0, cashUnknown: 0, out: 0, outBlind: 0 }
    }
    const sold = Math.min(tx.qty, qty), part = qty ? sold / qty : 0, blind = qty ? unknown / qty : 0
    const open = tx.type === 'open', cash = open ? 0 : sold * tx.unitPrice - tx.fees, cashUnknown = cash * blind, out = cost * part
    qty -= sold
    unknown = qty ? unknown * (1 - part) : 0
    cost = qty ? cost - out : 0
    return { tx, qty, unknown, cost, realized: open ? -(tx.wasted ?? 0) : cash - cashUnknown - out, cash, cashUnknown, out, outBlind: blind }
  })
}

/** Rejoue les mouvements d'un asset, jusqu'à une date si besoin. */
export function replay(txs: Move[], until?: ISODate) {
  const steps = ledger(until ? txs.filter((t) => t.date <= until) : txs), last = steps.at(-1)
  return { qty: last?.qty ?? 0, cost: round(last?.cost ?? 0), realized: round(steps.reduce((s, x) => s + x.realized, 0)) }
}

export interface Balance {
  /** Achats, frais compris. */
  spent: number
  /** Ventes, frais déduits. */
  sold: number
  /** Résultat des ventes : gagnantes moins perdantes. */
  realized: number
  wins: number
  losses: number
  /** Encaissé sur des pièces au prix d'achat inconnu : compris dans `sold`, absent de `realized`. */
  soldUnknown: number
  bought: number
  soldQty: number
  /** Produits ouverts, et coût de ceux dont rien n'a été gardé. */
  opened: number
  wasted: number
}
const add = (b: Balance, x: Step) => {
  if (x.tx.type === 'buy') { b.spent += x.cash; b.bought += x.tx.qty } else if (x.tx.type === 'open') { b.opened += x.tx.qty; b.wasted += x.tx.wasted ?? 0 } else if (x.tx.type === 'sell') { b.sold += x.cash; b.soldUnknown += x.cashUnknown; b.soldQty += x.tx.qty; b.realized += x.realized; if (x.realized > 0) b.wins += x.realized; else b.losses -= x.realized }
}
const clean = (b: Balance): Balance => ({ ...b, spent: round(b.spent), sold: round(b.sold), soldUnknown: round(b.soldUnknown), realized: round(b.realized), wins: round(b.wins), losses: round(b.losses), wasted: round(b.wasted) })
const blank = (): Balance => ({ spent: 0, sold: 0, soldUnknown: 0, realized: 0, wins: 0, losses: 0, bought: 0, soldQty: 0, opened: 0, wasted: 0 })

/** Bilan de tous les mouvements, et par année (la plus récente d'abord). */
export function balance(txs: Move[]): { all: Balance; years: [string, Balance][] } {
  const total = blank(), years = new Map<string, Balance>()
  for (const list of groupByAsset(txs).values()) for (const x of ledger(list)) {
    const y = x.tx.date.slice(0, 4)
    if (!years.has(y)) years.set(y, blank())
    add(total, x); add(years.get(y)!, x)
  }
  return { all: clean(total), years: [...years].sort(([a], [b]) => b.localeCompare(a)).map(([y, b]) => [y, clean(b)]) }
}

/** Un achat à 0 € sans précision : cadeau, booster, ou prix oublié ? */
export const isFree = (t: Move) => t.type === 'buy' && !t.priceUnknown && t.unitPrice === 0 && t.fees === 0

/** Résultat global : ce que vaut le stock en plus de son coût, plus ce que les ventes ont rapporté, rapporté au total dépensé. */
export function overall(t: { gain: number; realized: number }, spent: number) {
  const result = round(t.gain + t.realized)
  return { result, ratio: spent ? result / spent : undefined }
}

/**
 * Ventes impossibles : quantité vendue ou ouverte au-delà du stock présent à cette date. Elles ne sont pas comptées dans les gains,
 * il faut donc les empêcher à la saisie et les signaler si elles arrivent par la fusion de deux appareils.
 */
export function shortfall(txs: Move[]): { missing: number; date?: ISODate } {
  let qty = 0, missing = 0, date: ISODate | undefined
  if (!txs.every(enters)) for (const t of [...txs].sort(byDate)) {
    if (enters(t)) { qty += t.qty; continue }
    if (t.qty > qty) { missing += t.qty - qty; date ??= t.date }
    qty = Math.max(0, qty - t.qty)
  }
  return { missing, date }
}

export function groupByAsset<T extends Move>(txs: T[]) {
  const m = new Map<string, T[]>()
  for (const t of txs) (m.get(t.assetId) ?? m.set(t.assetId, []).get(t.assetId)!).push(t)
  return m
}

export function buildPositions(assets: Asset[], txs: Move[], quotes: Map<string, PricedQuote>): Position[] {
  const groups = groupByAsset(txs)
  return assets.flatMap((asset) => {
    const list = groups.get(asset.id)
    if (!list) return []
    const { qty, cost, realized } = replay(list)
    const quote = quotes.get(asset.id)
    const value = quote ? round(quote.price * qty) : cost
    const unknown = ledger(list).at(-1)!.unknown, known = qty - unknown
    const gain = quote ? round(quote.price * known - cost) : 0
    const dates = list.map((t) => t.date).sort()
    return [{
      asset, qty, invested: cost, avgCost: known > 1e-9 ? round(cost / known) : 0, quote, value, realized,
      unknown: round(unknown), gain, gainPct: cost ? gain / cost : 0,
      firstDate: dates[0], lastDate: dates[dates.length - 1], quoted: !!quote, missing: shortfall(list).missing,
    }]
  })
}

export function totals(positions: Position[]) {
  const sum = (f: (p: Position) => number) => round(positions.reduce((s, p) => s + f(p), 0))
  const invested = sum((p) => p.invested), value = sum((p) => p.value), gain = sum((p) => p.gain)
  return {
    invested, value, gain, gainPct: invested ? gain / invested : 0, unknown: sum((p) => p.unknown),
    realized: sum((p) => p.realized), count: sum((p) => p.qty), unquoted: positions.filter((p) => p.qty && !p.quoted).length,
  }
}

/** Montant investi à chaque date de mouvement : reconstitué exactement, même avant l'installation de l'app. */
export function investedSeries(txs: Move[]): { date: ISODate; value: number }[] {
  const change = new Map<ISODate, number>()
  for (const list of groupByAsset(txs).values()) {
    let before = 0
    for (const x of ledger(list)) { change.set(x.tx.date, (change.get(x.tx.date) ?? 0) + x.cost - before); before = x.cost }
  }
  let sum = 0
  return [...change].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, d]) => ({ date, value: round((sum += d)) }))
}
