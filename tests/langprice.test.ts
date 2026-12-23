import { beforeEach, expect, it, vi } from 'vitest'
import { cleanMarketLink, marketUrl } from '../src/shared/labels'
import { assetCondition, assetLang, fetchLangPrices, parseLangRows } from '../src/core/langprice'
import { fetchQuotes, type QuoteOptions } from '../src/core/tcgdex'
import { runDaily } from '../src/core/daily'
import { referencePrice } from '../src/core/quotes'
import { emptyDump } from '../src/core/merge'
import type { Asset, Quote, Transaction } from '../src/core/types'

let calls: string[] = [], status = 200
beforeEach(() => {
  calls = []; status = 200
  vi.stubGlobal('fetch', async (url: string) => { calls.push(url); const ids = new URL(url).searchParams.get('cardmarket_ids')!.split(','); return new Response(JSON.stringify({ data: ids.map((id) => ({ cardmarket_id: Number(id), prices: { cardmarket: { currency: 'EUR', lowest_near_mint: 100, lowest_near_mint_FR: 159 } } })) }), { status }) })
})
const tx = (p: Partial<Transaction>): Transaction => ({ id: Math.random() + '', updatedAt: 1, assetId: 'a', type: 'buy', qty: 1, unitPrice: 1, fees: 0, date: '2026-01-01', ...p })
const asset = (p: Partial<Asset> = {}): Asset => ({ id: 'a', updatedAt: 1, kind: 'card', name: 'X', cardId: 'x', variant: 'holo', ...p })
const card = { id: 'x', localId: '1', name: 'X', variants: { holo: true }, pricing: { cardmarket: { idProduct: 7, trend: 300, low: 150, avg7: 290 } } }
const opts = (p: Partial<QuoteOptions> = {}): QuoteOptions => ({ basis: 'lang', at: 5, now: '2026-12-23', getCard: async () => card, langOf: () => 'FR', previous: new Map(), langPrices: async (k, ids) => (await fetchLangPrices(k, ids, 'cle', 5)).prices, ...p })

it('lit chaque langue séparément, cartes et items', () => {
  expect(parseLangRows('cards', { data: [{ cardmarket_id: 1, prices: { cardmarket: { currency: 'EUR', lowest_near_mint: 10, lowest_near_mint_FR: 12, lowest_near_mint_DE: null } } }] }).get(1)).toEqual({ EN: 10, FR: 12 })
  expect(parseLangRows('products', { data: [{ cardmarket_id: 2, prices: { cardmarket: { lowest: 90, lowest_FR: 95 } } }] }).get(2)).toEqual({ EN: 90, FR: 95 })
  expect(parseLangRows('cards', { message: 'x' }).size).toBe(0)
})
it('groupe par 20 et respecte le budget', async () => {
  const r = await fetchLangPrices('cards', Array.from({ length: 65 }, (_, i) => i + 1), 'cle', 3)
  expect([calls.length, r.used, r.status, r.prices.size]).toEqual([3, 3, 'quota', 60])
})
it('signale une clé refusée sans insister', async () => {
  status = 403
  expect(await fetchLangPrices('cards', Array.from({ length: 65 }, (_, i) => i + 1), 'cle', 9)).toMatchObject({ used: 1, status: 'key' })
})
it('prend la langue du dernier achat, français par défaut', () => {
  expect(assetLang('a', [tx({ lang: 'EN' }), tx({ lang: 'DE', date: '2026-05-01' })])).toBe('DE')
  expect(assetLang('a', [])).toBe('FR')
})
it('utilise le prix français, jamais le prix bas toutes langues', async () => {
  expect((await fetchQuotes([asset()], opts())).quotes[0]).toMatchObject({ price: 159, kind: 'lang:FR', langDate: '2026-12-23' })
  expect((await fetchQuotes([asset()], opts({ langPrices: undefined }))).quotes[0]).toMatchObject({ price: 300, kind: 'trend', langMissing: 'FR' })
  expect((await fetchQuotes([asset({ variant: 'reverse' })], opts())).quotes[0]).toMatchObject({ price: 300, langMissing: 'FR' })
})
it('ne redemande pas un prix du jour et garde un relevé récent en cas de panne', async () => {
  const old = (langDate: string): Quote => ({ id: 'a', updatedAt: 1, fetchedAt: 1, price: 140, source: 'cardmarket', kind: 'lang:FR', langDate })
  await fetchQuotes([asset()], opts({ previous: new Map([['a', old('2026-12-23')]]) }))
  expect(calls).toHaveLength(0)
  status = 500
  expect((await fetchQuotes([asset()], opts({ previous: new Map([['a', old('2026-12-20')]]) }))).quotes[0].price).toBe(140)
  expect((await fetchQuotes([asset()], opts({ previous: new Map([['a', old('2026-11-20')]]) }))).quotes[0].price).toBe(300)
})
it('changer de nature de cote ne déclenche pas de fausse alerte', () => {
  const prev: Quote = { id: 'a', updatedAt: 1, fetchedAt: 1, price: 300, source: 'cardmarket' }, fr: Quote = { ...prev, price: 159, kind: 'lang:FR', avg7: 290 }
  const d = { ...emptyDump(), assets: [asset()], transactions: [tx({})], quotes: [prev], history: [{ id: 'a', updatedAt: 1, points: { '2026-12-16': 300 } }], alertRules: [{ id: 'r', updatedAt: 1, target: 'all', kind: 'move' as const, threshold: 10, window: 7 as const, enabled: true, fired: {} }] }
  const r = runDaily(d, [fr], '2026-12-23', 9)
  expect(r.alertEvents).toHaveLength(0)
  expect(r.history[0].since).toBe('2026-12-23')
  expect(referencePrice(7, '2026-12-30', fr, { ...r.history[0] })).toBe(159)
})

it('ouvre les offres françaises dans l’état de la carte', () => {
  expect(assetCondition('a', [tx({ condition: 'NM' }), tx({ condition: 'EX', date: '2026-05-01' })])).toBe('EX')
  const u = new URL(marketUrl({ name: 'X', kind: 'card' }, { productId: 918982, lang: 'FR', condition: 'EX' }))
  expect(Object.fromEntries(u.searchParams)).toEqual({ idProduct: '918982', sellerCountry: '12', language: '2', minCondition: '3' })
  expect(marketUrl({ name: 'Display', kind: 'item', marketId: 5 }, { lang: 'FR', condition: 'NM' })).not.toContain('minCondition')
})

it('garde le lien exact collé et complète seulement les filtres absents', () => {
  const link = 'https://www.cardmarket.com/fr/Pokemon/Products/Singles/Delta-Reign/Mega-Rayquaza-ex-V2-DLR138'
  const u = new URL(marketUrl({ name: 'X', kind: 'card', marketLink: link + '?language=1' }, { productId: 5, lang: 'FR', condition: 'NM' }))
  expect(u.origin + u.pathname).toBe(link)
  expect(Object.fromEntries(u.searchParams)).toEqual({ language: '1', sellerCountry: '12', minCondition: '2' })
  expect(cleanMarketLink(`Regarde : ${link}?language=2 merci`)).toBe(link + '?language=2')
  expect(cleanMarketLink(link.replace('https://www.', ''))).toBe(link)
  expect(cleanMarketLink('https://www.cardmarket.com/fr/Pokemon/Products/Sealed-Products/Delta-Reign-Booster')).toBeDefined()
  for (const bad of ['https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=x', 'https://www.cardmarket.com/fr/Pokemon/Products/Singles/Delta-Reign', 'https://evil.com/?u=x', 'https://evil-cardmarket.com.evil.fr/fr/Pokemon', 'bonjour']) expect(cleanMarketLink(bad)).toBeUndefined()
})
