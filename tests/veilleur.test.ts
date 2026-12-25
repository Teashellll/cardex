import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDump, mergeDumps } from '../src/core/merge'
import { githubStore } from '../src/data/sync/github'
import { watch } from '../tools/veilleur'
import { toSealed } from '../tools/build-sealed'
import { FakeGithub, json } from './fake-github'
import type { Dump } from '../src/core/types'

/** Faux TCGdex et faux ntfy, à côté du faux GitHub. */
let hub: FakeGithub, sent: { title: string; message: string }[] = []
beforeEach(() => {
  hub = new FakeGithub(); sent = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.includes('ntfy.sh')) { sent.push(JSON.parse(init.body as string)); return json({}) }
    if (url.includes('api.tcgdex.net')) return url.endsWith('x-1') ? json({ id: 'x-1', variants: { holo: true }, pricing: { cardmarket: { updated: '2026-12-22', trend: 30, avg7: 20 } } }) : json({}, 500)
    return hub.handle(url, init)
  })
})
const stock = (): Dump => ({ ...emptyDump(),
  assets: [{ id: 'a', updatedAt: 1, kind: 'card', name: 'Évoli', cardId: 'x-1', variant: 'holo' }, { id: 'b', updatedAt: 1, kind: 'card', name: 'En panne', cardId: 'x-2' }, { id: 'c', updatedAt: 1, kind: 'item', name: 'Display', marketId: 9 }],
  transactions: ['a', 'b', 'c'].map((assetId) => ({ id: 't' + assetId, updatedAt: 1, assetId, type: 'buy' as const, qty: 1, unitPrice: 10, fees: 0, date: '2026-01-01' })),
  alertRules: [{ id: 'r', updatedAt: 1, target: 'all', kind: 'rise', threshold: 25, window: 7, minPrice: 5, enabled: true, fired: {} }],
})

it('écrit et relit un fichier accentué', async () => {
  const s = githubStore('moi/d', 'cle')
  await s.push(stock())
  expect((await s.pull()).data?.assets[0].name).toBe('Évoli')
})
it('accepte un dépôt vide et explique une clé mal copiée', async () => {
  expect(await githubStore('moi/d', 'cle').pull()).toEqual({})
  await expect(githubStore('moi/d', 'cl•e').pull()).rejects.toThrow('caractère')
})
it('relève les cotes, prévient une seule fois et survit à un conflit', async () => {
  await githubStore('moi/d', 'cle').push(stock())
  hub.conflictOnce = true
  const sealed = toSealed({ products: [{ idProduct: 9, name: 'Booster Box', categoryName: 'Pokémon Display' }, { idProduct: 8, name: 'Sans prix' }] }, { createdAt: '2026-12-22T01:00:00', priceGuides: [{ idProduct: 9, trend: 120, low: 100, avg7: 118 }] })
  expect(sealed.products).toHaveLength(1)
  expect(await watch({ repo: 'moi/d', token: 'cle', topic: 'sujet', sealed })).toEqual({ quoted: 2, failed: 1, alerts: 1 })
  const d: Dump = hub.read('cardex-v2.json')
  expect(d.quotes.map((q) => q.price).sort()).toEqual([120, 30])
  expect(d.snapshots[0]).toMatchObject({ value: 160, invested: 30 })
  expect(sent).toHaveLength(1)
  expect(sent[0].title).toContain('Évoli')
  await watch({ repo: 'moi/d', token: 'cle', topic: 'sujet', sealed })
  expect(sent).toHaveLength(1)
  expect(mergeDumps(d, stock()).transactions).toHaveLength(3)
})

it('ne touche ni au prix noté à la main ni à son historique', async () => {
  await githubStore('moi/d', 'cle').push({ ...stock(), valuations: [{ id: 'a', updatedAt: 5, at: 5, price: 104.5 }] })
  await watch({ repo: 'moi/d', token: 'cle', topic: 'sujet' })
  const d: Dump = hub.read('cardex-v2.json')
  expect(d.valuations).toMatchObject([{ id: 'a', price: 104.5, updatedAt: 5 }])
  expect(d.snapshots[0].value).toBe(104.5 + 20) // Évoli notée 104,50 ; les deux autres comptées à leur prix d'achat
})
