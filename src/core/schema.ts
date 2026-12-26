import { TABLES, VERSION, type Asset, type Dump, type MarketLinkRec, type Opening, type Quote, type Rec, type Valuation } from './types.ts'
import { emptyDump } from './merge.ts'

/** Lecture des fichiers Cardex : reconnaître, refuser ce qui est trop récent, convertir ce qui est ancien. */
export class NotCardexError extends Error {}
export class TooNewError extends Error {
  constructor() { super('Ces données viennent d’une version plus récente de Cardex. Recharge la page deux fois pour mettre l’app à jour.') }
}

type Raw = Record<string, unknown>
const isRec = (r: unknown): r is Rec => !!r && typeof r === 'object' && typeof (r as Rec).id === 'string' && Number.isFinite((r as Rec).updatedAt)

/** Contrôle la forme générale puis convertit. Lève une erreur claire au lieu de deviner. */
export function readDump(x: unknown): Dump {
  const d = x as Raw
  if (!x || typeof x !== 'object' || d.app !== 'cardex' || typeof d.version !== 'number') throw new NotCardexError('Ce fichier n’est pas une sauvegarde Cardex.')
  if (d.version > VERSION) throw new TooNewError()
  for (const [k, v] of Object.entries(d)) if (Array.isArray(v) && !v.every(isRec)) throw new NotCardexError(`Le fichier est abîmé (partie « ${k} »).`)
  for (const t of TABLES) if (d[t] !== undefined && !Array.isArray(d[t])) throw new NotCardexError(`Le fichier est abîmé (partie « ${t} »).`)
  return migrate({ ...emptyDump(), ...d } as Dump).dump
}

/**
 * Format 1 → 2 : les prix notés et les liens Cardmarket quittent les tables automatiques.
 * Ils gardent leur date de modification, donc la conversion donne le même résultat sur chaque appareil et peut être rejouée.
 */
export function migrate(d: Dump): { dump: Dump; changed: boolean } {
  const valuations: Valuation[] = [], links: MarketLinkRec[] = []
  const quotes = d.quotes.map((q): Quote => {
    if (q.source !== 'manual' || q.deleted) return q
    valuations.push({ id: q.id, updatedAt: q.updatedAt, price: q.price, at: q.fetchedAt })
    return { ...q, deleted: true }
  })
  const assets = d.assets.map((a): Asset => {
    const { marketLink, ...rest } = a as Asset & { marketLink?: string }
    if (marketLink === undefined) return a
    links.push({ id: a.id, updatedAt: a.updatedAt, url: marketLink })
    return rest
  })
  const changed = valuations.length + links.length > 0
  const add = <T extends Rec>(cur: T[], extra: T[]) => { const ids = new Set(cur.map((r) => r.id)); return [...cur, ...extra.filter((r) => !ids.has(r.id))] }
  return { changed, dump: changed ? { ...d, version: VERSION, quotes, assets, valuations: add(d.valuations ?? [], valuations), links: add(d.links ?? [], links) } : { ...d, version: VERSION } }
}

const amount = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0
const text = (s: unknown) => typeof s === 'string' && s.length > 0

/** Contrôle ligne à ligne avant un import ou une restauration. Renvoie les problèmes, en clair. */
export function problems(d: Dump): string[] {
  const out: string[] = []
  const bad = (n: number, what: string) => { if (n) out.push(`${n} ${what}`) }
  bad(d.transactions.filter((t) => !t.deleted && !(text(t.assetId) && (t.type === 'buy' || t.type === 'sell') && Number.isInteger(t.qty) && t.qty > 0 && amount(t.unitPrice) && amount(t.fees) && /^\d{4}-\d\d-\d\d$/.test(t.date))).length, 'mouvement(s) illisible(s)')
  bad(d.assets.filter((a) => !a.deleted && !(text(a.name) && (a.kind === 'card' || a.kind === 'item'))).length, 'fiche(s) illisible(s)')
  bad([...d.quotes, ...d.valuations].filter((q) => !q.deleted && !amount(q.price)).length, 'prix illisible(s)')
  const known = new Set(d.assets.map((a) => a.id))
  bad(d.transactions.filter((t) => !t.deleted && !known.has(t.assetId)).length, 'mouvement(s) sans fiche')
  const pulled = (c: Opening['contents'][number]) => !!c && text(c.assetId) && Number.isInteger(c.qty) && c.qty > 0 && (c.value == null || amount(c.value))
  bad(d.openings.filter((o) => !o.deleted && !(text(o.assetId) && Number.isInteger(o.qty) && o.qty > 0 && /^\d{4}-\d\d-\d\d$/.test(o.date) && Array.isArray(o.contents) && o.contents.every(pulled))).length, 'ouverture(s) illisible(s)')
  return out
}
