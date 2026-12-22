// Génère src/data/catalog/bundled.json depuis un clone de github.com/tcgdex/cards-database (licence MIT).
// Usage : node tools/build-demo-catalog.mjs <chemin-du-clone>
import fs from 'node:fs'
import path from 'node:path'
const root = path.join(process.argv[2], 'data')
const pick = (block, only) => {
  const g = (l) => block?.match(new RegExp(`\\b${l}:\\s*(["'\`])((?:\\\\.|(?!\\1).)*)\\1`))?.[2]?.replace(/\\(.)/g, '$1')
  return only ? g(only) : g('fr') ?? g('en')
}
const nameBlock = (s) => s.match(/\n\tname:\s*\{([\s\S]*?)\}/)?.[1]
const TYPES = { Grass: 'g', Fire: 'r', Water: 'w', Lightning: 'l', Psychic: 'p', Fighting: 'f', Darkness: 'd', Metal: 'm', Dragon: 'n', Fairy: 'y', Colorless: 'c' }
const series = []
for (const f of fs.readdirSync(root).filter((f) => f.endsWith('.ts'))) {
  const src = fs.readFileSync(path.join(root, f), 'utf8')
  const id = src.match(/\n\s*id:\s*["'](.+?)["']/)?.[1]
  if (id === 'tcgp') continue // Pocket : cartes numériques, pas de stock physique
  const dir = path.join(root, f.slice(0, -3))
  const sets = []
  for (const sf of fs.readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const s = fs.readFileSync(path.join(dir, sf), 'utf8')
    const cdir = path.join(dir, sf.slice(0, -3))
    if (!fs.existsSync(cdir)) continue
    const cards = fs.readdirSync(cdir).filter((x) => x.endsWith('.ts')).map((cf) => {
      const c = fs.readFileSync(path.join(cdir, cf), 'utf8')
      const t = c.match(/\n\ttypes:\s*\[\s*["'](\w+)["']/)?.[1]
      return [cf.slice(0, -3), pick(nameBlock(c)) ?? '?', TYPES[t] ?? 't', c.match(/\n\trarity:\s*["'](.+?)["']/)?.[1] ?? '']
    }).sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true }))
    if (!cards.length || !/\n\s*id:/.test(s)) { console.log("ignoré", sf); continue }
    sets.push({
      id: s.match(/\n\s*id:\s*["'](.+?)["']/)[1], name: pick(nameBlock(s)) ?? sf.slice(0, -3), en: pick(nameBlock(s), 'en') ?? sf.slice(0, -3),
      official: Number(s.match(/official:\s*(\d+)/)?.[1] ?? cards.length),
      date: s.match(/releaseDate:[\s\S]*?(\d{4}-\d{2}-\d{2})/)?.[1] ?? '', cards,
    })
  }
  sets.sort((a, b) => a.date.localeCompare(b.date))
  if (sets.length) series.push({ id, name: pick(nameBlock(src)) ?? f.slice(0, -3), sets })
}
series.sort((a, b) => a.sets[0].date.localeCompare(b.sets[0].date))
const rar = [...new Set(series.flatMap((s) => s.sets.flatMap((x) => x.cards.map((c) => c[3]))))]
for (const s of series) for (const x of s.sets) for (const c of x.cards) c[3] = rar.indexOf(c[3])
fs.writeFileSync('src/data/catalog/bundled.json', JSON.stringify({ rarities: rar, series }))
for (const s of series) console.log(s.id, s.name, s.sets.map((x) => `${x.id}:${x.name}(${x.official}/${x.cards.length}) ${x.date}`).slice(-3).join(' | '))
console.log(rar.join(','), series.flatMap((s) => s.sets).length, 'sets', series.flatMap((s) => s.sets.flatMap((x) => x.cards)).length, 'cartes')
