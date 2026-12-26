import { describe, expect, it } from 'vitest'
import { movements, openingReport, openingsTotal } from '../src/core/openings'
import { balance, buildPositions, groupByAsset, investedSeries, overall, shortfall, totals } from '../src/core/portfolio'
import { periodResult, timeline } from '../src/core/timeline'
import { assetsToQuote, runDaily } from '../src/core/daily'
import { assetCondition, assetLang } from '../src/core/langprice'
import { emptyDump, mergeDumps } from '../src/core/merge'
import { problems, readDump } from '../src/core/schema'
import { restorePlan } from '../src/core/restore'
import { addDays } from '../src/core/dates'
import type { Asset, Dump, Opening, Quote, Transaction } from '../src/core/types'

let n = 0
const buy = (assetId: string, unitPrice: number, p: Partial<Transaction> = {}): Transaction => ({ id: 't' + n++, updatedAt: 1, assetId, type: 'buy', qty: 1, unitPrice, fees: 0, date: '2026-10-01', ...p })
const sell = (assetId: string, unitPrice: number, p: Partial<Transaction> = {}) => buy(assetId, unitPrice, { type: 'sell', date: '2026-12-01', ...p })
const open = (assetId: string, contents: Opening['contents'], p: Partial<Opening> = {}): Opening => ({ id: 'o' + n++, updatedAt: 1, assetId, qty: 1, date: '2026-11-01', contents, ...p })
const asset = (id: string, p: Partial<Asset> = {}): Asset => ({ id, updatedAt: 1, kind: 'card', name: id, cardId: id, ...p })
const quote = (id: string, price: number): Quote => ({ id, updatedAt: 1, fetchedAt: 1, price, source: 'cardmarket', kind: 'trend' })
const quotes = (q: Record<string, number>) => new Map(Object.entries(q).map(([id, p]) => [id, quote(id, p)]))
const positions = (txs: Transaction[], os: Opening[], q: Record<string, number>) => {
  const m = movements(txs, os), ids = [...new Set(m.map((x) => x.assetId))]
  return Object.fromEntries(buildPositions(ids.map((id) => asset(id)), m, quotes(q)).map((p) => [p.asset.id, p]))
}

describe('répartition du coût', () => {
  it('le display sort du stock et son coût passe aux cartes selon leur valeur', () => {
    const p = positions([buy('display', 120)], [open('display', [{ assetId: 'x', qty: 1, value: 90 }, { assetId: 'y', qty: 2, value: 15 }])], { display: 150, x: 90, y: 15 })
    expect(p.display).toMatchObject({ qty: 0, invested: 0, value: 0, realized: 0 })
    expect(p.x).toMatchObject({ qty: 1, avgCost: 90 })
    expect(p.y).toMatchObject({ qty: 2, avgCost: 15 })
    expect(p.x.invested + p.y.invested).toBeCloseTo(120, 6)
  })
  it('sans aucune valeur connue, parts égales ; une carte sans valeur parmi d’autres ne coûte rien', () => {
    const even = positions([buy('d', 30)], [open('d', [{ assetId: 'x', qty: 1 }, { assetId: 'y', qty: 2 }])], {})
    expect([even.x.invested, even.y.invested]).toEqual([10, 20])
    const some = positions([buy('d', 30)], [open('d', [{ assetId: 'x', qty: 1, value: 5 }, { assetId: 'y', qty: 2 }])], {})
    expect([some.x.invested, some.y.invested]).toEqual([30, 0])
  })
  it('s’ajoute aux exemplaires déjà possédés, au prix moyen', () => {
    expect(positions([buy('d', 20), buy('x', 10)], [open('d', [{ assetId: 'x', qty: 1, value: 50 }])], { x: 50 }).x).toMatchObject({ qty: 2, invested: 30, avgCost: 15 })
  })
  it('ouvrir une partie du stock emporte le prix moyen, frais compris', () => {
    const p = positions([buy('b', 5, { qty: 4, fees: 4 })], [open('b', [{ assetId: 'x', qty: 1, value: 3 }], { qty: 3 })], {})
    expect(p.b).toMatchObject({ qty: 1, invested: 6 })
    expect(p.x.invested).toBeCloseTo(18, 6)
  })
  it('sans carte gardée, le coût devient une perte', () => {
    const m = movements([buy('b', 6)], [open('b', [])])
    expect(buildPositions([asset('b')], m, new Map())[0]).toMatchObject({ qty: 0, invested: 0, realized: -6 })
    expect(balance(m).all).toMatchObject({ spent: 6, realized: 0, wasted: 6, opened: 1, losses: 0 })
  })
  it('prix du produit inconnu : les cartes le sont aussi, sans gain inventé', () => {
    const p = positions([buy('d', 0, { priceUnknown: true })], [open('d', [{ assetId: 'x', qty: 2, value: 40 }])], { x: 50 })
    expect(p.x).toMatchObject({ qty: 2, unknown: 2, value: 100, gain: 0, invested: 0 })
    const half = positions([buy('d', 40), buy('d', 0, { priceUnknown: true })], [open('d', [{ assetId: 'x', qty: 2, value: 40 }])], { x: 50 })
    expect(half.x).toMatchObject({ unknown: 1, invested: 20, gain: 30 })
    expect(half.d).toMatchObject({ qty: 1, unknown: 0.5, invested: 20 })
  })
})

describe('ouvertures en chaîne', () => {
  it('display, puis ses boosters, le même jour et dans le désordre', () => {
    const boosters = open('booster', [{ assetId: 'x', qty: 1, value: 10 }], { id: 'a', qty: 2 }), display = open('display', [{ assetId: 'booster', qty: 36, value: 5 }], { id: 'z' })
    const p = positions([buy('display', 180)], [boosters, display], { booster: 5, x: 10 })
    expect(p.booster).toMatchObject({ qty: 34, avgCost: 5, missing: 0 })
    expect(p.x.invested).toBeCloseTo(10, 6)
  })
  it('une boucle impossible ne bloque pas l’app', () => {
    expect(movements([buy('a', 1)], [open('a', [{ assetId: 'b', qty: 1 }]), open('b', [{ assetId: 'a', qty: 1 }])])).toHaveLength(5)
  })
})

describe('aucun euro créé ni perdu', () => {
  it('valeur + ventes − dépenses = résultat, sur 200 stocks tirés au hasard', () => {
    let seed = 5
    const r = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k
    const items = ['d1', 'd2', 'boost'], cards = ['a', 'b', 'c', 'e']
    for (let k = 0; k < 200; k++) {
      const day = () => addDays('2026-01-01', r(300))
      const txs = [...items, ...cards].flatMap((id) => Array.from({ length: 1 + r(3) }, () => buy(id, r(9000) / 100, { qty: 1 + r(4), fees: r(300) / 100, date: day() }))).concat(Array.from({ length: r(6) }, () => sell([...items, ...cards][r(7)], r(9000) / 100, { qty: 1 + r(2), fees: r(200) / 100, date: day() })))
      const os = Array.from({ length: r(5) }, () => { const src = items[r(3)], pool = src === 'boost' ? cards : [...cards, 'boost']; return open(src, Array.from({ length: r(4) }, () => ({ assetId: pool[r(pool.length)], qty: 1 + r(3), value: r(4) ? r(5000) / 100 : undefined })), { qty: 1 + r(2), date: day() }) })
      const m = movements(txs, os), q = Object.fromEntries([...items, ...cards].map((id) => [id, r(6000) / 100 + 1]))
      const t = totals(buildPositions([...items, ...cards].map((id) => asset(id)), m, quotes(q))), b = balance(m).all
      expect(overall(t, b.spent).result).toBeCloseTo(t.value + b.sold - b.spent, 3)
      expect(t.realized).toBeCloseTo(b.realized - b.wasted, 3)
      expect(investedSeries(m).at(-1)!.value).toBeCloseTo(t.invested, 3)
      expect(timeline(m, [], ['2027-01-01'])[0].invested).toBeCloseTo(t.invested, 3)
    }
  })
  it('ouvrir ne change pas l’investi, et n’est pas pris pour un gain sur la période', () => {
    const txs = [buy('d', 100)], os = [open('d', [{ assetId: 'x', qty: 1, value: 100 }], { date: '2026-12-10' })], m = movements(txs, os)
    expect(investedSeries(m)).toEqual([{ date: '2026-10-01', value: 100 }, { date: '2026-12-10', value: 100 }])
    const t = totals(buildPositions([asset('d'), asset('x')], m, quotes({ d: 100, x: 100 })))
    expect(periodResult(t, m, [{ id: 'd', updatedAt: 1, points: { '2026-11-01': 100 } }], [{ id: '2026-11-01', updatedAt: 1, value: 0, invested: 0 }], '2026-11-25', '2026-12-25')).toEqual({ gain: 0 })
  })
  it('sans ouverture, rien n’est changé', () => { const txs = [buy('a', 1), sell('a', 2)]; expect(movements(txs, [])).toBe(txs) })
})

describe('rentabilité et contrôles', () => {
  it('compare le coût à la valeur du jour et à celle d’aujourd’hui', () => {
    const o = open('d', [{ assetId: 'x', qty: 1, value: 60 }, { assetId: 'y', qty: 1, value: 10 }, { assetId: 'z', qty: 1 }]), m = movements([buy('d', 100)], [o])
    expect(openingReport(o, m, quotes({ x: 95, z: 2 }))).toMatchObject({ cost: 100, unknown: false, pieces: 3, then: 70, now: 107, unquoted: 0, result: 7 })
    expect(openingReport(o, movements([buy('d', 0, { priceUnknown: true })], [o]), quotes({ x: 95 })).result).toBeUndefined()
    const none = open('d', [])
    expect(openingReport(none, movements([buy('d', 6)], [none]), new Map())).toMatchObject({ cost: 6, now: 0, result: -6 })
  })
  it('un display changé en boosters sans cote n’est ni un gain ni une perte, et n’est pas compté deux fois', () => {
    const d = open('display', [{ assetId: 'boost', qty: 36 }]), b = open('boost', [{ assetId: 'x', qty: 1, value: 20 }], { qty: 2, date: '2026-11-02' }), m = movements([buy('display', 180)], [d, b]), item = (id: string) => id === 'boost'
    const rd = openingReport(d, m, new Map(), item), rb = openingReport(b, m, quotes({ x: 25 }), item)
    expect(rd).toMatchObject({ cost: 180, now: 180, result: 0, unquoted: 36 })
    expect(rb).toMatchObject({ cost: 10, now: 25, result: 15 })
    expect(openingsTotal([rd, rb])).toEqual({ count: 1, cost: 10, now: 25, won: 1 })
    const empty = open('boost', [], { date: '2026-11-03' }), all = movements([buy('display', 180)], [d, b, empty])
    expect(openingsTotal([d, b, empty].map((o) => openingReport(o, all, quotes({ x: 25 }), item)))).toEqual({ count: 2, cost: 15, now: 25, won: 1 })
  })
  it('repère une ouverture sans produit en stock, et une carte vendue avant d’être sortie', () => {
    const by = (txs: Transaction[], os: Opening[]) => (id: string) => shortfall(groupByAsset(movements(txs, os)).get(id)!)
    expect(by([buy('d', 10, { date: '2026-11-20' })], [open('d', [{ assetId: 'x', qty: 1 }])])('d')).toEqual({ missing: 1, date: '2026-11-01' })
    expect(by([buy('d', 10), sell('x', 5, { date: '2026-10-15' })], [open('d', [{ assetId: 'x', qty: 1 }])])('x').missing).toBe(1)
    expect(by([buy('d', 10), sell('x', 5)], [open('d', [{ assetId: 'x', qty: 1 }])])('x').missing).toBe(0)
  })
})

describe('partout où le stock compte', () => {
  const o = open('d', [{ assetId: 'x', qty: 1, value: 40, condition: 'EX', lang: 'JP' }])
  const bought = buy('d', 30)
  const d = (): Dump => ({ ...emptyDump(), assets: [asset('d', { kind: 'item', cardId: undefined, marketId: 5 }), asset('x')], transactions: [bought], openings: [o] })
  it('les cartes obtenues sont cotées, photographiées et connues avec leur langue et leur état', () => {
    expect(assetsToQuote(d()).map((a) => a.id)).toEqual(['x']) // le display ouvert n'est plus suivi
    expect(runDaily(d(), [quote('x', 50)], '2026-12-25', 9).snapshots[0]).toMatchObject({ value: 50, invested: 30 })
    const m = movements(d().transactions, [o])
    expect([assetLang('x', m), assetCondition('x', m)]).toEqual(['JP', 'EX'])
  })
  it('se fusionne d’un bloc, se restaure et se contrôle', () => {
    const later = { ...d(), openings: [{ ...o, updatedAt: 9, contents: [] }] }
    expect(mergeDumps(d(), later).openings[0].contents).toEqual([])
    const p = restorePlan({ ...d(), openings: [{ ...o, updatedAt: 9, deleted: true }] }, d(), 99)
    expect(p).toMatchObject({ back: 1 })
    expect(problems(d())).toEqual([])
    expect(problems({ ...d(), openings: [{ ...o, contents: [{ assetId: 'x', qty: 0 }] }] })[0]).toContain('ouverture')
  })
  it('un fichier d’avant les ouvertures se lit toujours', () => {
    const { openings: _, ...old } = d()
    expect(readDump(old).openings).toEqual([])
  })
})
