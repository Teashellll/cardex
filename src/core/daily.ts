import type { AlertEvent, AlertRule, Dump, ISODate, PriceHistory, Quote, Snapshot } from './types.ts'
import { buildPositions, totals } from './portfolio.ts'
import { compactPoints, kindOf } from './quotes.ts'
import { evaluateAlerts } from './alerts.ts'

const alive = <T extends { deleted?: boolean }>(l: T[]) => l.filter((r) => !r.deleted)
const index = <T extends { id: string; deleted?: boolean }>(l: T[]) => new Map(alive(l).map((r) => [r.id, r]))

export interface DailyResult {
  quotes: Quote[]
  history: PriceHistory[]
  snapshots: Snapshot[]
  alertRules: AlertRule[]
  alertEvents: AlertEvent[]
}

/**
 * Le cycle de cote, sans effet de bord : enregistre les nouvelles cotes, complète l'historique,
 * photographie le portefeuille et évalue les alertes. Utilisé à l'identique par l'app et par le veilleur.
 */
export function runDaily(d: Pick<Dump, 'assets' | 'transactions' | 'quotes' | 'history' | 'alertRules'>, fresh: Quote[], now: ISODate, at: number): DailyResult {
  const quotes = index(d.quotes), history = index(d.history)
  const changedHistory: PriceHistory[] = []
  for (const q of fresh) {
    const before = quotes.get(q.id), old = history.get(q.id)
    const since = before && kindOf(before) !== kindOf(q) ? now : old?.since
    quotes.set(q.id, q)
    const h: PriceHistory = { id: q.id, updatedAt: at, points: compactPoints({ ...old?.points, [now]: q.price }, now), ...(since ? { since } : {}) }
    history.set(q.id, h)
    changedHistory.push(h)
  }
  const assets = alive(d.assets)
  const positions = buildPositions(assets, alive(d.transactions), quotes)
  const held = positions.filter((p) => p.qty > 0)
  const t = totals(positions)
  const alerts = evaluateAlerts(alive(d.alertRules), {
    now, at, quotes, history,
    assets: new Map(assets.map((a) => [a.id, a])),
    held: held.map((p) => p.asset.id),
    avgCost: new Map(held.map((p) => [p.asset.id, p.avgCost])),
  })
  return {
    quotes: fresh, history: changedHistory,
    snapshots: held.length ? [{ id: now, updatedAt: at, value: t.value, invested: t.invested }] : [],
    alertRules: alerts.rules, alertEvents: alerts.events,
  }
}

/** Assets dont il faut suivre la cote : ce que l'on possède et ce que visent les alertes. */
export function assetsToQuote(d: Pick<Dump, 'assets' | 'transactions' | 'quotes' | 'alertRules'>) {
  const quotes = index(d.quotes)
  const wanted = new Set(buildPositions(alive(d.assets), alive(d.transactions), quotes).filter((p) => p.qty > 0).map((p) => p.asset.id))
  for (const r of alive(d.alertRules)) if (r.enabled && r.target !== 'all') wanted.add(r.target)
  return alive(d.assets).filter((a) => wanted.has(a.id) && !a.grade && quotes.get(a.id)?.source !== 'manual' && (a.cardId || a.marketId))
}
