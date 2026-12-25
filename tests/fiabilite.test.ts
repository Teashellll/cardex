import { describe, expect, it } from 'vitest'
import { emptyDump, fingerprint, mergeDumps } from '../src/core/merge'
import { migrate, problems, readDump } from '../src/core/schema'
import { restorePlan } from '../src/core/restore'
import { replay, shortfall } from '../src/core/portfolio'
import { runDaily } from '../src/core/daily'
import { effectiveQuotes } from '../src/core/valuation'
import { cleanMarketLink, marketUrl } from '../src/shared/labels'
import type { Asset, Dump, Quote, Rec, TableName, Transaction } from '../src/core/types'

/** Chaque test rejoue une perte ou un faux chiffre constaté pendant l'audit. */
const tx = (p: Partial<Transaction>): Transaction => ({ id: 't', updatedAt: 1, assetId: 'a', type: 'buy', qty: 1, unitPrice: 10, fees: 0, date: '2026-05-10', ...p })
const card = (p: Partial<Asset> & { marketLink?: string } = {}) => ({ id: 'a', updatedAt: 1, kind: 'card', name: 'X', cardId: 'x', variant: 'holo', ...p }) as Asset
const quote = (p: Partial<Quote>): Quote => ({ id: 'a', updatedAt: 1, fetchedAt: 1, price: 120, source: 'cardmarket', kind: 'trend', ...p })
const v1 = (p: Record<string, unknown>) => { const { valuations: _, links: __, ...d } = emptyDump(); return { ...d, version: 1, ...p } }
const apply = (d: Dump, w: Partial<Record<TableName, Rec[]>>) => mergeDumps(d, { ...emptyDump(), ...w } as Dump)

describe('prix notés et liens', () => {
  it("un prix noté survit à l'actualisation d'un appareil qui ne l'avait pas reçu", () => {
    const base = { ...emptyDump(), assets: [card()], transactions: [tx({})], quotes: [quote({ updatedAt: 50 })] }
    const pc = mergeDumps(base, { ...emptyDump(), valuations: [{ id: 'a', updatedAt: 100, at: 100, price: 104.5 }] })
    const phone = apply(base, runDaily(base, [quote({ updatedAt: 200, price: 121 })], '2026-12-25', 200) as never)
    for (const d of [mergeDumps(pc, phone), mergeDumps(phone, pc)]) expect(effectiveQuotes(d.quotes, d.valuations).get('a')).toMatchObject({ price: 104.5, source: 'manual' })
  })
  it('un lien Cardmarket survit à une modification de la fiche ailleurs', () => {
    const url = 'https://www.cardmarket.com/fr/Pokemon/Products/Singles/X/Y'
    const pc = readDump(v1({ assets: [card({ updatedAt: 100, marketLink: url })] })), phone = readDump(v1({ assets: [card({ updatedAt: 200 })] }))
    expect(mergeDumps(pc, phone).links).toMatchObject([{ id: 'a', url }])
  })
  it("enlever le prix noté fait réapparaître la cote automatique, même hors ligne", () => {
    expect(effectiveQuotes([quote({ price: 121 })], [{ id: 'a', updatedAt: 9, at: 1, price: 5, deleted: true }]).get('a')?.price).toBe(121)
  })
  it('une adresse abîmée ne fait plus tomber la fiche', () => {
    expect(() => marketUrl({ ...card(), marketLink: 'pas-une-adresse' } as never)).not.toThrow()
    expect(cleanMarketLink('pas-une-adresse')).toBeUndefined()
  })
})

describe('changement de format', () => {
  const old = v1({ assets: [card({ updatedAt: 7, marketLink: 'https://x' })], transactions: [tx({})], quotes: [quote({ source: 'manual', price: 99, updatedAt: 8, fetchedAt: 6 })] })
  it('garde tout, et se rejoue sans effet', () => {
    const d = readDump(old)
    expect(d.valuations).toEqual([{ id: 'a', updatedAt: 8, at: 6, price: 99 }])
    expect(d.links).toEqual([{ id: 'a', updatedAt: 7, url: 'https://x' }])
    expect(d.assets[0]).not.toHaveProperty('marketLink')
    expect(d.transactions).toHaveLength(1)
    expect(migrate(d).changed).toBe(false)
    expect(mergeDumps(d, readDump(old))).toEqual({ ...d, exportedAt: 0 })
  })
  it('refuse un format plus récent, un autre fichier, un fichier abîmé', () => {
    expect(() => readDump({ ...emptyDump(), version: 3 })).toThrow('plus récente')
    expect(() => readDump({ bonjour: 1 })).toThrow('sauvegarde')
    expect(() => readDump({ ...emptyDump(), transactions: [{ nom: 'sans identifiant' }] })).toThrow('abîmé')
    expect(() => readDump({ ...emptyDump(), assets: 'x' })).toThrow('abîmé')
  })
  it('signale les lignes illisibles avant un import', () => {
    expect(problems({ ...emptyDump(), assets: [card()], transactions: [tx({ qty: 1.5 }), tx({ id: 'u', assetId: 'inconnu' })], quotes: [quote({ price: NaN })] })).toHaveLength(3)
    expect(problems({ ...emptyDump(), assets: [card()], transactions: [tx({})], quotes: [quote({})] })).toEqual([])
  })
})

describe('fusion', () => {
  it("conserve une table que cette version ne connaît pas", () => {
    const d = mergeDumps(emptyDump(), { ...emptyDump(), ouvertures: [{ id: 'o', updatedAt: 5 }] } as Dump)
    expect((d as unknown as Record<string, unknown>).ouvertures).toEqual([{ id: 'o', updatedAt: 5 }])
  })
  it('à date égale, les deux appareils choisissent la même ligne', () => {
    const a = { ...emptyDump(), transactions: [tx({ unitPrice: 10 })] }, b = { ...emptyDump(), transactions: [tx({ unitPrice: 20 })] }
    expect(mergeDumps(a, b).transactions).toEqual(mergeDumps(b, a).transactions)
    expect(fingerprint(a)).not.toBe(fingerprint(b))
  })
})

describe('restauration', () => {
  it('fait revenir une ligne supprimée par erreur, partout', () => {
    const backup = { ...emptyDump(), transactions: [tx({ updatedAt: 100 })] }, now = { ...emptyDump(), transactions: [tx({ updatedAt: 200, deleted: true }), tx({ id: 'apres', updatedAt: 150 })] }
    const p = restorePlan(now, backup, 300)
    expect(p).toMatchObject({ back: 1, gone: 1, changed: 0 })
    const restored = apply(now, p.writes), other = mergeDumps(now, restored)
    expect(other.transactions.filter((t) => !t.deleted).map((t) => t.id)).toEqual(['t'])
    expect(restorePlan(restored, backup, 400).writes).toEqual({})
  })
  it("l'emporte même si l'autre appareil a une horloge en avance", () => {
    const p = restorePlan({ ...emptyDump(), transactions: [tx({ updatedAt: 9999, deleted: true })] }, { ...emptyDump(), transactions: [tx({})] }, 300)
    expect(p.writes.transactions![0].updatedAt).toBe(10000)
  })
})

describe('ventes impossibles', () => {
  it('repère une vente datée avant son achat, et combien il manque', () => {
    expect(shortfall([tx({}), tx({ id: 'v', type: 'sell', date: '2026-05-01' })])).toEqual({ missing: 1, date: '2026-05-01' })
    expect(shortfall([tx({ qty: 2 }), tx({ id: 'v', type: 'sell', qty: 2, date: '2026-05-10', updatedAt: 0 })]).missing).toBe(0) // même jour : l'achat passe d'abord
  })
  it('ne change pas le calcul des ventes valables', () => {
    expect(replay([tx({ qty: 2 }), tx({ id: 'v', type: 'sell', unitPrice: 50, date: '2026-06-01' })])).toMatchObject({ qty: 1, realized: 40 })
  })
})
