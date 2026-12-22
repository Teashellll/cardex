// Fabrique photos.json : la photo de chaque produit scellé Pokémon, à partir du catalogue public tcgcsv.com
// (copie quotidienne de TCGplayer). Usage : node tools/build-photos.ts cache-photos/photos.json
import fs from 'node:fs'
import path from 'node:path'
import type { PhotoRow } from '../src/core/items.ts'

const BASE = 'https://tcgcsv.com/tcgplayer/3'
interface Product { name: string; imageUrl?: string; extendedData?: { name: string }[] }

/** tcgcsv : un produit avec un numéro ou une rareté est une carte ; sinon c'est du scellé. */
export const toPhotos = (l: Product[]): PhotoRow[] => l
  .filter((p) => /^https:\/\//.test(p.imageUrl ?? '') && !p.extendedData?.some((e) => e.name === 'Number' || e.name === 'Rarity') && !/^code card/i.test(p.name))
  .map((p) => [p.name, p.imageUrl!.replace('_200w', '_in_1000x1000')])

if (process.argv[1]?.endsWith('build-photos.ts')) {
  const get = async <T>(p: string): Promise<T[]> => {
    const r = await fetch(`${BASE}/${p}`, { headers: { 'User-Agent': 'Cardex/1.0.0' } })
    if (!r.ok) throw new Error(`${p} : HTTP ${r.status}`)
    return ((await r.json()) as { results: T[] }).results
  }
  const rows: PhotoRow[] = []
  for (const g of await get<{ groupId: number }>('groups')) {
    rows.push(...toPhotos(await get<Product>(`${g.groupId}/products`)))
    await new Promise((r) => setTimeout(r, 150)) // rythme demandé par tcgcsv
  }
  const out = process.argv[2] ?? 'dist/data/photos.json'
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.writeFileSync(out, JSON.stringify(rows))
  console.log(`${rows.length} photos de produits scellés`)
}
