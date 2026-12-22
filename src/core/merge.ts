import { TABLES, type Dump, type PriceHistory, type Rec, type TableName } from './types.ts'

export function emptyDump(): Dump {
  return { app: 'cardex', version: 1, exportedAt: 0, ...Object.fromEntries(TABLES.map((t) => [t, []])) } as unknown as Dump
}

export function isDump(x: unknown): x is Dump {
  return !!x && typeof x === 'object' && (x as Dump).app === 'cardex' && TABLES.every((t) => {
    const l = (x as Dump)[t]
    return l === undefined || (Array.isArray(l) && l.every((r) => r && typeof r.id === 'string' && typeof r.updatedAt === 'number'))
  })
}

function mergeRec(table: TableName, a: Rec, b: Rec): Rec {
  const [old, recent] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a]
  if (table === 'history' && !recent.deleted) {
    // L'historique s'additionne : chaque appareil a pu relever des jours différents.
    return { ...recent, points: { ...(old as PriceHistory).points, ...(recent as PriceHistory).points } } as PriceHistory
  }
  return recent
}

/** Fusion ligne à ligne : la version la plus récente gagne, les suppressions sont conservées comme des marqueurs. */
export function mergeDumps(a: Dump, b: Dump): Dump {
  const out = emptyDump()
  for (const t of TABLES) {
    const m = new Map<string, Rec>()
    for (const r of [...(a[t] ?? []), ...(b[t] ?? [])] as Rec[]) {
      const cur = m.get(r.id)
      m.set(r.id, cur ? mergeRec(t, cur, r) : r)
    }
    ;(out[t] as Rec[]) = [...m.values()]
  }
  return out
}

/** Empreinte du contenu, sans tenir compte de l'ordre ni de la date d'export. */
export function fingerprint(d: Dump): string {
  let h = 0
  for (const t of TABLES) for (const r of d[t] ?? []) {
    const s = t + r.id + r.updatedAt + (t === 'history' ? Object.keys((r as PriceHistory).points ?? {}).length : '')
    let x = 5381
    for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0
    h = (h + x) | 0
  }
  return String(h)
}
