import type { AlertEvent, AlertRule, Dump, ISODate, PriceHistory, Quote, Snapshot, Valuation } from './types.ts'
import { buildPositions, totals } from './portfolio.ts'
import { movements } from './openings.ts'
import { compactPoints, sameSeries } from './quotes.ts'
import { effectiveQuote, effectiveQuotes } from './valuation.ts'
import { evaluateAlerts } from './alerts.ts'

const alive = <T extends { deleted?: boolean }>(l: T[]) => l.filter((r) => !r.deleted)
const index = <T extends { id: string; deleted?: boolean }>(l: T[]) => new Map(alive(l).map((r) => [r.id, r]))

export interface DailyResult {
  quotes: Quote[]
  valuations: Valuation[]
  history: PriceHistory[]
  snapshots: Snapshot[]
  alertRules: AlertRule[]
  alertEvents: AlertEvent[]
}

/**
 * Le cycle de cote, sans effet de bord : enregistre les nouvelles cotes, complète l'historique,
 * photographie le portefeuille et évalue les alertes. Utilisé à l'identique par l'app et par le veilleur.
 */
export function runDaily(d: Pick<Dump, 'assets' | 'transactions' | 'quotes' | 'history' | 'alertRules' | 'valuations'> & Partial<Pick<Dump, 'openings'>>, fresh: Quote[], now: ISODate, at: number, noted: Valuation[] = []): DailyResult {
  const autos = index(d.quotes), manuals = index(d.valuations), history = index(d.history)
  const price = (id: string) => effectiveQuote(autos.get(id), manuals.get(id))
  const changedHistory: PriceHistory[] = []
  const newQuote = new Map(fresh.map((q) => [q.id, q])), newManual = new Map(noted.map((v) => [v.id, v]))
  for (const id of new Set([...newQuote.keys(), ...newManual.keys()])) {
    const before = price(id), old = history.get(id)
    if (newQuote.has(id)) autos.set(id, newQuote.get(id)!)
    if (newManual.has(id)) manuals.set(id, newManual.get(id)!)
    const q = price(id)
    // Le prix noté reste la valeur : la tendance qui continue d'arriver derrière ne touche pas à sa courbe.
    if (!q || (q.source === 'manual' && !newManual.has(id))) continue
    const since = before && !sameSeries(before, q) ? now : old?.since
    const h: PriceHistory = { id: q.id, updatedAt: at, points: compactPoints({ ...old?.points, [now]: q.price }, now), ...(since ? { since } : {}) }
    history.set(q.id, h)
    changedHistory.push(h)
  }
  const quotes = effectiveQuotes([...autos.values()], [...manuals.values()])
  const assets = alive(d.assets)
  const positions = buildPositions(assets, movements(alive(d.transactions), alive(d.openings ?? [])), quotes)
  const held = positions.filter((p) => p.qty > 0)
  const t = totals(positions)
  const alerts = evaluateAlerts(alive(d.alertRules), {
    now, at, quotes, history,
    assets: new Map(assets.map((a) => [a.id, a])),
    held: held.map((p) => p.asset.id),
    avgCost: new Map(held.map((p) => [p.asset.id, p.avgCost])),
  })
  return {
    quotes: fresh, valuations: noted, history: changedHistory,
    snapshots: held.length ? [{ id: now, updatedAt: at, value: t.value, invested: t.invested }] : [],
    alertRules: alerts.rules, alertEvents: alerts.events,
  }
}

/** Assets dont il faut suivre la cote : ce que l'on possède et ce que visent les alertes, y compris quand un prix est noté à la main. */
export function assetsToQuote(d: Pick<Dump, 'assets' | 'transactions' | 'alertRules'> & Partial<Pick<Dump, 'openings'>>) {
  const wanted = new Set(buildPositions(alive(d.assets), movements(alive(d.transactions), alive(d.openings ?? [])), new Map()).filter((p) => p.qty > 0).map((p) => p.asset.id))
  for (const r of alive(d.alertRules)) if (r.enabled && r.target !== 'all') wanted.add(r.target)
  return alive(d.assets).filter((a) => wanted.has(a.id) && !a.grade && (a.cardId || a.marketId))
}
