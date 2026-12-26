import { useMemo } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { get, useTable } from '../../data/db.ts'
import { deleteOpening, openingDeletionRefusal, restoreOpening } from '../../data/actions.ts'
import { openingReport, openingsTotal } from '../../core/openings.ts'
import { longDate, money, plural } from '../../core/format.ts'
import type { Asset, Opening } from '../../core/types.ts'
import { useMoves, usePositions, useQuotes } from '../../shared/hooks.ts'
import { openOpening } from '../../shared/OpeningForm.tsx'
import { openAsset } from '../../shared/AssetSheet.tsx'
import { CardImage } from '../../ui/CardImage.tsx'
import { Button, confirmSheet, Delta, Empty, Section, toast } from '../../ui/kit.tsx'
import { Package, PackageOpen, Pencil, Trash2 } from '../../ui/icons.ts'

const isItem = (id: string) => get('assets', id)?.kind === 'item'

function remove(o: Opening) {
  const no = openingDeletionRefusal(o.id)
  if (no) return toast(`Suppression impossible. ${no}`)
  confirmSheet('Supprimer cette ouverture ?', `Le produit revient en stock${o.contents.length ? ' et ce qui en est sorti disparaît du stock' : ''}.`, 'Supprimer', () => {
    void deleteOpening(o.id)
    toast('Ouverture supprimée.', { label: 'Annuler', run: () => void restoreOpening(o) })
  })
}

/** Une ouverture : ce qu'elle a coûté, ce qui en est sorti, ce que ça vaut. */
function Row({ o, showName }: { o: Opening; showName?: boolean }) {
  const moves = useMoves(), quotes = useQuotes(), r = useMemo(() => openingReport(o, moves, quotes, isItem), [o, moves, quotes])
  const best = [...o.contents].sort((a, b) => (quotes.get(b.assetId)?.price ?? 0) - (quotes.get(a.assetId)?.price ?? 0)), source = get('assets', o.assetId)
  return <li className="opening">
    <div className="row between"><div>{showName && <button type="button" className="rowlink" onClick={() => openAsset(o.assetId)}><b>{o.qty > 1 ? `${o.qty} × ` : ''}{source?.name ?? 'Fiche supprimée'}</b></button>}<small>{showName ? '' : `${o.qty} ouvert${o.qty > 1 ? 's' : ''}, `}{longDate(o.date)}{o.note ? `, ${o.note}` : ''}</small></div>
      <div className="row"><Button kind="ghost" icon={Pencil} aria-label="Modifier cette ouverture" onClick={() => openOpening({ edit: o })} /><Button kind="ghost" icon={Trash2} aria-label="Supprimer cette ouverture" onClick={() => remove(o)} /></div></div>
    {best.length > 0 && <div className="pullstrip">{best.slice(0, 8).map((c, i) => { const a = get('assets', c.assetId); return <button type="button" key={i} title={a?.name} aria-label={a?.name} onClick={() => openAsset(c.assetId)}><CardImage card={a ?? { name: '?' }} />{c.qty > 1 && <b className="qty">×{c.qty}</b>}</button> })}{best.length > 8 && <span className="muted">+{best.length - 8}</span>}</div>}
    <dl className="facts"><div><dt>Coût</dt><dd>{r.unknown ? 'inconnu' : money(r.cost)}</dd></div><div><dt>Valeur ce jour-là</dt><dd>{money(r.then)}</dd></div><div><dt>Valeur aujourd’hui</dt><dd>{money(r.now)}</dd></div>{r.result != null && <div><dt>Résultat</dt><dd><Delta amount={r.result} ratio={r.cost ? r.result / r.cost : undefined} /></dd></div>}</dl>
    {!o.contents.length && <p className="muted">Rien de noté : le coût est compté comme une perte. Modifie l’ouverture pour ajouter ce que tu as gardé.</p>}
    {r.unquoted > 0 && <p className="muted">{plural(r.unquoted, 'pièce')} sans cote, comptée{r.unquoted > 1 ? 's' : ''} à {r.unquoted > 1 ? 'leur' : 'son'} coût.</p>}
  </li>
}
const newest = (l: Opening[]) => [...l].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt)

function Page() {
  const openings = useTable('openings'), moves = useMoves(), quotes = useQuotes()
  const t = useMemo(() => openingsTotal(openings.map((o) => openingReport(o, moves, quotes, isItem))), [openings, moves, quotes])
  if (!openings.length) return <div className="page"><Empty icon={PackageOpen} title="Aucune ouverture"><p>Quand tu ouvres un booster, un display ou un coffret, note-le ici : le produit sort de ton stock et son coût passe aux cartes que tu gardes.</p><Button kind="primary" icon={PackageOpen} onClick={() => openOpening()}>Ouvrir un produit</Button></Empty></div>
  return <div className="page narrow">
    <header className="pagehead"><h1>Ouvertures</h1><Button kind="primary" icon={PackageOpen} onClick={() => openOpening()}>Ouvrir un produit</Button></header>
    {t.count > 0 && <dl className="facts strong"><div><dt>Coût total</dt><dd>{money(t.cost)}</dd></div><div><dt>Valeur aujourd’hui</dt><dd>{money(t.now)}</dd></div><div><dt>Résultat</dt><dd><Delta amount={t.now - t.cost} ratio={t.cost ? (t.now - t.cost) / t.cost : undefined} /></dd></div><div><dt>Rentables</dt><dd>{t.won} sur {t.count}</dd></div></dl>}
    <p className="muted">Une carte vendue depuis reste comptée à sa cote du jour. Les boosters sortis d’un display comptent dans ce total quand tu les ouvres à leur tour.</p>
    <ul className="openings">{newest(openings).map((o) => <Row key={o.id} o={o} showName />)}</ul>
  </div>
}

function AssetPanel({ asset }: { asset: Asset }) {
  const openings = useTable('openings'), mine = newest(openings.filter((o) => o.assetId === asset.id)), from = newest(openings.filter((o) => o.contents.some((c) => c.assetId === asset.id)))
  const held = usePositions().held.some((p) => p.asset.id === asset.id)
  if (asset.kind !== 'item' && !from.length) return null
  return <Section title={asset.kind === 'item' ? 'Ouvertures' : 'Obtenue dans une ouverture'} action={asset.kind === 'item' && held && <Button icon={PackageOpen} onClick={() => openOpening({ assetId: asset.id })}>Ouvrir</Button>}>
    {mine.length > 0 && <ul className="openings">{mine.map((o) => <Row key={o.id} o={o} />)}</ul>}
    {asset.kind === 'item' && !mine.length && !from.length && <p className="muted">Quand tu l’ouvres, note-le ici : son coût passera aux cartes que tu gardes.</p>}
    {from.length > 0 && <ul className="lots">{from.map((o) => <li key={o.id}><div><b>{get('assets', o.assetId)?.name ?? 'Produit supprimé'}</b><small>{longDate(o.date)}</small></div><Button icon={Package} onClick={() => openOpening({ edit: o })}>Voir</Button></li>)}</ul>}
  </Section>
}

export default {
  id: 'ouvertures', label: 'Ouvertures', icon: PackageOpen, order: 48, nav: 'side', Page,
  assetPanels: [{ id: 'openings', order: 5, Component: AssetPanel }],
} satisfies FeatureModule
