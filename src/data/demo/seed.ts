import { movements } from '../../core/openings.ts'
import { putRaw } from '../db.ts'
import { getCardRef, getSeries, type CardRef } from '../catalog/index.ts'
import { cardAssetId } from '../actions.ts'
import { demoBase, demoCard, demoSealed, demoWalk } from './prices.ts'
import { addDays, today } from '../../core/dates.ts'
import { buildPositions, totals } from '../../core/portfolio.ts'
import { pickQuote } from '../../core/quotes.ts'
import type { AlertRule, Asset, PriceHistory, Opening, Quote, Snapshot, Transaction, Variant, Wish } from '../../core/types.ts'

/** Remplit la démonstration avec un stock fictif réparti sur dix mois. */
export async function seedDemo() {
  const now = today(), at = Date.now()
  const picks: [string, number, number, number][] = [ // carte, quantité, âge de l'achat en jours, prix payé / cote du jour d'achat
    ['sv03.5-199', 1, 290, 0.86], ['sv03.5-200', 1, 240, 0.9], ['sv03.5-006', 2, 290, 0.8], ['sv03.5-168', 1, 200, 1.05], ['sv08.5-161', 1, 150, 0.92], ['sv08.5-155', 1, 150, 1.1],
    ['base1-4', 1, 260, 0.78], ['base1-15', 1, 120, 0.95], ['neo1-9', 1, 95, 1], ['sv10-231', 1, 80, 0.93], ['me01-180', 1, 60, 0.97], ['me06-120', 2, 28, 0.9], ['me06-131', 1, 21, 1.04], ['swsh7-215', 1, 175, 0.88], ['swsh12.5gg-GG44', 1, 130, 0.9],
  ]
  const assets: Asset[] = [], txs: Transaction[] = [], quotes: Quote[] = [], history: PriceHistory[] = []
  const rec = { updatedAt: 1 }
  const add = (a: Omit<Asset, 'updatedAt'>, walk: Record<string, number>, q: Partial<Quote>, qty: number, age: number, ratio: number) => {
    assets.push({ ...a, ...rec })
    history.push({ id: a.id, ...rec, points: walk })
    quotes.push({ id: a.id, ...rec, price: walk[now], source: 'demo', sourceDate: now, fetchedAt: at, ...q })
    const buy = (n: number, g: number, r: number, i: number) => txs.push({ id: `${a.id}#${i}`, ...rec, assetId: a.id, type: 'buy', qty: n, unitPrice: Math.max(0.05, Math.round(walk[addDays(now, -g)] * r * 100) / 100), fees: 0, date: addDays(now, -g), condition: a.kind === 'card' ? 'NM' : undefined, lang: 'FR' })
    buy(qty, age, ratio, 0)
    if (qty > 1) buy(1, Math.round(age / 2), 1.02, 1)
  }
  const card = (c: CardRef, qty: number, age: number, ratio: number) => {
    const raw = demoCard(c), variant: Variant = raw.variants?.holo ? 'holo' : 'normal'
    const q = pickQuote(raw.pricing, raw.variants, variant, 'trend')!
    add({ id: cardAssetId(c.id, variant), kind: 'card', name: c.name, cardId: c.id, localId: c.localId, setId: c.set.id, setName: c.set.name, serieId: c.set.serieId, setOfficial: c.set.official, type: c.type, variant },
      demoWalk(c.id, demoBase(c)), { ...q, source: 'demo' }, qty, age, ratio)
  }
  for (const [id, ...r] of picks) { const c = await getCardRef(id); if (c) card(c, ...r) }
  // De quoi remplir le classeur : une partie des communes de deux extensions.
  const sets = (await getSeries()).flatMap((s) => s.sets)
  for (const [id, step, age] of [['sv03.5', 3, 285], ['me06', 2, 30]] as const) {
    const cards = sets.find((s) => s.id === id)?.cards.filter((c) => Number(c.localId) <= 100 && Number(c.localId) % step !== 0) ?? []
    for (const c of cards) if (!assets.some((a) => a.cardId === c.id)) card(c, 1, age, 0.5)
  }
  for (const [i, qty, age, ratio] of [[1, 1, 270, 0.8], [2, 1, 160, 0.85], [3, 8, 35, 0.95], [4, 1, 40, 0.92]] as const) {
    const [marketId, name, itemType] = demoSealed.products[i - 1]
    add({ id: `item:demo${i}`, kind: 'item', name, itemType, marketId }, demoWalk('s' + marketId, [310, 148, 6.4, 189][i - 1]), {}, qty, age, ratio)
  }
  txs.push({ id: 'sell1', ...rec, assetId: 'item:demo3', type: 'sell', qty: 3, unitPrice: 7.5, fees: 1.2, date: addDays(now, -9), lang: 'FR' })

  // Deux boosters ouverts il y a cinq jours.
  const pulled = ['me06-083', 'me06-029'].flatMap((id) => assets.find((a) => a.cardId === id) ?? [])
  const openings: Opening[] = [{ id: 'open1', ...rec, assetId: 'item:demo3', qty: 2, date: addDays(now, -5), contents: pulled.map((a) => ({ assetId: a.id, qty: 1, value: history.find((h) => h.id === a.id)!.points[addDays(now, -5)], condition: 'NM', lang: 'FR' })) }]
  const moves = movements(txs, openings)

  const snapshots: Snapshot[] = []
  for (let i = 290; i >= 0; i--) {
    const d = addDays(now, -i)
    const q = new Map(history.map((h) => [h.id, { id: h.id, ...rec, price: h.points[d], source: 'demo' as const, fetchedAt: at }]))
    const t = totals(buildPositions(assets, moves.filter((x) => x.date <= d), q))
    if (t.count) snapshots.push({ id: d, ...rec, value: t.value, invested: t.invested })
  }
  const rule = (id: string, p: Partial<AlertRule>): AlertRule => ({ id, ...rec, target: 'all', kind: 'move', threshold: 5, window: 7, minPrice: 5, enabled: true, fired: {}, ...p })
  const zard = assets.find((a) => a.cardId === 'sv03.5-199')!, zq = quotes.find((q) => q.id === zard.id)!
  await putRaw({ assets, transactions: txs, openings, quotes, history, snapshots })
  await putRaw({ alertRules: [rule('demo-all', {}), rule('demo-zard', { target: zard.id, kind: 'above', threshold: Math.ceil(zq.price * 1.15 / 5) * 5 })] })
  const wish = await getCardRef('sv03.5-201')
  if (wish) await putRaw({ wishes: [{ id: wish.id, ...rec, name: wish.name, setName: wish.set.name } as Wish] })
}
