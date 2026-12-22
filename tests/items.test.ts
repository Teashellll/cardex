import { expect, it } from 'vitest'
import { findSet, rankProducts, typeFromName } from '../src/core/items'
import { toPhotos } from '../tools/build-photos'

const S = (id: string, name: string, en: string, date: string, serieName = 'Série') => ({ id, name, en, date, serieName })
const sets = [S('sv01', 'Écarlate et Violet', 'Scarlet & Violet', '2023-03', 'Écarlate et Violet'), S('sv03.5', '151', '151', '2023-09'), S('sv08.5', 'Évolutions Prismatiques', 'Prismatic Evolutions', '2025-01'), S('xy12', 'Évolutions', 'Evolutions', '2016-11')]
const products = ['Evolutions Booster Box', 'Prismatic Evolutions Booster Bundle', 'Prismatic Evolutions Elite Trainer Box', 'Prismatic Evolutions Elite Trainer Box Case', '151 Booster Pack']

it('trouve l’extension dans un nom français', () => {
  expect(findSet('Display Évolutions Prismatiques', sets)?.id).toBe('sv08.5')
  expect(findSet('Display Écarlate et Violet 151', sets)?.id).toBe('sv03.5')
  expect(findSet('Display Écarlate et Violet', sets)?.id).toBe('sv01')
  expect(findSet('Classeur bleu', sets)).toBeUndefined()
})
it('devine le type', () => expect(['Coffret Dresseur d’Élite 151', 'Display X', 'Tripack Y', 'Booster Z', 'Pokébox'].map(typeFromName)).toEqual(['ETB', 'Display', 'Tripack', 'Booster', 'Tin']))
it('relie un nom français au produit anglais', () => {
  const find = (q: string) => rankProducts(products, (x) => x, q, findSet(q, sets))[0]
  expect(find('Coffret Dresseur d’Élite Évolutions Prismatiques')).toBe('Prismatic Evolutions Elite Trainer Box')
  expect(find('Booster 151')).toBe('151 Booster Pack')
  expect(find('Display Évolutions')).toBe('Evolutions Booster Box')
  expect(rankProducts(products, (x) => x, 'Classeur bleu')).toEqual([])
})
it('ne garde que les photos de scellé', () => expect(toPhotos([{ name: 'ETB', imageUrl: 'https://x/1_200w.jpg', extendedData: [] }, { name: 'Pikachu', imageUrl: 'https://x/2_200w.jpg', extendedData: [{ name: 'Number' }] }])).toEqual([['ETB', 'https://x/1_in_1000x1000.jpg']]))
