import { normalize } from './format.ts'

export interface ScanRead {
  number?: string // « 199 », « TG12 »
  total?: string // « 165 », « TG30 »
  promo?: string // « SWSH123 », ou « 122 » seul pour les promos récentes, sans total imprimé
  /** Nombre de lectures concordantes. */
  votes?: number
}

const digits = (s: string) => s.replace(/[OoQD]/g, '0').replace(/[Il|!]/g, '1').replace(/S/g, '5').replace(/B/g, '8')

/** Extrait le numéro de collection d'un texte lu par OCR. */
export function parseCollectorNumber(text: string): ScanRead | undefined {
  const t = text.replace(/[\u2044\u2215\\]/g, '/')
  const sub = t.match(/\b(TG|GG|SV|RC|H)\s?(\d{1,3})\s*\/\s*(TG|GG|SV|RC|H)\s?(\d{1,3})/i)
  if (sub) return { number: sub[1].toUpperCase() + sub[2], total: sub[3].toUpperCase() + sub[4] }
  for (const m of t.matchAll(/([0-9OoQDIl|!SB]{1,3})\s*\/\s*([0-9OoQDIl|!SB]{2,3})(?![0-9])/g)) {
    const n = digits(m[1]), d = digits(m[2])
    if (/^\d+$/.test(n) && /^\d+$/.test(d) && Number(n) > 0 && Number(d) >= 9) return { number: String(Number(n)), total: String(Number(d)) }
  }
  const promo = t.match(/\b(SWSH|SM|XY|BW|DP|HGSS)\s?(\d{2,3})\b/)
  return promo ? { promo: promo[1] + promo[2] } : undefined
}

/** Lit une ligne isolée, qui ne contient que des chiffres et une barre. La barre est parfois prise pour un 1 ou un 7. */
export function parseDigits(line: string): { number: string; total: string; weight: number } | undefined {
  const t = line.replace(/\s+/g, '')
  const m = t.match(/(?<!\d)(\d{1,3})\/(\d{2,3})(?!\d)/), g = m ? undefined : t.match(/^(\d{3})[17](\d{3})$/), r = m ?? g
  return r && Number(r[1]) > 0 ? { number: String(Number(r[1])), total: String(Number(r[2])), weight: m ? 1 : 0.6 } : undefined
}

/** Confronte plusieurs lectures de la même carte : on ne s'arrête que lorsque deux concordent. */
export class Ballot {
  private seen = new Map<string, { number: string; total: string; votes: number }>()
  private alone = new Map<string, number>()
  private known: (total: string) => boolean
  /** `known` : ce total existe-t-il dans une extension ? Une lecture impossible n'est pas comptée. */
  constructor(known: (total: string) => boolean) { this.known = known }
  /** `promo` : la ligne vient de l'endroit où les promos récentes impriment leur numéro seul. */
  add(line: string, promo = false): ScanRead | undefined {
    const r = parseDigits(line)
    if (!r) { const t = line.replace(/\s+/g, ''); if (promo && /^\d{3}$/.test(t)) this.alone.set(t, (this.alone.get(t) ?? 0) + 1); return undefined }
    if (!this.known(r.total)) return undefined
    const id = `${r.number}/${r.total}`, v = this.seen.get(id) ?? { number: r.number, total: r.total, votes: 0 }
    v.votes += r.weight
    this.seen.set(id, v)
    return v.votes >= 2 && r.number.length + r.total.length >= 5 ? { ...v } : undefined
  }
  result(): ScanRead | undefined {
    const l = [...this.seen.values()].map((v) => ({ ...v }))
    // « 9/181 » est une lecture tronquée de « 159/181 » si les deux ont été vues.
    for (const a of l) if (l.some((b) => b !== a && b.total === a.total && b.number.length > a.number.length && b.number.endsWith(a.number))) a.votes -= 1
    const best = l.sort((a, b) => b.votes - a.votes || b.number.length - a.number.length)[0]
    if (best) return best
    const p = [...this.alone].sort((a, b) => b[1] - a[1])[0]
    return p && p[1] >= 2 ? { promo: p[0], votes: p[1] } : undefined
  }
}

/** Une carte possible : `near` si son numéro diffère d'un seul chiffre de ce qui a été lu. */
export interface Candidate<C> { card: C; name: string; near?: boolean }
export interface Verdict<C> { hits: { card: C; score: number }[]; /** Peut être ajoutée sans demander. */ sure: boolean; /** Le nom suffit : inutile de le relire autrement. */ settled: boolean }

/**
 * Croise le numéro et le nom. Seuils mesurés sur de vraies images de cartes : au-dessous, on montre la carte mais on demande.
 * Un nom très bien lu corrige un numéro faux d'un chiffre (223 au lieu de 224).
 */
export function judge<C>(read: ScanRead, list: Candidate<C>[], texts: string[]): Verdict<C> {
  // « Évolution de : Sepiatop » est imprimé près du nom : c'est une autre carte, souvent au numéro juste avant.
  const clean = texts.map((t) => t.replace(/volution\s*de\s*:?\s*\S+(\s+de\s+\S+)?/gi, ' '))
  const rank = (l: Candidate<C>[]) => l.map((c) => ({ card: c.card, score: Math.max(0, ...clean.map((t) => nameScore(t, c.name))) })).sort((a, b) => b.score - a.score)
  const exact = rank(list.filter((c) => !c.near)), near = rank(list.filter((c) => c.near))
  const [a, b] = exact, n = near[0]
  if (n && n.score >= 0.8 && (a?.score ?? 0) < 0.5) return { hits: [n, ...exact], sure: (read.votes ?? 0) < 2 && n.score >= 0.85 && (near[1]?.score ?? 0) < 0.6, settled: true }
  if (!a) return { hits: [], sure: false, settled: false }
  const named = a.score >= 0.5 && a.score - (b?.score ?? 0) >= 0.2
  // Un numéro de promo seul est un indice trop mince : le nom doit suivre.
  if (read.promo && !/^[A-Z]/.test(read.promo)) return { hits: a.score >= 0.5 ? exact : [], sure: named, settled: named }
  return { hits: exact, sure: named || (exact.length === 1 && !!read.total && (read.votes ?? 0) >= 2), settled: named }
}

/** Deux numéros qui ne diffèrent que d'un chiffre, à la même place. */
export function oneDigitOff(a: string, b: string): boolean {
  if (!/^\d{1,3}$/.test(a) || !/^\d{1,3}$/.test(b)) return false
  const x = a.padStart(3, '0'), y = b.padStart(3, '0')
  return [...x].filter((c, i) => c !== y[i]).length === 1
}

/** « 007 » et « 7 » désignent la même carte ; « TG07 » reste « TG7 ». */
export const normLocalId = (id: string) => id.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1')

/** Similarité 0 à 1 entre deux noms, tolérante aux erreurs de lecture. */
export function similarity(a: string, b: string): number {
  const x = normalize(a).replace(/[^a-z0-9]/g, ''), y = normalize(b).replace(/[^a-z0-9]/g, '')
  if (!x || !y) return 0
  const short = Math.min(x.length, y.length), ratio = short / Math.max(x.length, y.length)
  // Un fragment de deux lettres se trouve dans presque tous les noms : il ne prouve rien.
  if (short >= 3 && ratio >= 0.5 && (x.includes(y) || y.includes(x))) return 0.6 + 0.4 * ratio
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const cur = [i]
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    prev = cur
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length)
}

/** Meilleure ressemblance entre le texte du haut de la carte (souvent bruité) et un nom. */
export function nameScore(ocr: string, name: string): number {
  const words = ocr.split(/\s+/).filter((w) => w.length > 1)
  const n = Math.max(1, name.split(/[\s-]+/).length)
  let best = 0
  for (let i = 0; i < words.length; i++) for (let k = 1; k <= n + 1; k++) best = Math.max(best, similarity(words.slice(i, i + k).join(' '), name))
  return best
}
