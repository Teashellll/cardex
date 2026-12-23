import { useMemo, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { getCard, getCardRef, getSeries, type CardRef, type SetInfo } from '../../data/catalog/index.ts'
import { getBasis } from '../../data/actions.ts'
import { langEnabled, langPrices } from '../../data/langPrices.ts'
import { useTable } from '../../data/db.ts'
import { go } from '../../app/router.ts'
import { useAsync, useOwned } from '../../shared/hooks.ts'
import { openCard, toCardLike } from '../../shared/CardSheet.tsx'
import { rarity } from '../../shared/labels.ts'
import { CardImage } from '../../ui/CardImage.tsx'
import { Button, Empty, Progress, Section, Segmented, toast } from '../../ui/kit.tsx'
import { BookOpen, ChevronLeft, Copy, Heart, Search } from '../../ui/icons.ts'
import { longDate, money, normalize, plural } from '../../core/format.ts'
import { pool } from '../../core/tcgdex.ts'
import { pickQuote } from '../../core/quotes.ts'

/** Numérotée = dans le compte officiel (1 à 165 pour une extension de 165). Le reste : cartes secrètes. */
const isMain = (c: CardRef) => (/^\d+$/.test(c.localId) ? Number(c.localId) <= c.set.official : c.set.cards.length === c.set.official)
export function completion(set: SetInfo, owned: Map<string, number>) {
  let main = 0, mainOwned = 0, total = 0, totalOwned = 0
  for (const c of set.cards) {
    const o = owned.has(c.id) ? 1 : 0
    total++; totalOwned += o
    if (isMain(c)) { main++; mainOwned += o }
  }
  return { main, mainOwned, total, totalOwned }
}

function SetTile({ set, owned }: { set: SetInfo; owned: Map<string, number> }) {
  const c = completion(set, owned)
  return <button type="button" className={'settile' + (c.main && c.mainOwned === c.main ? ' done' : '')} onClick={() => go('collection', set.id)}>
    <b>{set.name}</b><small>{set.date && set.date < '9999' ? set.date.slice(0, 4) : ''}</small>
    <Progress value={c.mainOwned} max={c.main} label={`${set.name} : ${c.mainOwned} sur ${c.main}`} />
    <span className="num">{c.mainOwned}/{c.main}{c.totalOwned > c.mainOwned && ` et ${plural(c.totalOwned - c.mainOwned, 'secrète')}`}</span>
  </button>
}

function SetPage({ set, owned }: { set: SetInfo; owned: Map<string, number> }) {
  const [f, setF] = useState<'all' | 'have' | 'miss' | 'wish'>('all'), [scope, setScope] = useState<'main' | 'full'>('full'), [cost, setCost] = useState('')
  const wishes = new Set(useTable('wishes').map((w) => w.id))
  const c = completion(set, owned), secret = c.total > c.main
  const inScope = set.cards.filter((x) => scope === 'full' || isMain(x))
  const list = inScope.filter((x) => (f === 'have' ? owned.has(x.id) : f === 'miss' ? !owned.has(x.id) : f === 'wish' ? wishes.has(x.id) : true))
  const missing = inScope.filter((x) => !owned.has(x.id))
  const estimate = async () => {
    let sum = 0, french = 0, done = 0
    const found: { price: number; id?: number }[] = []
    await pool(missing, 6, async (x) => {
      const card = await getCard(x.id).catch(() => undefined)
      const q = card && pickQuote(card.pricing, card.variants, card.variants?.normal ? 'normal' : 'holo', getBasis())
      if (q) found.push({ price: q.price, id: q.productId })
      setCost(`Calcul en cours : ${++done}/${missing.length}`)
    })
    const byLang = getBasis() === 'lang' && langEnabled() ? await langPrices('cards', found.flatMap((x) => x.id ?? [])) : undefined
    for (const x of found) { const fr = x.id ? byLang?.get(x.id)?.FR : undefined; if (fr) french++; sum += fr ?? x.price }
    const quoted = found.length
    setCost(quoted ? `Environ ${money(sum)} pour ${plural(quoted, 'carte manquante', 'cartes manquantes')}${quoted < missing.length ? ` (${missing.length - quoted} sans cote)` : ''}. ${french ? `Prix français pour ${french} d’entre elles, tendance toutes langues pour le reste.` : 'Calculé sur la tendance toutes langues.'}` : 'Aucune cote disponible pour le moment.')
  }
  const copy = () => navigator.clipboard.writeText(`${set.name} : ${plural(missing.length, 'carte manquante', 'cartes manquantes')}\n` + missing.map((x) => `${x.localId} ${x.name}`).join('\n')).then(() => toast('Liste copiée.'), () => toast('Le navigateur refuse la copie.'))
  return <div className="page">
    <Button kind="ghost" icon={ChevronLeft} onClick={() => go('collection')}>Toutes les séries</Button>
    <header className="sethead"><h1>{set.name}</h1><p className="muted">{set.serieName}{set.date && set.date < '9999' ? `, sortie le ${longDate(set.date)}` : ''}</p>
      <div className="sethead-row"><p className="figure">{c.main ? Math.floor((c.mainOwned / c.main) * 100) : 0} %</p><div><Progress value={c.mainOwned} max={c.main} label="Avancement" /><p>{c.mainOwned} cartes sur {c.main}{c.mainOwned < c.main ? `, il t’en manque ${c.main - c.mainOwned}` : ' : extension complète'}{secret && `. Avec les secrètes : ${c.totalOwned} sur ${c.total}.`}</p></div></div>
    </header>
    <div className="tools">
      <Segmented label="Afficher" value={f} onChange={setF} options={[['all', 'Toutes'], ['have', 'Possédées'], ['miss', 'Manquantes'], ['wish', 'Recherchées']]} />
      {secret && <label className="check"><input type="checkbox" checked={scope === 'full'} onChange={(e) => { setScope(e.target.checked ? 'full' : 'main'); setCost('') }} />Avec les secrètes</label>}
    </div>
    {missing.length > 0 && <div className="row wrap">{cost ? <p className="summary">{cost}</p> : <Button onClick={() => void estimate()}>Estimer le coût des manquantes</Button>}<Button icon={Copy} onClick={() => void copy()}>Copier la liste des manquantes</Button></div>}
    {!list.length && <p className="muted">Aucune carte dans ce filtre.</p>}
    <div className="cards binder">{list.map((x) => { const n = owned.get(x.id); return <button type="button" className="cardcell" key={x.id} onClick={() => openCard(x)} aria-label={`${x.name}, numéro ${x.localId}, ${n ? `possédée en ${n}` : 'manquante'}`}>
      <span className="art"><CardImage card={toCardLike(x)} dim={!n} />{n ? <b className="qty">×{n}</b> : null}{wishes.has(x.id) && <Heart className="wish" size={18} aria-hidden />}</span><b>{x.name}</b><small>{x.localId}{rarity(x.rarity) && `, ${rarity(x.rarity)}`}</small></button> })}</div>
  </div>
}

function Page({ param }: { param?: string }) {
  const { data, loading } = useAsync(getSeries, []), owned = useOwned()
  const [q, setQ] = useState(''), [f, setF] = useState<'all' | 'started' | 'done'>('all')
  const set = param ? data?.flatMap((s) => s.sets).find((s) => s.id === param) : undefined
  if (loading || !data) return <div className="page"><p className="muted">Ouverture du classeur…</p></div>
  if (set) return <SetPage key={set.id} set={set} owned={owned} />
  const w = normalize(q)
  const series = data.map((s) => ({ ...s, sets: s.sets.filter((x) => {
    if (w && !normalize(`${x.name} ${s.name} ${x.id}`).includes(w)) return false
    if (f === 'all') return true
    const c = completion(x, owned)
    return f === 'done' ? c.main > 0 && c.mainOwned === c.main : c.totalOwned > 0 && c.mainOwned < c.main
  }) })).filter((s) => s.sets.length)
  const nSets = data.reduce((n, s) => n + s.sets.length, 0)
  return <div className="page">
    <header className="pagehead"><div><h1>Collection</h1><p className="muted">{nSets} extensions, {data.reduce((n, s) => n + s.sets.reduce((m, x) => m + x.cards.length, 0), 0).toLocaleString('fr-FR')} cartes. Tu en possèdes {owned.size.toLocaleString('fr-FR')} différentes.</p></div></header>
    <div className="tools"><div className="searchbox"><Search size={18} aria-hidden /><input type="search" aria-label="Chercher une extension" placeholder="Extension ou série" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <Segmented label="Afficher" value={f} onChange={setF} options={[['all', 'Toutes'], ['started', 'Commencées'], ['done', 'Complètes']]} /></div>
    {!series.length && <Empty icon={BookOpen} title={q ? 'Aucune extension à ce nom' : f === 'done' ? 'Pas encore d’extension complète' : 'Aucune extension commencée'}>{!q && <p>Ajoute des cartes à ton stock : les pages correspondantes se remplissent toutes seules.</p>}</Empty>}
    {series.map((s) => <Section key={s.id} title={s.name}><div className="settiles">{s.sets.map((x) => <SetTile key={x.id} set={x} owned={owned} />)}</div></Section>)}
  </div>
}

function CollectionWidget() {
  const { data } = useAsync(getSeries, []), owned = useOwned()
  const best = useMemo(() => (data ?? []).flatMap((s) => s.sets).map((set) => ({ set, c: completion(set, owned) })).filter((x) => x.c.mainOwned && x.c.mainOwned < x.c.main).sort((a, b) => b.c.mainOwned / b.c.main - a.c.mainOwned / a.c.main).slice(0, 4), [data, owned])
  if (!best.length) return null
  return <Section title="Extensions les plus avancées" action={<Button onClick={() => go('collection')}>Ouvrir le classeur</Button>}><div className="settiles">{best.map((x) => <SetTile key={x.set.id} set={x.set} owned={owned} />)}</div></Section>
}
function WishWidget() {
  const wishes = useTable('wishes'), owned = useOwned()
  const { data } = useAsync(async () => (await Promise.all(wishes.map((w) => getCardRef(w.id)))).filter((c): c is CardRef => !!c), [wishes])
  const open = (data ?? []).filter((c) => !owned.has(c.id))
  if (!open.length) return null
  return <Section title="Cartes recherchées"><div className="cards strip-cards">{open.slice(0, 12).map((c) => <button type="button" className="cardcell" key={c.id} onClick={() => openCard(c)}><CardImage card={toCardLike(c)} /><b>{c.name}</b><small>{c.set.name}</small></button>)}</div></Section>
}
export default {
  id: 'collection', label: 'Collection', icon: BookOpen, order: 30, nav: 'main', Page,
  widgets: [{ id: 'sets', order: 40, Component: CollectionWidget }, { id: 'wishes', order: 50, Component: WishWidget }],
} satisfies FeatureModule
