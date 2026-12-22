import type { RawCard, SealedFile } from '../../core/tcgdex.ts'
import type { CardRef } from '../catalog/index.ts'
import { addDays, today } from '../../core/dates.ts'
import type { ISODate } from '../../core/types.ts'

/** Cotes FICTIVES de la démonstration : stables d'une ouverture à l'autre, sans lien avec le marché. */
function rng(seed: string) {
  let h = 2166136261
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296 }
}
const BASE: Record<string, number> = { Common: 0.1, Uncommon: 0.2, Rare: 0.6, 'Double rare': 4, 'Ultra Rare': 14, 'Illustration rare': 22, 'Special illustration rare': 95, 'Hyper rare': 28, 'Mega Hyper Rare': 180, 'Rare Holo': 9, 'Holo Rare': 7, 'Secret Rare': 45 }

/** Marche aléatoire de `days` jours qui se termine sur la cote du jour. */
export function demoWalk(id: string, base: number, days = 330): Record<ISODate, number> {
  const r = rng(id), now = today(), drift = (r() - 0.62) * 0.0045
  let p = base
  const out: Record<ISODate, number> = {}
  let shock = 0
  for (let i = 0; i < days; i++) {
    out[addDays(now, -i)] = Math.max(0.02, Math.round(p * 100) / 100)
    if (r() < 0.012) shock = (r() - 0.45) * 0.05
    shock *= 0.8
    p *= 1 + drift + shock + (r() - 0.5) * 0.022
  }
  return out
}
export function demoBase(c: { id: string; rarity: string; set: { date: string } }) {
  const r = rng('b' + c.id)
  const old = c.set.date < '2004' ? 6 : 1
  return Math.round((BASE[c.rarity] ?? 1.2) * old * (0.5 + r() * 1.6) * 100) / 100
}
export function demoCard(c: CardRef): RawCard {
  const w = demoWalk(c.id, demoBase(c)), d = Object.values(w)
  const avg = (n: number) => Math.round((d.slice(0, n).reduce((a, b) => a + b, 0) / n) * 100) / 100
  const plain = ['Common', 'Uncommon', 'Rare'].includes(c.rarity)
  const holo = Math.round(d[0] * 180) / 100
  return {
    id: c.id, localId: c.localId, name: c.name, rarity: c.rarity, set: { id: c.set.id, name: c.set.name },
    variants: plain ? { normal: true, reverse: true } : { holo: true },
    pricing: { cardmarket: { updated: today(), trend: d[0], low: Math.round(d[0] * 70) / 100, avg1: d[1], avg7: avg(7), avg30: avg(30), ...(plain ? { 'trend-holo': holo, 'avg7-holo': holo, 'avg30-holo': holo } : {}) } },
  }
}
export const demoSealed: SealedFile = {
  updated: today(),
  products: ([[1, 'Display Écarlate et Violet 151 (démo)', 'Display', 310], [2, 'Coffret Dresseur d’Élite Évolutions Prismatiques (démo)', 'ETB', 148], [3, 'Booster Règne Delta (démo)', 'Booster', 6.4], [4, 'Display Règne Delta (démo)', 'Display', 189], [5, 'Coffret Dresseur d’Élite Règne Delta (démo)', 'ETB', 64]] as [number, string, string, number][])
    .map(([id, n, c, p]) => { const d = Object.values(demoWalk('s' + id, p)); return [id, n, c, d[0], Math.round(d[0] * 90) / 100, d[1], d[7], d[30]] }),
}
