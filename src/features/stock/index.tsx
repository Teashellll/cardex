import { useMemo, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { usePositions } from '../../shared/hooks.ts'
import { openAsset } from '../../shared/AssetSheet.tsx'
import { openAdd } from '../../shared/AddSheet.tsx'
import { openPriceRound } from '../../shared/PriceRound.tsx'
import { assetSubtitle, DOUBTS } from '../../shared/labels.ts'
import { doubt } from '../../core/valuation.ts'
import { today } from '../../core/dates.ts'
import { setSettings, useSettings } from '../../data/settings.ts'
import { RefreshButton } from '../accueil/index.tsx'
import { CardImage } from '../../ui/CardImage.tsx'
import { Button, Delta, Empty, Segmented } from '../../ui/kit.tsx'
import { Boxes, LayoutGrid, List, Pencil, Plus, Search } from '../../ui/icons.ts'
import { money, normalize, plural } from '../../core/format.ts'
import type { Position } from '../../core/portfolio.ts'

const SORTS: Record<string, [string, (a: Position, b: Position) => number]> = {
  value: ['Valeur', (a, b) => b.value - a.value],
  gain: ['Plus-value en €', (a, b) => b.gain - a.gain],
  gainPct: ['Plus-value en %', (a, b) => b.gainPct - a.gainPct],
  recent: ['Achat récent', (a, b) => b.lastDate.localeCompare(a.lastDate)],
  name: ['Nom', (a, b) => a.asset.name.localeCompare(b.asset.name, 'fr')],
  set: ['Extension', (a, b) => (a.asset.setName ?? 'zz').localeCompare(b.asset.setName ?? 'zz', 'fr') || (a.asset.localId ?? '').localeCompare(b.asset.localId ?? '', 'fr', { numeric: true })],
}
const PAGE = 60
/** Signale un prix à prendre avec prudence ; rien quand il est fiable. */
const Doubtful = ({ p }: { p: Position }) => { const { why } = doubt(p.quote, today()); return why && why !== 'none' && p.qty > 0 ? <em className="doubt">{DOUBTS[why]}</em> : null }

function Page() {
  const { held, all } = usePositions(), { view } = useSettings()
  const [kind, setKind] = useState<'all' | 'card' | 'item' | 'sold'>('all'), [q, setQ] = useState(''), [sort, setSort] = useState('value'), [limit, setLimit] = useState(PAGE)
  const rows = useMemo(() => {
    const words = normalize(q).split(/\s+/).filter(Boolean)
    return (kind === 'sold' ? all.filter((p) => p.qty === 0) : held.filter((p) => kind === 'all' || p.asset.kind === kind))
      .filter((p) => { const t = normalize(`${p.asset.name} ${assetSubtitle(p.asset)}`); return words.every((w) => t.includes(w)) }).sort(SORTS[sort][1])
  }, [held, all, kind, q, sort])
  if (!all.length) return <div className="page"><Empty icon={Boxes} title="Aucune carte en stock"><p>Ajoute tes achats un par un, ou scanne plusieurs cartes à la suite.</p><Button kind="primary" icon={Plus} onClick={() => openAdd()}>Ajouter un achat</Button></Empty></div>
  const value = rows.reduce((s, p) => s + p.value, 0), gain = rows.reduce((s, p) => s + p.gain, 0)
  return <div className="page">
    <header className="pagehead"><h1>Stock</h1><div className="row wrap"><Button icon={Pencil} onClick={openPriceRound}>Relever les prix</Button><RefreshButton /></div></header>
    <div className="tools">
      <div className="searchbox"><Search size={18} aria-hidden /><input type="search" aria-label="Filtrer le stock" placeholder="Nom, extension, numéro" value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE) }} /></div>
      <Segmented label="Type" value={kind} onChange={(k) => { setKind(k); setLimit(PAGE) }} options={[['all', 'Tout'], ['card', 'Cartes'], ['item', 'Items'], ['sold', 'Vendus']]} />
      <label className="inline">Trier par <select value={sort} onChange={(e) => setSort(e.target.value)}>{Object.entries(SORTS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <Button icon={view === 'list' ? LayoutGrid : List} aria-label={view === 'list' ? 'Afficher en images' : 'Afficher en liste'} onClick={() => setSettings({ view: view === 'list' ? 'grid' : 'list' })} />
    </div>
    <p className="summary">{plural(rows.length, 'fiche')}{kind !== 'sold' && <>, {money(value)} <Delta amount={gain} /></>}</p>
    {all.some((p) => p.missing > 0) && <p className="warn" role="alert">À vérifier : {all.filter((p) => p.missing > 0).map((p) => p.asset.name).join(', ')}. Une vente dépasse le stock présent à sa date.</p>}
    {!rows.length && <p className="muted">Rien ne correspond à ce filtre.</p>}
    {view === 'grid'
      ? <div className="cards big">{rows.slice(0, limit).map((p) => <button type="button" className="cardcell" key={p.asset.id} onClick={() => openAsset(p.asset.id)}><span className="art"><CardImage card={p.asset} />{p.qty > 1 && <b className="qty">×{p.qty}</b>}</span><b>{p.asset.name}</b><small><Doubtful p={p} />{assetSubtitle(p.asset)}</small><span className="row between"><span className="num">{money(p.value)}</span>{p.quoted && p.qty > p.unknown && (p.invested ? <Delta ratio={p.gainPct} size={13} /> : <Delta amount={p.gain} size={13} />)}</span></button>)}</div>
      : <div className="rows"><div className="rowhead" aria-hidden><span /><span>Nom</span><span>Qté</span><span>Prix moyen</span><span>Cote</span><span>Valeur</span><span>Plus-value</span></div>
        {rows.slice(0, limit).map((p) => <button type="button" className="line" key={p.asset.id} onClick={() => openAsset(p.asset.id)}>
          <CardImage card={p.asset} /><span className="l-name"><b>{p.asset.name}</b><small><Doubtful p={p} />{assetSubtitle(p.asset)}</small></span>
          <span className="l-qty" data-l="Quantité">{p.qty}</span><span className="l-avg" data-l="Prix moyen">{p.qty && p.qty <= p.unknown ? 'inconnu' : money(p.qty ? p.avgCost : undefined)}</span><span className="l-quote" data-l="Cote">{p.quote ? money(p.quote.price) : 'sans cote'}</span>
          <span className="l-val" data-l="Valeur">{money(p.value)}</span><span className="l-gain">{p.qty ? (p.quoted && p.qty > p.unknown ? <><span className="only-wide"><Delta amount={p.gain} ratio={p.invested ? p.gainPct : undefined} /></span><span className="only-small">{p.invested ? <Delta ratio={p.gainPct} /> : <Delta amount={p.gain} />}</span></> : '–') : <Delta amount={p.realized} />}</span></button>)}</div>}
    {rows.length > limit && <div className="row center"><Button onClick={() => setLimit(limit + PAGE)}>Afficher la suite ({rows.length - limit})</Button></div>}
  </div>
}
export default { id: 'stock', label: 'Stock', icon: Boxes, order: 20, nav: 'main', Page } satisfies FeatureModule
