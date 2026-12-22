// Fabrique data/sealed.json : les produits scellés Pokémon et leur cote du jour, à partir des deux fichiers
// que Cardmarket met en téléchargement public chaque jour. Usage : node tools/build-sealed.ts dist/data/sealed.json
import fs from 'node:fs'
import path from 'node:path'
import type { SealedFile, SealedRow } from '../src/core/tcgdex.ts'

const BASE = 'https://downloads.s3.cardmarket.com/productCatalog'
type Price = Partial<Record<'avg' | 'low' | 'trend' | 'avg1' | 'avg7' | 'avg30', number | null>> & { idProduct: number }

export function toSealed(list: { products?: { idProduct: number; name: string; categoryName?: string }[] }, guide: { createdAt?: string; priceGuides?: Price[] }): SealedFile {
  if (!Array.isArray(list.products) || !Array.isArray(guide.priceGuides)) throw new Error('Format Cardmarket inattendu')
  const prices = new Map(guide.priceGuides.map((p) => [p.idProduct, p]))
  const products = list.products.flatMap((p): SealedRow[] => {
    const q = prices.get(p.idProduct), v = (n?: number | null) => n || undefined
    const price = v(q?.trend) ?? v(q?.avg7) ?? v(q?.avg30) ?? v(q?.avg) ?? v(q?.low)
    return price ? [[p.idProduct, p.name, (p.categoryName ?? '').replace(/^Pok[eé]mon /, ''), price, v(q?.low), v(q?.avg1), v(q?.avg7), v(q?.avg30)]] : []
  })
  return { updated: guide.createdAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10), products }
}

if (process.argv[1]?.endsWith('build-sealed.ts')) {
  const get = async (p: string) => { const r = await fetch(`${BASE}/${p}`); if (!r.ok) throw new Error(`${p} : HTTP ${r.status}`); return r.json() }
  const out = process.argv[2] ?? 'dist/data/sealed.json'
  const file = toSealed(await get('productList/products_nonsingles_6.json') as never, await get('priceGuide/price_guide_6.json') as never)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(file))
  console.log(`${file.products.length} produits scellés cotés (${file.updated})`)
}
