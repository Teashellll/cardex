import { cached } from '../db.ts'
import { DEMO } from '../env.ts'
import { fetchCard, getJson, TCGDEX, type RawCard, type SealedFile } from '../../core/tcgdex.ts'
import { normalize } from '../../core/format.ts'
import { findSet, type PhotoRow } from '../../core/items.ts'
import { judge, nameScore, normLocalId, oneDigitOff, type ScanRead, type Verdict } from '../../core/scan.ts'
import type { Variant } from '../../core/types.ts'

/** Catalogue : une copie complète est embarquée (ouverture immédiate, scan hors ligne),
 *  et l'API TCGdex apporte les extensions sorties depuis, les détails et les cotes. */
export interface CardRef { id: string; localId: string; name: string; type: string; rarity: string; set: SetInfo }
export interface SetInfo { id: string; name: string; en: string; official: number; date: string; serieId: string; serieName: string; cards: CardRef[] }
export interface SerieInfo { id: string; name: string; sets: SetInfo[] }

interface Bundled { rarities: string[]; series: { id: string; name: string; sets: { id: string; name: string; en?: string; official: number; date: string; cards: [string, string, string, number][] }[] }[] }
interface RawSet { id: string; name: string; releaseDate?: string; cardCount?: { official?: number; total?: number }; serie?: { id: string; name: string }; cards?: { id: string; localId: string; name: string }[] }

const isPocket = (id: string) => /^(A|B|C)\d|^P-/.test(id) // cartes numériques de Pokémon TCG Pocket

function makeSet(s: { id: string; name: string; en?: string; official: number; date: string }, serie: { id: string; name: string }, cards: { localId: string; name: string; type?: string; rarity?: string }[]): SetInfo {
  const set: SetInfo = { id: s.id, name: s.name, en: s.en ?? s.name, official: s.official, date: s.date, serieId: serie.id, serieName: serie.name, cards: [] }
  set.cards = cards.map((c) => ({ id: `${s.id}-${c.localId}`, localId: c.localId, name: c.name, type: c.type ?? 't', rarity: c.rarity ?? '', set }))
  return set
}

async function load(): Promise<SerieInfo[]> {
  const b = (await import('./bundled.json')).default as unknown as Bundled
  const series: SerieInfo[] = b.series.map((s) => ({ id: s.id, name: s.name, sets: s.sets.map((x) => makeSet(x, s, x.cards.map(([localId, name, type, r]) => ({ localId, name, type, rarity: b.rarities[r] })))) }))
  if (!DEMO) await addNewSets(series).catch(() => {}) // hors ligne : la copie embarquée suffit
  // Les plus récentes d'abord ; les séries annexes (promos, kits, McDonald's) à la fin.
  const side = new Set(['misc', 'mc', 'tk', 'pop'])
  const last = (s: SerieInfo) => (side.has(s.id) ? '0' : '1') + s.sets.reduce((m, x) => (x.date > m ? x.date : m), '')
  for (const s of series) s.sets.sort((a, z) => z.date.localeCompare(a.date))
  return series.sort((a, z) => last(z).localeCompare(last(a)))
}

/** Extensions sorties après la copie embarquée. */
async function addNewSets(series: SerieInfo[]) {
  const known = new Set(series.flatMap((s) => s.sets.map((x) => x.id)))
  const list = await cached('sets', 24, () => getJson<RawSet[]>(`${TCGDEX}/fr/sets`))
  for (const { id } of list.filter((s) => !known.has(s.id) && !isPocket(s.id))) {
    const s = await cached(`set:${id}`, 24, () => getJson<RawSet>(`${TCGDEX}/fr/sets/${encodeURIComponent(id)}`)).catch(() => undefined)
    if (!s?.serie || s.serie.id === 'tcgp' || !s.cards?.length) continue
    let serie = series.find((x) => x.id === s.serie!.id)
    if (!serie) series.push((serie = { ...s.serie, sets: [] }))
    serie.sets.push(makeSet({ id, name: s.name, official: s.cardCount?.official ?? s.cards.length, date: s.releaseDate ?? '9999' }, serie, s.cards))
  }
}

let promise: Promise<SerieInfo[]> | undefined
export const getSeries = () => (promise ??= load())
export const getSet = async (id: string) => (await getSeries()).flatMap((s) => s.sets).find((s) => s.id === id)
export const getCardRef = async (id: string) => (await getSeries()).flatMap((s) => s.sets).flatMap((s) => (id.startsWith(s.id + '-') ? s.cards : [])).find((c) => c.id === id)

/** Fiche complète (versions, rareté, cote). En démo, une cote fictive mais stable. */
export async function getCard(id: string): Promise<RawCard> {
  if (DEMO) return (await import('../demo/prices.ts')).demoCard((await getCardRef(id))!)
  return cached(`card:${id}`, 6, async () => {
    try { return await fetchCard(id, 'fr') } catch (e) {
      if (e instanceof Error && e.message === 'HTTP 404') return fetchCard(id, 'en') // pas encore traduite
      throw e
    }
  })
}

export interface Hit { card: CardRef; score: number }

/** Recherche « dracaufeu », « dracaufeu 151 » ou « 199/165 ». */
export async function searchCards(query: string, limit = 60): Promise<CardRef[]> {
  const num = query.match(/^\s*([a-z]*\d+)\s*\/\s*([a-z]*\d+)\s*$/i)
  if (num) return (await cardsNumbered({ number: num[1], total: num[2] })).sort((a, b) => b.set.date.localeCompare(a.set.date)).slice(0, limit)
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const hits: Hit[] = []
  for (const serie of await getSeries()) for (const set of serie.sets) {
    const setName = normalize(set.name)
    for (const card of set.cards) {
      const name = normalize(card.name)
      let score = 0
      const ok = words.every((w) => {
        if (name.startsWith(w)) return (score += 3)
        if (name.includes(w)) return (score += 2)
        if (setName.includes(w) || normLocalId(card.localId) === normLocalId(w)) return (score += 1)
        return false
      })
      if (ok && score > words.length - 0.5 && words.some((w) => name.includes(w) || normLocalId(card.localId) === normLocalId(w))) hits.push({ card, score })
    }
  }
  return hits.sort((a, b) => b.score - a.score || b.card.set.date.localeCompare(a.card.set.date)).slice(0, limit).map((h) => h.card)
}

/** Totaux imprimés existants (« /165 ») : écarte les lectures impossibles. */
export async function knownTotal() {
  const totals = new Set((await getSeries()).flatMap((s) => s.sets).map((s) => String(s.official)))
  return (total: string) => totals.has(total)
}

/** Cartes portant ce numéro. */
export async function cardsNumbered(read: ScanRead): Promise<CardRef[]> {
  const sets = (await getSeries()).flatMap((s) => s.sets)
  if (read.number && read.total) {
    const n = normLocalId(read.number), total = normLocalId(read.total), prefix = total.match(/^[A-Z]+/)?.[0]
    return sets.filter((s) => (prefix ? s.cards.some((c) => normLocalId(c.localId) === total) : s.official === Number(total)))
      .flatMap((s) => s.cards.filter((c) => normLocalId(c.localId) === n))
  }
  if (!read.promo) return []
  const p = normLocalId(read.promo), bare = p.replace(/^[A-Z]+/, ''), letters = read.promo.match(/^[A-Z]+/)?.[0]
  // Promos récentes : le numéro est seul, l'extension est écrite à part (SVP, MEP).
  if (!letters) return sets.filter((s) => s.id === 'svp' || s.id === 'mep').flatMap((s) => s.cards.filter((c) => normLocalId(c.localId) === p))
  return sets.filter((s) => /promo/i.test(s.name)).flatMap((s) => s.cards.filter((c) => normLocalId(c.localId) === p || (s.id.toUpperCase().startsWith(letters) && normLocalId(c.localId) === normLocalId(bare))))
}

const newest = (a: Hit, b: Hit) => b.score - a.score || b.card.set.date.localeCompare(a.card.set.date)

/** Prépare l'identification d'une lecture : la fonction rendue juge les noms lus, sans refaire la recherche. */
export async function candidatesFor(read: ScanRead): Promise<(texts: string[]) => Verdict<CardRef>> {
  const exact = (await cardsNumbered(read)).sort((a, b) => b.set.date.localeCompare(a.set.date)), ids = new Set(exact.map((c) => c.id))
  const near = read.number && /^\d+$/.test(read.total ?? '') ? (await getSeries()).flatMap((s) => s.sets).filter((s) => s.official === Number(read.total)).flatMap((s) => s.cards.filter((c) => !ids.has(c.id) && oneDigitOff(c.localId, read.number!))) : []
  const list = [...exact.map((card) => ({ card, name: card.name })), ...near.map((card) => ({ card, name: card.name, near: true }))]
  return (texts) => judge(read, list, texts)
}

/** Numéro illisible : on se rabat sur le nom, avec un seuil strict. Toujours à vérifier. */
export async function matchByName(texts: string[]): Promise<Hit[]> {
  const text = texts.filter((t) => t.trim()), scores = new Map<string, number>()
  if (!text.length) return []
  return (await getSeries()).flatMap((s) => s.sets).flatMap((s) => s.cards).map((card) => {
    let v = scores.get(card.name)
    if (v == null) scores.set(card.name, (v = Math.max(...text.map((t) => nameScore(t, card.name)))))
    return { card, score: v }
  }).filter((h) => h.score > 0.76).sort(newest).slice(0, 24)
}

/** Adresses d'illustration à essayer dans l'ordre : française, puis anglaise. */
export const imageUrls = (c: { serieId?: string; setId?: string; localId?: string }, q: 'low' | 'high' = 'low') =>
  DEMO || !c.serieId ? [] : ['fr', 'en'].map((l) => `https://assets.tcgdex.net/${l}/${c.serieId}/${c.setId}/${c.localId}/${q}.webp`)

export function variantsOf(card?: RawCard): Variant[] {
  const v = card?.variants
  const list = (['normal', 'holo', 'reverse', 'firstEdition'] as Variant[]).filter((k) => v?.[k])
  return list.length ? list : ['normal', 'holo', 'reverse', 'firstEdition']
}

/** Logo officiel d'une extension, français puis anglais. */
export const logoUrls = (s: { serieId: string; id: string }) => DEMO ? [] : ['fr', 'en'].map((l) => `https://assets.tcgdex.net/${l}/${s.serieId}/${s.id}/logo.webp`)

/** Extension citée dans le nom d'un item (« Display Règne Delta »). */
export const guessSet = async (name: string) => findSet(name, (await getSeries()).flatMap((s) => s.sets))

/** Photos de produits scellés : fichier fabriqué par le workflow GitHub, absent sinon. */
export const getProductPhotos = () => DEMO ? Promise.resolve([]) : cached<PhotoRow[]>('photos', 24, () => getJson('./data/photos.json')).catch(() => [] as PhotoRow[])

/** Produits scellés et leurs cotes : fichier fabriqué chaque jour par le workflow GitHub, absent sinon. */
export const getSealed = () => DEMO
  ? import('../demo/prices.ts').then((m) => m.demoSealed)
  : cached<SealedFile>('sealed', 6, () => getJson('./data/sealed.json')).catch(() => undefined)
