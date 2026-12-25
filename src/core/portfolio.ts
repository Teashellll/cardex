import type { Asset, ISODate, Quote, Transaction } from './types.ts'

export interface Position {
  asset: Asset
  qty: number
  /** Prix de revient unitaire (frais inclus), méthode du coût moyen pondéré. */
  avgCost: number
  invested: number
  quote?: Quote
  /** Valeur actuelle ; sans cote, on retient le prix payé pour ne pas inventer de perte. */
  value: number
  gain: number
  gainPct: number
  realized: number
  firstDate: ISODate
  lastDate: ISODate
  quoted: boolean
  /** Exemplaires vendus sans achat correspondant à cette date. */
  missing: number
}

const round = (n: number) => Math.round(n * 1e6) / 1e6
/** À date égale les achats passent avant les ventes, puis ordre de saisie. */
export const byDate = (a: Transaction, b: Transaction) =>
  a.date.localeCompare(b.date) || (a.type === b.type ? 0 : a.type === 'buy' ? -1 : 1) || a.id.localeCompare(b.id)

/** Rejoue les mouvements d'un asset. Le coût moyen ne change pas à la vente. */
export function replay(txs: Transaction[], until?: ISODate) {
  let qty = 0, cost = 0, realized = 0
  for (const t of [...txs].sort(byDate)) {
    if (until && t.date > until) break
    if (t.type === 'buy') {
      qty += t.qty
      cost += t.qty * t.unitPrice + t.fees
    } else {
      const sold = Math.min(t.qty, qty)
      const avg = qty ? cost / qty : 0
      realized += sold * t.unitPrice - t.fees - sold * avg
      cost -= sold * avg
      qty -= sold
    }
  }
  return { qty, cost: round(qty ? cost : 0), realized: round(realized) }
}

/**
 * Ventes impossibles : quantité vendue au-delà du stock présent à cette date. Elles ne sont pas comptées dans les gains,
 * il faut donc les empêcher à la saisie et les signaler si elles arrivent par la fusion de deux appareils.
 */
export function shortfall(txs: Transaction[]): { missing: number; date?: ISODate } {
  let qty = 0, missing = 0, date: ISODate | undefined
  if (txs.some((t) => t.type === 'sell')) for (const t of [...txs].sort(byDate)) {
    if (t.type === 'buy') { qty += t.qty; continue }
    if (t.qty > qty) { missing += t.qty - qty; date ??= t.date }
    qty = Math.max(0, qty - t.qty)
  }
  return { missing, date }
}

export function groupByAsset(txs: Transaction[]) {
  const m = new Map<string, Transaction[]>()
  for (const t of txs) (m.get(t.assetId) ?? m.set(t.assetId, []).get(t.assetId)!).push(t)
  return m
}

export function buildPositions(assets: Asset[], txs: Transaction[], quotes: Map<string, Quote>): Position[] {
  const groups = groupByAsset(txs)
  return assets.flatMap((asset) => {
    const list = groups.get(asset.id)
    if (!list) return []
    const { qty, cost, realized } = replay(list)
    const quote = quotes.get(asset.id)
    const value = quote ? round(quote.price * qty) : cost
    const dates = list.map((t) => t.date).sort()
    return [{
      asset, qty, invested: cost, avgCost: qty ? round(cost / qty) : 0, quote, value, realized,
      gain: round(value - cost), gainPct: cost ? (value - cost) / cost : 0,
      firstDate: dates[0], lastDate: dates[dates.length - 1], quoted: !!quote, missing: shortfall(list).missing,
    }]
  })
}

export function totals(positions: Position[]) {
  const sum = (f: (p: Position) => number) => round(positions.reduce((s, p) => s + f(p), 0))
  const invested = sum((p) => p.invested), value = sum((p) => p.value)
  return {
    invested, value, gain: round(value - invested), gainPct: invested ? (value - invested) / invested : 0,
    realized: sum((p) => p.realized), count: sum((p) => p.qty), unquoted: positions.filter((p) => p.qty && !p.quoted).length,
  }
}

/** Montant investi à chaque date de mouvement : reconstitué exactement, même avant l'installation de l'app. */
export function investedSeries(txs: Transaction[]): { date: ISODate; value: number }[] {
  const groups = [...groupByAsset(txs).values()]
  return [...new Set(txs.map((t) => t.date))].sort().map((date) => ({
    date, value: round(groups.reduce((s, g) => s + replay(g, date).cost, 0)),
  }))
}
