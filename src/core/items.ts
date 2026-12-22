import { normalize } from './format.ts'

/** Items scellés : comprendre un nom tapé en français et le relier aux catalogues, qui sont en anglais. */

/** [nom anglais du produit, adresse de la photo] */
export type PhotoRow = [string, string]

const TYPES: [string, RegExp, string[]][] = [
  ['ETB', /\betb\b|dresseur d ?elite|elite trainer/, ['elite trainer box']],
  ['Tripack', /\btri ?-?pack\b|3 pack/, ['3 pack', 'three pack', 'blister']],
  ['Blister', /\bblister\b/, ['blister']],
  ['Tin', /\btin\b|pokebox|\bboite metal/, ['tin']],
  ['Display', /\bdisplay\b|boite de boosters|booster (box|display)/, ['booster box', 'booster display']],
  ['Coffret', /\bcoffret\b|\bcollection\b|\bbox\b/, ['collection', 'box', 'bundle']],
  ['Booster', /\bboosters?\b/, ['booster pack', 'booster', 'sleeved booster']],
]
export const typeFromName = (name: string) => { const n = normalize(name); return TYPES.find(([, re]) => re.test(n))?.[0] }

interface SetLike { id: string; name: string; en: string; date: string; serieName: string }
const words = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, ' ').trim()
const has = (text: string, part: string) => !!part && ` ${text} `.includes(` ${part} `)

/** Extension citée dans un nom. « Écarlate et Violet 151 » désigne 151, pas la première extension de la série. */
export function findSet<T extends SetLike>(name: string, sets: T[]): T | undefined {
  const n = words(name)
  let l = sets.filter((s) => (s.name.length > 2 && has(n, words(s.name))) || (s.en.length > 2 && has(n, words(s.en))))
  const precise = l.filter((s) => words(s.name) !== words(s.serieName))
  if (precise.length) l = precise
  const len = (s: T) => Math.max(...[s.name, s.en].map(words).filter((x) => has(n, x)).map((x) => x.length))
  return l.sort((a, b) => len(b) - len(a) || b.date.localeCompare(a.date))[0]
}

/** Classe des produits (nom anglais) selon un nom français ou anglais. Liste vide si rien ne correspond vraiment. */
export function rankProducts<T>(rows: T[], nameOf: (r: T) => string, query: string, set?: { en: string }): T[] {
  const q = words(query).split(' ').filter((w) => w.length > 1)
  const en = set && words(set.en), type = TYPES.find(([t]) => t === typeFromName(query))
  return rows.map((r) => {
    const n = words(nameOf(r))
    const literal = q.length > 0 && q.every((w) => n.includes(w))
    if (!literal && !(en && has(n, en))) return { r, s: 0 }
    let s = literal ? 4 : 2
    if (en && has(n, en)) s += 2
    const kind = type?.[2].findIndex((k) => n.includes(k)) ?? -1
    if (kind >= 0) s += 3 - kind * 0.5
    else if (type) s -= 1.5
    if (/\bcase\b|half|code card|empty/.test(n)) s -= 2 // cartons entiers et lots annexes en dernier
    return { r, s: s - n.length / 200 }
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.r)
}
