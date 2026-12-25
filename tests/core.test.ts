import { describe, expect, it } from 'vitest'
import { buildPositions, investedSeries, replay, totals } from '../src/core/portfolio'
import { compactPoints, pickQuote, referencePrice } from '../src/core/quotes'
import { evaluateAlerts, type AlertContext } from '../src/core/alerts'
import { emptyDump, fingerprint, mergeDumps } from '../src/core/merge'
import { readDump } from '../src/core/schema'
import { nameScore, normLocalId, parseCollectorNumber } from '../src/core/scan'
import { addDays } from '../src/core/dates'
import { parseAmount } from '../src/core/format'
import type { AlertRule, Asset, Quote, Transaction } from '../src/core/types'

let n = 0
const tx = (p: Partial<Transaction>): Transaction => ({ id: `t${n++}`, updatedAt: 1, assetId: 'a', type: 'buy', qty: 1, unitPrice: 10, fees: 0, date: '2026-01-01', ...p })
const asset: Asset = { id: 'a', updatedAt: 1, kind: 'card', name: 'Dracaufeu' }
const quote = (p: Partial<Quote>): Quote => ({ id: 'a', updatedAt: 1, price: 20, source: 'cardmarket', fetchedAt: 1, ...p })

describe('portefeuille', () => {
  it('calcule un prix moyen pondéré, frais inclus', () => {
    const r = replay([tx({ qty: 2, unitPrice: 10 }), tx({ qty: 1, unitPrice: 25, fees: 3, date: '2026-02-01' })])
    expect(r.qty).toBe(3)
    expect(r.cost / r.qty).toBe(16)
  })
  it('la vente garde le prix moyen et réalise la plus-value', () => {
    const r = replay([tx({ qty: 4, unitPrice: 10 }), tx({ type: 'sell', qty: 1, unitPrice: 30, fees: 2, date: '2026-03-01' })])
    expect(r).toEqual({ qty: 3, cost: 30, realized: 18 })
  })
  it('rejoue dans l’ordre des dates, pas de la saisie', () => {
    const r = replay([tx({ type: 'sell', qty: 1, unitPrice: 30, date: '2026-03-01' }), tx({ qty: 1, unitPrice: 10 })])
    expect(r).toEqual({ qty: 0, cost: 0, realized: 20 })
  })
  it('sans cote, la valeur reste au prix payé et le total le signale', () => {
    const t = totals(buildPositions([asset], [tx({ qty: 2 })], new Map()))
    expect(t).toMatchObject({ value: 20, invested: 20, gain: 0, unquoted: 1 })
  })
  it('reconstitue la courbe investie', () => {
    const s = investedSeries([tx({}), tx({ date: '2026-01-05', unitPrice: 5 }), tx({ date: '2026-01-09', type: 'sell', qty: 1, unitPrice: 50 })])
    expect(s.map((x) => x.value)).toEqual([10, 15, 7.5])
  })
})

describe('cotes', () => {
  const cardmarket = { updated: '2026-12-22', trend: 1, avg7: 2, 'trend-holo': 5, 'avg7-holo': 6 }
  it('lit la colonne holo pour une reverse', () => expect(pickQuote({ cardmarket }, { normal: true, reverse: true }, 'reverse', 'trend')?.price).toBe(5))
  it('lit la colonne de base quand la carte n’existe qu’en holo', () => expect(pickQuote({ cardmarket }, { holo: true }, 'holo', 'trend')?.price).toBe(1))
  it('signale une cote approchée', () => expect(pickQuote({ cardmarket: { trend: 3, 'trend-holo': 0 } }, {}, 'reverse', 'trend')).toMatchObject({ price: 3, approx: true }))
  it('convertit TCGplayer en dernier recours, jamais sans taux', () => {
    const p = { cardmarket: null, tcgplayer: { unit: 'USD', normal: { marketPrice: 10 } } }
    expect(pickQuote(p, {}, 'normal', 'trend', 0.9)).toMatchObject({ price: 9, source: 'tcgplayer' })
    expect(pickQuote(p, {}, 'normal', 'trend')).toBeUndefined()
  })
  it('préfère notre historique, sinon la moyenne Cardmarket', () => {
    expect(referencePrice(7, '2026-12-22', quote({ avg7: 8 }), { id: 'a', updatedAt: 1, points: { '2026-12-15': 12 } })).toBe(12)
    expect(referencePrice(7, '2026-12-22', quote({ avg7: 8 }))).toBe(8)
  })
  it('allège l’historique ancien', () => {
    const pts = Object.fromEntries(Array.from({ length: 365 }, (_, i) => [addDays('2026-01-01', i), i]))
    const c = Object.keys(compactPoints(pts, '2026-12-31')).length
    expect(c).toBeGreaterThan(120)
    expect(c).toBeLessThan(135)
  })
})

describe('alertes', () => {
  const rule = (p: Partial<AlertRule>): AlertRule => ({ id: 'r', updatedAt: 1, target: 'a', kind: 'above', threshold: 15, window: 7, enabled: true, fired: {}, ...p })
  const ctx = (q: Quote, now = '2026-12-22'): AlertContext => ({ now, at: 5, assets: new Map([['a', asset]]), held: ['a'], quotes: new Map([['a', q]]), history: new Map(), avgCost: new Map([['a', 10]]) })
  it('se déclenche une fois, puis se réarme', () => {
    const one = evaluateAlerts([rule({})], ctx(quote({ price: 16 })))
    expect(one.events).toHaveLength(1)
    const two = evaluateAlerts(one.rules, ctx(quote({ price: 17 })))
    expect(two.events).toHaveLength(0)
    const three = evaluateAlerts(one.rules, ctx(quote({ price: 14 })))
    expect(three.rules[0].fired).toEqual({})
  })
  it('détecte hausse et baisse en pourcentage', () => {
    expect(evaluateAlerts([rule({ kind: 'move', threshold: 20 })], ctx(quote({ price: 8, avg7: 10 }))).events[0].up).toBe(false)
    expect(evaluateAlerts([rule({ kind: 'rise', threshold: 20 })], ctx(quote({ price: 8, avg7: 10 }))).events).toHaveLength(0)
    expect(evaluateAlerts([rule({ kind: 'rise', threshold: 50, window: 'cost' })], ctx(quote({ price: 15 }))).events).toHaveLength(1)
  })
  it('ignore les petites cartes pour tout le stock', () =>
    expect(evaluateAlerts([rule({ target: 'all', kind: 'move', threshold: 20, minPrice: 5 })], ctx(quote({ price: 0.2, avg7: 0.1 }))).events).toHaveLength(0))
})

describe('synchronisation', () => {
  const d = (rows: Transaction[]) => ({ ...emptyDump(), transactions: rows })
  it('garde la version la plus récente et propage les suppressions', () => {
    const m = mergeDumps(d([tx({ id: 'x', updatedAt: 1 }), tx({ id: 'y', updatedAt: 1 })]), d([tx({ id: 'x', updatedAt: 2, deleted: true }), tx({ id: 'z' })]))
    expect(m.transactions).toHaveLength(3)
    expect(m.transactions.find((t) => t.id === 'x')?.deleted).toBe(true)
  })
  it('additionne les historiques des deux appareils', () => {
    const h = (updatedAt: number, points: Record<string, number>) => ({ ...emptyDump(), history: [{ id: 'a', updatedAt, points }] })
    expect(mergeDumps(h(1, { d1: 1 }), h(2, { d2: 2 })).history[0].points).toEqual({ d1: 1, d2: 2 })
  })
  it('donne le même résultat dans les deux sens', () => {
    const a = d([tx({ id: 'x', updatedAt: 1 })]), b = d([tx({ id: 'x', updatedAt: 3 }), tx({ id: 'w' })])
    expect(fingerprint(mergeDumps(a, b))).toBe(fingerprint(mergeDumps(b, a)))
  })
  it('refuse un fichier étranger', () => expect(() => readDump({ transactions: [] })).toThrow('sauvegarde'))
})

describe('scan', () => {
  it.each([
    ['MEW FR 199/165 ★', '199', '165'], ['Illus. X  006 / 165', '6', '165'], ['l36/I89', '136', '189'], ['4/102', '4', '102'],
  ])('%s', (t, number, total) => expect(parseCollectorNumber(t)).toEqual({ number, total }))
  it('lit les sous-séries et promos', () => {
    expect(parseCollectorNumber('TG12/TG30')).toEqual({ number: 'TG12', total: 'TG30' })
    expect(parseCollectorNumber('SWSH 123')).toEqual({ promo: 'SWSH123' })
    expect(parseCollectorNumber('rien ici')).toBeUndefined()
  })
  it('normalise les numéros', () => expect([normLocalId('007'), normLocalId('TG07'), normLocalId('100')]).toEqual(['7', 'TG7', '100']))
  it('reconnaît un nom bruité', () => {
    expect(nameScore('NIV 2 Dracauteu-ex PV 330', 'Dracaufeu-ex')).toBeGreaterThan(0.85)
    expect(nameScore('NIV 2 Dracauteu-ex PV 330', 'Florizarre-ex')).toBeLessThan(0.6)
  })
})

it('lit les montants français', () => expect(['12,50', '1 200', '3.', 'abc', '-4', ''].map(parseAmount)).toEqual([12.5, 1200, 3, undefined, undefined, undefined]))
