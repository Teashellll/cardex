import type { ISODate, PriceHistory, Snapshot, Transaction } from './types.ts'
import { groupByAsset, ledger, round } from './portfolio.ts'

/** État du portefeuille à la fin d'une journée. */
export interface DayState {
  date: ISODate
  value: number
  invested: number
  /** Gain latent, sans les pièces au prix payé inconnu. */
  gain: number
  /** Gains déjà encaissés depuis le début, ventes à perte déduites. */
  realized: number
}

/**
 * Recalcule le portefeuille à plusieurs dates, à partir des mouvements et de l'historique des cotes.
 * Un achat ajouté après coup avec une date passée est donc compté des deux côtés, valeur et investi.
 * Avant la première cote connue d'une fiche, sa valeur est son prix payé : aucun gain ni perte n'est supposé.
 */
export function timeline(txs: Transaction[], history: PriceHistory[], dates: ISODate[]): DayState[] {
  const days = [...new Set(dates)].sort().map((date): DayState => ({ date, value: 0, invested: 0, gain: 0, realized: 0 }))
  const byId = new Map(history.map((h) => [h.id, h]))
  for (const [id, list] of groupByAsset(txs)) {
    const steps = ledger(list), points = Object.entries(byId.get(id)?.points ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))
    let s = 0, p = 0, realized = 0
    for (const d of days) {
      while (s < steps.length && steps[s].tx.date <= d.date) realized += steps[s++].realized
      while (p < points.length && points[p][0] <= d.date) p++
      const now = s ? steps[s - 1] : undefined
      d.realized += realized
      if (!now?.qty) continue
      d.invested += now.cost
      d.value += p ? points[p - 1][1] * now.qty : now.cost
      if (p) d.gain += points[p - 1][1] * (now.qty - now.unknown) - now.cost
    }
  }
  return days.map((d) => ({ date: d.date, value: round(d.value), invested: round(d.invested), gain: round(d.gain), realized: round(d.realized) }))
}

export interface PeriodResult {
  /** Gain ou perte sur la période : évolution du stock plus ventes. */
  gain: number
  /** Défini quand le suivi des cotes a commencé après le début demandé : le calcul part de ce jour-là. */
  since?: ISODate
}

/** Résultat depuis `from`. undefined si rien ne permet de le calculer. */
export function periodResult(now: { gain: number; realized: number }, txs: Transaction[], history: PriceHistory[], snapshots: Snapshot[], from: ISODate, today: ISODate): PeriodResult | undefined {
  const total = now.gain + now.realized
  if (!txs.length) return undefined
  if (!txs.some((t) => t.date < from)) return { gain: round(total) } // tout a commencé pendant la période
  const followed = snapshots.map((s) => s.id).sort()[0]
  if (!followed || followed >= today) return undefined
  const base = followed > from ? followed : from
  const [b] = timeline(txs, history, [base])
  return { gain: round(total - (b.gain + b.realized)), ...(followed > from ? { since: followed } : {}) }
}
