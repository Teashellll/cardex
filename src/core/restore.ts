import { TABLES, type Dump, type Rec, type TableName } from './types.ts'

export interface RestorePlan {
  writes: Partial<Record<TableName, Rec[]>>
  /** Mouvements qui reviennent, disparaissent ou changent : à montrer avant de confirmer. */
  back: number
  gone: number
  changed: number
}
const counted = (t: TableName) => t === 'transactions' || t === 'openings'
const content = (r: Rec) => { const { updatedAt: _, ...x } = r; return JSON.stringify(Object.entries(x).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) }

/**
 * Revenir exactement à une sauvegarde. Une simple fusion ne suffit pas : une suppression est toujours plus récente que la
 * sauvegarde et l'emporterait. On réécrit donc chaque ligne différente avec la date du jour, et on supprime ce qui n'y était pas.
 * Les autres appareils suivent, puisque ces lignes sont devenues les plus récentes.
 */
export function restorePlan(now: Dump, backup: Dump, at: number): RestorePlan {
  const plan: RestorePlan = { writes: {}, back: 0, gone: 0, changed: 0 }
  for (const t of TABLES) {
    const cur = new Map((now[t] as Rec[]).map((r) => [r.id, r])), saved = new Map((backup[t] as Rec[]).map((r) => [r.id, r])), out: Rec[] = []
    // Toujours plus récent que l'existant, même si l'horloge d'un autre appareil avance.
    const stamp = (r: Rec): Rec => ({ ...r, updatedAt: Math.max(at, (cur.get(r.id)?.updatedAt ?? 0) + 1) })
    for (const r of saved.values()) {
      const c = cur.get(r.id)
      if (c && content(c) === content(r)) continue
      if (!c && r.deleted) continue
      out.push(stamp(r))
      if (counted(t)) { if (r.deleted) { if (!c?.deleted) plan.gone++ } else if (!c || c.deleted) plan.back++; else plan.changed++ }
    }
    for (const c of cur.values()) if (!saved.has(c.id) && !c.deleted) { out.push(stamp({ ...c, deleted: true })); if (counted(t)) plan.gone++ }
    if (out.length) plan.writes[t] = out
  }
  return plan
}
