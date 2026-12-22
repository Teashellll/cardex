import { beforeEach, expect, it, vi } from 'vitest'
import { emptyDump, mergeDumps } from '../src/core/merge'
import { githubStore } from '../src/data/sync/github'
import { watch } from '../tools/veilleur'
import { toSealed } from '../tools/build-sealed'
import type { Dump } from '../src/core/types'

/** Faux GitHub, faux TCGdex et faux ntfy : même contrat HTTP que les vrais. */
let file: string | undefined, sha = 0, sent: { title: string; message: string }[] = [], conflictOnce = false
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
beforeEach(() => {
  file = undefined; sha = 0; sent = []; conflictOnce = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.includes('ntfy.sh')) { sent.push(JSON.parse(init.body as string)); return json({}) }
    if (url.includes('api.tcgdex.net')) return url.endsWith('x-1') ? json({ id: 'x-1', variants: { holo: true }, pricing: { cardmarket: { updated: '2026-12-22', trend: 30, avg7: 20 } } }) : json({}, 500)
    if (url.includes('/git/blobs/')) return new Response(file)
    if (init.method === 'PUT') {
      const b = JSON.parse(init.body as string)
      if (conflictOnce) { conflictOnce = false; sha++; return json({}, 409) }
      if (file && b.sha !== `s${sha}`) return json({}, 409)
      file = new TextDecoder().decode(Uint8Array.from(atob(b.content), (c) => c.charCodeAt(0))); sha++
      return json({})
    }
    if (url.endsWith('/')) throw new TypeError('Failed to fetch') // comme le vrai GitHub depuis un navigateur
    if (url.endsWith('/contents')) return file ? json([{ name: 'cardex.json', sha: `s${sha}` }]) : json({}, 404)
    return json({ ok: 1 })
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
  conflictOnce = true
  const sealed = toSealed({ products: [{ idProduct: 9, name: 'Booster Box', categoryName: 'Pokémon Display' }, { idProduct: 8, name: 'Sans prix' }] }, { createdAt: '2026-12-22T01:00:00', priceGuides: [{ idProduct: 9, trend: 120, low: 100, avg7: 118 }] })
  expect(sealed.products).toHaveLength(1)
  expect(await watch({ repo: 'moi/d', token: 'cle', topic: 'sujet', sealed })).toEqual({ quoted: 2, failed: 1, alerts: 1 })
  const d: Dump = JSON.parse(file!)
  expect(d.quotes.map((q) => q.price).sort()).toEqual([120, 30])
  expect(d.snapshots[0]).toMatchObject({ value: 160, invested: 30 })
  expect(sent).toHaveLength(1)
  expect(sent[0].title).toContain('Évoli')
  await watch({ repo: 'moi/d', token: 'cle', topic: 'sujet', sealed })
  expect(sent).toHaveLength(1)
  expect(mergeDumps(d, stock()).transactions).toHaveLength(3)
})
