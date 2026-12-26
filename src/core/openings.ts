import type { Opening, Transaction } from './types.ts'
import { groupByAsset, ledger, round, type Move } from './portfolio.ts'
import type { PricedQuote } from './valuation.ts'

/** À une même date, un display s'ouvre avant les boosters qu'il contient. */
function inOrder(openings: Opening[]): Opening[] {
  const left = [...openings].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id)), out: Opening[] = []
  while (left.length) {
    const day = left.filter((o) => o.date === left[0].date)
    const next = day.find((o) => !day.some((p) => p !== o && p.contents.some((c) => c.assetId === o.assetId))) ?? day[0]
    left.splice(left.indexOf(next), 1)
    out.push(next)
  }
  return out
}

/**
 * Traduit les ouvertures en mouvements, à côté des achats et des ventes : le produit sort du stock, et ce qu'il a coûté passe
 * aux cartes obtenues, selon leur valeur estimée ce jour-là. Aucun argent ne bouge : le total dépensé reste exact.
 * Sans carte notée, le coût est perdu : c'est ce qui s'est passé.
 */
export function movements(txs: Transaction[], openings: Opening[] = []): Move[] {
  if (!openings.length) return txs
  const groups: Map<string, Move[]> = groupByAsset<Move>(txs)
  const add = (m: Move) => { const l = groups.get(m.assetId); if (l) l.push(m); else groups.set(m.assetId, [m]) }
  for (const o of inOrder(openings)) {
    const open: Move = { id: o.id, updatedAt: o.updatedAt, assetId: o.assetId, type: 'open', qty: o.qty, unitPrice: 0, fees: 0, date: o.date, note: o.note, openingId: o.id }
    const step = ledger([...(groups.get(o.assetId) ?? []), open]).find((s) => s.tx === open)!
    const kept = o.contents.filter((c) => c.qty > 0)
    if (!kept.length) open.wasted = step.out
    add(open)
    const weights = kept.map((c) => Math.max(0, c.value ?? 0) * c.qty), sum = weights.reduce((a, b) => a + b, 0), pieces = kept.reduce((s, c) => s + c.qty, 0)
    kept.forEach((c, i) => add({
      id: `${o.id}#${i}`, updatedAt: o.updatedAt, assetId: c.assetId, type: 'pull', qty: c.qty, unitPrice: 0, fees: 0, date: o.date, condition: c.condition, lang: c.lang, openingId: o.id, from: o.assetId,
      cost: step.out * (sum ? weights[i] / sum : c.qty / pieces), blind: step.outBlind,
    }))
  }
  return [...groups.values()].flat()
}

export interface OpeningReport {
  /** Ce qu'avait coûté le produit ouvert, part connue. */
  cost: number
  /** Vrai si le prix payé du produit est inconnu, en tout ou partie : aucun résultat n'est calculé. */
  unknown: boolean
  pieces: number
  /** Valeur des cartes obtenues, le jour de l'ouverture puis aujourd'hui. Une carte vendue depuis est comptée à sa cote. */
  then: number
  now: number
  unquoted: number
  result?: number
  /** Part des items sortis, comme les boosters d'un display : leur coût et leur valeur. */
  innerCost: number
  innerNow: number
}
/** Rentabilité d'une ouverture : ce que valent les cartes obtenues, comparé à ce qu'a coûté le produit. */
export function openingReport(o: Opening, moves: Move[], quotes: Map<string, PricedQuote>, isItem: (assetId: string) => boolean = () => false): OpeningReport {
  const mine = moves.filter((m) => m.openingId === o.id), pulls = mine.filter((m) => m.type === 'pull')
  const cost = round(mine.reduce((s, m) => s + (m.cost ?? 0) + (m.wasted ?? 0), 0)), unknown = pulls.some((m) => (m.blind ?? 0) > 0)
  let then = 0, now = 0, unquoted = 0, innerCost = 0, innerNow = 0
  for (const [i, c] of o.contents.filter((x) => x.qty > 0).entries()) {
    const q = quotes.get(c.assetId), share = pulls.find((m) => m.id === `${o.id}#${i}`)?.cost ?? 0
    // Sans cote ni valeur saisie, la pièce vaut ce qu'elle a coûté : ni gain ni perte supposés, comme partout ailleurs.
    const before = c.value != null ? c.value * c.qty : share, today = q ? q.price * c.qty : before
    then += before; now += today
    if (!q && c.value == null) unquoted += c.qty
    if (isItem(c.assetId)) { innerCost += share; innerNow += today }
  }
  return { cost, unknown, pieces: o.contents.reduce((s, c) => s + c.qty, 0), then: round(then), now: round(now), unquoted, result: unknown ? undefined : round(now - cost), innerCost: round(innerCost), innerNow: round(innerNow) }
}

/**
 * Bilan de toutes les ouvertures. Un display dont on a sorti des boosters ne compte pas ici pour ces boosters :
 * ils seront comptés quand ils seront ouverts, sinon leur coût apparaîtrait deux fois.
 */
export function openingsTotal(reports: OpeningReport[]) {
  const known = reports.filter((r) => r.result != null && (r.innerCost < r.cost || !r.pieces)), sum = (f: (r: OpeningReport) => number) => round(known.reduce((s, r) => s + f(r), 0))
  return { count: known.length, cost: sum((r) => r.cost - r.innerCost), now: sum((r) => r.now - r.innerNow), won: known.filter((r) => r.result! > 0).length }
}
