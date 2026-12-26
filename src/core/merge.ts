import { TABLES, VERSION, type Dump, type PriceHistory, type Rec } from './types.ts'

export function emptyDump(): Dump {
  return { app: 'cardex', version: VERSION, exportedAt: 0, ...Object.fromEntries(TABLES.map((t) => [t, []])) } as unknown as Dump
}

/** Toutes les tables d'un fichier, y compris celles d'une version plus récente que cette app ne connaît pas. */
const tablesOf = (d: Dump) => Object.keys(d).filter((k) => Array.isArray((d as unknown as Record<string, unknown>)[k]))
const rows = (d: Dump, t: string) => ((d as unknown as Record<string, Rec[] | undefined>)[t] ?? [])

/** Tables saisies par la personne : à date strictement égale, on compare le contenu pour que tous les appareils choisissent la même ligne. */
const TYPED = new Set(['assets', 'transactions', 'valuations', 'links', 'alertRules', 'wishes', 'prefs', 'openings'])

/** Fusionne deux versions d'une même ligne. Renvoie `mine` tel quel quand l'autre n'apporte rien. */
export function mergeRec(table: string, mine: Rec, other: Rec): Rec {
  let win = other.updatedAt > mine.updatedAt ? other : mine
  if (mine.updatedAt === other.updatedAt && TYPED.has(table)) {
    if (!!mine.deleted !== !!other.deleted) win = mine.deleted ? mine : other
    else if (JSON.stringify(other) > JSON.stringify(mine)) win = other
  }
  if (table === 'history' && !win.deleted) {
    // L'historique s'additionne : chaque appareil a pu relever des jours différents.
    const lose = win === mine ? other : mine
    const a = (win as PriceHistory).points ?? {}, b = (lose as PriceHistory).points ?? {}
    if (Object.keys(b).some((d) => !(d in a))) return { ...win, points: { ...b, ...a } } as PriceHistory
  }
  return win
}

/** Fusion ligne à ligne : la version la plus récente gagne, les suppressions restent comme marqueurs, l'inconnu est conservé. */
export function mergeDumps(a: Dump, b: Dump): Dump {
  const out = emptyDump()
  for (const t of new Set([...TABLES, ...tablesOf(a), ...tablesOf(b)])) {
    const m = new Map<string, Rec>()
    for (const r of [...rows(a, t), ...rows(b, t)]) {
      const cur = m.get(r.id)
      m.set(r.id, cur ? mergeRec(t, cur, r) : r)
    }
    ;(out as unknown as Record<string, Rec[]>)[t] = [...m.values()]
  }
  return out
}

/** Empreinte du contenu, sans tenir compte de l'ordre ni de la date d'export. Sert à éviter un envoi inutile. */
export function fingerprint(d: Dump): string {
  let h = 0
  for (const t of tablesOf(d)) for (const r of rows(d, t)) {
    const s = t + r.id + r.updatedAt + (t === 'history' ? Object.keys((r as PriceHistory).points ?? {}).length : TYPED.has(t) ? JSON.stringify(r) : '')
    let x = 5381
    for (let i = 0; i < s.length; i++) x = ((x << 5) + x + s.charCodeAt(i)) | 0
    h = (h + x) | 0
  }
  return String(h)
}
