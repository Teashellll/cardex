import type { AlertEvent, AlertRule, Asset, ISODate, PriceHistory } from './types.ts'
import { referencePrice } from './quotes.ts'
import { signal, type PricedQuote } from './valuation.ts'
import { money, percent } from './format.ts'

export interface AlertContext {
  now: ISODate
  at: number
  assets: Map<string, Asset>
  /** Assets concernés par les règles « tout le stock ». */
  held: string[]
  quotes: Map<string, PricedQuote>
  history: Map<string, PriceHistory>
  avgCost: Map<string, number>
}

const WINDOW_LABEL = { 1: 'en 1 jour', 7: 'en 7 jours', 30: 'en 30 jours', cost: 'par rapport à ton prix moyen' } as const
export const windowLabel = (w: AlertRule['window']) => WINDOW_LABEL[w]

export function describeRule(r: AlertRule, name?: string): string {
  const who = r.target === 'all' ? 'Tout le stock' : name ?? 'Carte supprimée'
  const v = r.kind === 'above' || r.kind === 'below' ? money(r.threshold) : `${r.threshold} %`
  const what = {
    above: `cote au-dessus de ${v}`, below: `cote en dessous de ${v}`,
    rise: `hausse d'au moins ${v} ${windowLabel(r.window)}`, drop: `baisse d'au moins ${v} ${windowLabel(r.window)}`,
    move: `variation d'au moins ${v} ${windowLabel(r.window)}`,
  }[r.kind]
  return `${who} : ${what}`
}

function check(rule: AlertRule, id: string, ctx: AlertContext): { hit: boolean; change?: number } | undefined {
  const s = signal(ctx.quotes.get(id), ctx.history.get(id))
  if (!s) return undefined
  const { quote: q, history } = s
  if (rule.target === 'all' && q.price < (rule.minPrice ?? 0)) return { hit: false }
  if (rule.kind === 'above') return { hit: q.price >= rule.threshold }
  if (rule.kind === 'below') return { hit: q.price <= rule.threshold }
  const ref = rule.window === 'cost' ? ctx.avgCost.get(id) : referencePrice(rule.window, ctx.now, q, history)
  if (!ref) return undefined
  const change = (q.price - ref) / ref
  const t = rule.threshold / 100 - 1e-9
  return { hit: (rule.kind !== 'drop' && change >= t) || (rule.kind !== 'rise' && change <= -t), change }
}

/** Évalue toutes les règles. Une alerte part au franchissement, puis se réarme quand la condition n'est plus vraie. */
export function evaluateAlerts(rules: AlertRule[], ctx: AlertContext): { rules: AlertRule[]; events: AlertEvent[] } {
  const changed: AlertRule[] = [], events: AlertEvent[] = []
  for (const rule of rules) {
    if (!rule.enabled) continue
    const fired = { ...rule.fired }
    let dirty = false
    for (const id of rule.target === 'all' ? ctx.held : [rule.target]) {
      const r = check(rule, id, ctx)
      if (!r) continue
      if (!r.hit) {
        if (fired[id]) { delete fired[id]; dirty = true }
        continue
      }
      if (fired[id]) continue
      fired[id] = ctx.now
      dirty = true
      const a = ctx.assets.get(id), mine = ctx.quotes.get(id)!, q = mine.market ?? mine
      const up = rule.kind === 'above' || (r.change ?? -1) > 0
      events.push({
        // Identifiant déterministe : le téléphone et l'ordinateur ne créent pas deux fois la même alerte.
        id: `${rule.id}:${id}:${ctx.now}`, updatedAt: ctx.at, at: ctx.at, ruleId: rule.id, assetId: id, up, read: false,
        title: `${a?.name ?? 'Carte'} ${r.change != null ? percent(r.change) : up ? 'dépasse ton seuil' : 'passe sous ton seuil'}`,
        body: (r.change != null
          ? `Cote à ${money(q.price)}, ${up ? 'en hausse' : 'en baisse'} ${windowLabel(rule.window)}.`
          : `Cote à ${money(q.price)}, seuil fixé à ${money(rule.threshold)}.`) + (mine.market ? ` Ta valeur notée : ${money(mine.price)}.` : ''),
      })
    }
    if (dirty) changed.push({ ...rule, fired, updatedAt: ctx.at })
  }
  return { rules: changed, events }
}
