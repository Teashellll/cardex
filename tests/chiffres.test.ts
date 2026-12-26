import { describe, expect, it } from 'vitest'
import { balance, buildPositions, investedSeries, ledger, lotUnit, overall, replay, totals } from '../src/core/portfolio'
import { periodResult, timeline } from '../src/core/timeline'
import { cardQuote, pickQuote } from '../src/core/quotes'
import { assetsToQuote, runDaily } from '../src/core/daily'
import { doubt, effectiveQuote, effectiveQuotes, signal } from '../src/core/valuation'
import { emptyDump } from '../src/core/merge'
import { addDays } from '../src/core/dates'
import type { AlertRule, Asset, PriceHistory, Quote, Transaction, Valuation } from '../src/core/types'

let n = 0
const tx = (p: Partial<Transaction>): Transaction => ({ id: 't' + n++, updatedAt: 1, assetId: 'a', type: 'buy', qty: 1, unitPrice: 10, fees: 0, date: '2026-10-01', ...p })
const asset = (p: Partial<Asset> = {}): Asset => ({ id: 'a', updatedAt: 1, kind: 'card', name: 'X', cardId: 'x', variant: 'holo', ...p })
const quote = (p: Partial<Quote> = {}): Quote => ({ id: 'a', updatedAt: 1, fetchedAt: 1, price: 100, source: 'cardmarket', kind: 'trend', productId: 1, ...p })
const hist = (points: Record<string, number>, id = 'a'): PriceHistory => ({ id, updatedAt: 1, points })
const snap = (...d: string[]) => d.map((id) => ({ id, updatedAt: 1, value: 0, invested: 0 }))
const now = (txs: Transaction[], q: Record<string, number>, ids = ['a']) => totals(buildPositions(ids.map((id) => asset({ id })), txs, new Map(Object.entries(q).map(([id, price]) => [id, quote({ id, price })]))))
const T = '2026-12-25'

describe('résultat sur une période', () => {
  it('compte une vente gagnante (cas de l’audit : +90 affichés −90)', () => {
    const txs = [tx({ qty: 2 }), tx({ type: 'sell', unitPrice: 100, date: '2026-12-10' })]
    // Au départ : 2 cartes à 100, gain latent 180. Vente d'une carte à 100, l'autre vaut toujours 100 : rien n'a été gagné de plus.
    expect(periodResult(now(txs, { a: 100 }), txs, [hist({ '2026-11-20': 100 })], snap('2026-11-20'), '2026-11-25', T)).toEqual({ gain: 0 })
    // Même vente, mais 90 € au-dessus de la cote de départ.
    const up = [txs[0], { ...txs[1], unitPrice: 190 }]
    expect(periodResult(now(up, { a: 100 }), up, [hist({ '2026-11-20': 100 })], snap('2026-11-20'), '2026-11-25', T)).toEqual({ gain: 90 })
  })
  it('compte tout quand le premier achat est dans la période, même tout vendu', () => {
    const txs = [tx({ date: '2026-12-05' }), tx({ type: 'sell', unitPrice: 25, fees: 1, date: '2026-12-10' })]
    expect(periodResult(now(txs, {}), txs, [], [], '2026-11-25', T)).toEqual({ gain: 14 })
  })
  it('dit depuis quand il calcule si le suivi a commencé plus tard, et se tait sans repère', () => {
    const txs = [tx({})], t = now(txs, { a: 100 })
    expect(periodResult(t, txs, [hist({ '2026-12-20': 80 })], snap('2026-12-20'), '2026-11-25', T)).toEqual({ gain: 20, since: '2026-12-20' })
    expect(periodResult(t, txs, [], [], '2026-11-25', T)).toBeUndefined()
    expect(periodResult(t, txs, [], snap(T), '2026-11-25', T)).toBeUndefined()
  })
})

describe('courbe', () => {
  it('un achat ajouté après coup compte des deux côtés, sans fausse perte', () => {
    const txs = [tx({ unitPrice: 100 }), tx({ assetId: 'b', unitPrice: 500 })]
    const h = [hist({ '2026-11-01': 110 }), hist({ [T]: 520 }, 'b')]
    expect(timeline(txs, h, ['2026-11-01', T])).toEqual([{ date: '2026-11-01', value: 610, invested: 600, gain: 10, realized: 0 }, { date: T, value: 630, invested: 600, gain: 30, realized: 0 }])
  })
  it('donne le même état que le rejeu complet, à chaque date', () => {
    let seed = 7
    const r = (k: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % k
    const ids = ['a', 'b', 'c'], txs = Array.from({ length: 60 }, () => tx({ assetId: ids[r(3)], type: r(3) ? 'buy' : 'sell', qty: 1 + r(4), unitPrice: r(5000) / 100, fees: r(300) / 100, date: addDays('2026-01-01', r(200)) }))
    const dates = Array.from({ length: 40 }, (_, i) => addDays('2026-01-01', i * 5))
    for (const d of timeline(txs, [], dates)) {
      const each = ids.map((id) => replay(txs.filter((t) => t.assetId === id), d.date))
      expect(d.invested).toBeCloseTo(each.reduce((s, x) => s + x.cost, 0), 4)
      expect(d.realized).toBeCloseTo(each.reduce((s, x) => s + x.realized, 0), 4)
      expect(d.value).toBeCloseTo(d.invested, 4) // sans cote : prix payé
    }
    for (const p of investedSeries(txs)) expect(p.value).toBeCloseTo(ids.reduce((s, id) => s + replay(txs.filter((t) => t.assetId === id), p.date).cost, 0), 4)
  })
})

describe('bilan', () => {
  const txs = [tx({ qty: 2, unitPrice: 10, fees: 2, date: '2025-05-01' }), tx({ type: 'sell', unitPrice: 30, fees: 1, date: '2026-01-05' }), tx({ assetId: 'b', unitPrice: 50, date: '2026-02-01' }), tx({ assetId: 'b', type: 'sell', unitPrice: 40, date: '2026-03-01' })]
  it('sépare les années, les ventes gagnantes et perdantes', () => {
    const b = balance(txs)
    expect(b.years.map(([y]) => y)).toEqual(['2026', '2025'])
    expect(b.years[0][1]).toEqual({ opened: 0, wasted: 0, spent: 50, sold: 69, soldUnknown: 0, realized: 8, wins: 18, losses: 10, bought: 1, soldQty: 2 })
    expect(b.all).toMatchObject({ spent: 72, sold: 69, realized: 8 })
  })
  it('résultat global = valeur + encaissé − dépensé', () => {
    const b = balance(txs), t = now(txs, { a: 40 }, ['a', 'b']), o = overall(t, b.all.spent)
    expect(o.result).toBeCloseTo(t.value + b.all.sold - b.all.spent, 6)
    expect(o.ratio).toBeCloseTo(o.result / 72, 6)
    expect(overall({ gain: 5, realized: 0 }, 0).ratio).toBeUndefined()
  })
  it('un lot redonne exactement ce qui a été payé', () => {
    for (const [total, qty] of [[10, 3], [100, 700], [0.01, 7], [49.99, 36], [1234.56, 9999]]) {
      const cost = ledger([tx({ qty, unitPrice: lotUnit(total, qty) })])[0].cost
      expect(Math.round(cost * 100) / 100).toBe(total)
    }
  })
})

/** Formes relevées le 25 décembre 2026 dans les réponses de TCGdex. */
const cm = (idProduct: number, trend: number, extra = {}) => ({ cardmarket: { idProduct, trend, avg7: trend, 'trend-holo': 0, ...extra } })
const STAMP = ['1re Édition']
const base1 = { variants: { firstEdition: true, holo: true, normal: false }, pricing: cm(273699, 349.06, { 'trend-holo': 123.63 }), variants_detailed: [
  { type: 'Holo', subtype: 'illimité', size: 'Standard', pricing: cm(273699, 349.06) }, { type: 'Holo', subtype: 'sans ombre', size: 'Standard', stamp: STAMP, pricing: cm(660224, 3096.21) }, { type: 'Holo', subtype: 'sans ombre', size: 'Standard', pricing: cm(660224, 3096.21) }] }
const fossil = { variants: { firstEdition: true, holo: true }, pricing: cm(273801, 63.67), variants_detailed: [{ type: 'Holo', size: 'Standard', pricing: cm(273801, 63.67) }, { type: 'Holo', size: 'Standard', stamp: STAMP, pricing: cm(273801, 63.67) }] }
const gym = { variants: { firstEdition: true, holo: true }, pricing: { cardmarket: null, tcgplayer: null }, variants_detailed: [{ type: 'holo', size: 'standard', pricing: { cardmarket: null } }, { type: 'holo', size: 'standard', stamp: ['1st-edition'], pricing: cm(274137, 14.62) }] }

describe('cote de chaque version', () => {
  it('Set de Base : la 1re édition a son propre prix', () => {
    expect(cardQuote(base1, 'firstEdition', 'trend')).toMatchObject({ price: 3096.21, productId: 660224, approx: true, approxWhy: 'shadowless' })
    expect(cardQuote(base1, 'holo', 'trend')).toMatchObject({ price: 349.06, productId: 273699, approx: undefined })
  })
  it('éditions mélangées par Cardmarket : le prix est signalé approché', () => {
    expect(cardQuote(fossil, 'firstEdition', 'trend')).toMatchObject({ price: 63.67, approx: true, approxWhy: 'editions' })
    expect(cardQuote(fossil, 'holo', 'trend')!.approx).toBeUndefined()
  })
  it('retrouve une cote absente de la fiche principale', () => {
    expect(cardQuote(gym, 'firstEdition', 'trend')).toMatchObject({ price: 14.62, approxWhy: 'editions' })
    expect(cardQuote(gym, 'holo', 'trend')).toMatchObject({ price: 14.62, approx: true })
  })
  it('ne prend jamais un tampon de tournoi ou un format géant pour la carte normale', () => {
    const c = { variants: { normal: true }, pricing: { cardmarket: null }, variants_detailed: [{ size: 'Jumbo', pricing: cm(1, 13) }, { size: 'Standard', stamp: ['PokeTour 1999'], pricing: cm(2, 398) }] }
    expect(cardQuote(c, 'normal', 'trend')).toBeUndefined()
  })
  it('sans détail des impressions, garde le calcul habituel', () => {
    const c = { variants: { normal: true, reverse: true }, pricing: cm(5, 2, { 'trend-holo': 6 }) }
    for (const v of ['normal', 'reverse', 'holo'] as const) expect(cardQuote(c, v, 'trend')).toEqual(pickQuote(c.pricing, c.variants, v, 'trend'))
  })
  it('lit les vrais noms de colonnes américains', () => {
    const p = { cardmarket: null, tcgplayer: { '1st-edition-holofoil': { marketPrice: 200 }, 'unlimited-holofoil': { marketPrice: 100 } } }
    expect(pickQuote(p, {}, 'holo', 'trend', 0.9)).toMatchObject({ price: 90, approx: undefined })
    expect(pickQuote(p, {}, 'firstEdition', 'trend', 0.9)).toMatchObject({ price: 180, approx: undefined })
  })
})

describe('ta valeur et le marché, côte à côte', () => {
  const noted: Valuation = { id: 'a', updatedAt: 5, at: new Date('2026-12-20T12:00').getTime(), price: 104.5, market: { price: 100, kind: 'trend' } }
  const rule = (p: Partial<AlertRule> = {}): AlertRule => ({ id: 'r', updatedAt: 1, target: 'all', kind: 'move', threshold: 20, window: 7, enabled: true, fired: {}, ...p })
  const d = (p = {}) => ({ ...emptyDump(), assets: [asset()], transactions: [tx({})], valuations: [noted], history: [hist({ '2026-12-20': 104.5 })], alertRules: [rule()], ...p })
  it('continue de suivre le marché sans toucher à ta valeur ni à sa courbe', () => {
    expect(assetsToQuote(d())).toHaveLength(1)
    const r = runDaily(d(), [quote({ price: 130, avg7: 100 })], T, 9)
    expect(r.history).toEqual([])
    expect(r.snapshots[0].value).toBe(104.5)
    expect(r.alertEvents[0].body).toContain('130,00')
    expect(r.alertEvents[0].body).toContain('Ta valeur notée : 104,50')
  })
  it('noter un prix ne déclenche rien tant que le marché ne bouge pas', () => {
    const r = runDaily(d({ quotes: [quote({ price: 100, avg7: 99 })], valuations: [] }), [], T, 9, [{ ...noted, price: 300 }])
    expect(r.alertEvents).toEqual([])
    expect(r.history[0].points[T]).toBe(300)
  })
  it('sans cote automatique, c’est ta valeur qui est suivie', () => {
    expect(signal(effectiveQuote(undefined, noted), hist({}))).toMatchObject({ quote: { price: 104.5 }, history: { id: 'a' } })
  })
  it('signale un prix à revoir', () => {
    const at = (p: Partial<Valuation>, q?: Quote, day = T) => doubt(effectiveQuotes(q ? [q] : [], [{ ...noted, ...p }]).get('a'), day)
    expect(at({}, quote({ price: 110 })).why).toBeUndefined()
    expect(at({}, quote({ price: 120 }))).toMatchObject({ why: 'moved', move: 0.2 })
    expect(at({}, undefined, '2027-01-25').why).toBe('old')
    expect(at({}, quote({ price: 120, kind: 'avg30' })).why).toBeUndefined() // autre nature de prix : pas comparable
    expect(doubt(undefined, T).why).toBe('none')
    expect(doubt(quote({ approx: true }), T).why).toBe('approx')
  })
  it('un changement de source ou de version ne passe pas pour une hausse', () => {
    const base = d({ valuations: [], quotes: [quote({ price: 50 })], history: [hist({ '2026-12-18': 50 })] })
    for (const q of [quote({ price: 90, source: 'tcgplayer', kind: 'tcgplayer', productId: undefined }), quote({ price: 300, productId: 2 }), quote({ price: 90, approx: true })]) {
      const r = runDaily(base, [q], T, 9)
      expect(r.alertEvents).toEqual([])
      expect(r.history[0].since).toBe(T)
    }
    expect(runDaily(base, [quote({ price: 90 })], T, 9).alertEvents).toHaveLength(1)
  })
})

describe('prix payé inconnu', () => {
  const lost = (p: Partial<Transaction> = {}) => tx({ unitPrice: 0, priceUnknown: true, ...p })
  const pos = (txs: Transaction[], price?: number) => buildPositions([asset()], txs, new Map(price ? [['a', quote({ price })]] : []))[0]
  it('compte dans la valeur, jamais dans le gain ; un cadeau à 0 € y compte', () => {
    expect(pos([lost()], 100)).toMatchObject({ value: 100, gain: 0, gainPct: 0, invested: 0, unknown: 1 })
    expect(pos([tx({ unitPrice: 0 })], 100)).toMatchObject({ value: 100, gain: 100, unknown: 0 })
  })
  it('le prix moyen et le gain portent sur les pièces au prix connu', () => {
    expect(pos([tx({ unitPrice: 40 }), lost()], 100)).toMatchObject({ qty: 2, value: 200, avgCost: 40, invested: 40, gain: 60, gainPct: 1.5, unknown: 1 })
  })
  it('une vente se répartit au prorata, et l’encaissé reste entier', () => {
    const txs = [tx({ unitPrice: 40 }), lost(), tx({ type: 'sell', unitPrice: 100, date: '2026-11-01' })]
    expect(pos(txs, 100)).toMatchObject({ qty: 1, unknown: 0.5, invested: 20, avgCost: 40, gain: 30, realized: 30 })
    expect(balance(txs).all).toMatchObject({ spent: 40, sold: 100, soldUnknown: 50, realized: 30 })
    const only = [lost(), tx({ type: 'sell', unitPrice: 100, date: '2026-11-01' })]
    expect(balance(only).all).toMatchObject({ sold: 100, soldUnknown: 100, realized: 0, wins: 0, losses: 0 })
  })
  it('n’invente pas de gain sur une période ni dans les alertes « prix moyen »', () => {
    const txs = [lost({ date: '2026-12-10' })]
    expect(periodResult(now(txs, { a: 100 }), txs, [], [], '2026-11-25', T)).toEqual({ gain: 0 })
    const old = [lost()]
    expect(periodResult(now(old, { a: 130 }), old, [hist({ '2026-11-20': 100 })], snap('2026-11-20'), '2026-11-25', T)).toEqual({ gain: 0 })
    const rule: AlertRule = { id: 'r', updatedAt: 1, target: 'all', kind: 'rise', threshold: 10, window: 'cost', enabled: true, fired: {} }
    expect(runDaily({ ...emptyDump(), assets: [asset()], transactions: old, alertRules: [rule] }, [quote()], T, 9).alertEvents).toEqual([])
  })
  it('ne change rien quand tous les prix sont connus', () => {
    const p = pos([tx({ qty: 3, unitPrice: 7, fees: 1 }), tx({ type: 'sell', unitPrice: 20, date: '2026-11-01' })], 15)
    expect(p.gain).toBeCloseTo(p.value - p.invested, 6)
  })
})
