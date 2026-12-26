import { useMemo } from 'react'
import { get, useRecord } from '../data/db.ts'
import { clearManualPrice, deleteTransaction, deletionRefusal, saveTransaction } from '../data/actions.ts'
import { assetPanels } from '../app/registry.ts'
import { Button, Delta, openSheet, Section, toast, closeSheet } from '../ui/kit.tsx'
import { ImageIcon, Pencil, Plus, Trash2 } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { LineChart } from '../ui/LineChart.tsx'
import { PriceRow } from './PriceRound.tsx'
import { TransactionForm } from './TransactionForm.tsx'
import { openPhoto } from './PhotoPicker.tsx'
import { useMoves, usePositions, useQuote } from './hooks.ts'
import { MarketLink } from './MarketLink.tsx'
import { APPROX, assetSubtitle, langName, SOURCES, unknownText } from './labels.ts'
import { today } from '../core/dates.ts'
import { byDate, type Move } from '../core/portfolio.ts'
import { openOpening } from './OpeningForm.tsx'
import { longDate, money, percent, plural, signedMoney } from '../core/format.ts'
import { doubt } from '../core/valuation.ts'
import type { Asset, Quote, Transaction } from '../core/types.ts'

function ManualPrice({ asset }: { asset: Asset }) {
  return <div className="stack"><PriceRow asset={asset} onSaved={closeSheet} /><p className="muted">Le prix saisi devient la valeur de ta carte. La tendance du marché continue d’être suivie à côté, et tes alertes la surveillent.</p></div>
}

/** Saisi à la main, donc modifiable tel quel. Le reste vient d'une ouverture. */
const isEntry = (m: Move): m is Move & Transaction => m.type === 'buy' || m.type === 'sell'
const moveTitle = (m: Move) => m.type === 'open' ? `Ouverture de ${m.qty}` : m.type === 'pull' ? `${m.qty} obtenue${m.qty > 1 ? 's' : ''} dans ${get('assets', m.from!)?.name ?? 'un produit'}, ${m.blind === 1 ? 'coût inconnu' : `coût ${money((m.cost ?? 0) / m.qty)}`}`
  : `${m.type === 'buy' ? 'Achat' : 'Vente'} de ${m.qty} ${m.priceUnknown ? 'à un prix inconnu' : `à ${money(m.unitPrice)}`}`

/** D'où vient le prix affiché, et ses réserves. */
function origin(q: Quote, a: Asset) {
  if (q.source === 'manual') return `Ta valeur, notée le ${longDate(today(new Date(q.fetchedAt)))}`
  if (q.kind?.startsWith('lang:')) return `Offre la plus basse en ${langName(q.kind.slice(5))}${a.kind === 'card' ? ', état Near Mint au moins' : ''}, relevée le ${longDate(q.langDate!)}`
  return `Cote ${SOURCES[q.source]}${q.sourceDate ? ` du ${longDate(q.sourceDate)}` : ''}${q.approx ? `. ${APPROX[q.approxWhy ?? 'version']}` : ''}${q.langMissing ? `. Tendance toutes langues : pas de prix ${langName(q.langMissing)} pour cette fiche` : ''}`
}

const openTx = (asset: Asset, o: { type?: 'buy' | 'sell'; edit?: Transaction; price?: number }) =>
  openSheet(o.edit ? 'Modifier le mouvement' : o.type === 'sell' ? `Vendre ${asset.name}` : `Acheter ${asset.name}`,
    <TransactionForm kind={asset.kind} asset={asset} resolve={async () => asset} type={o.edit?.type ?? o.type} edit={o.edit} price={o.price} />)

function AssetSheet({ id }: { id: string }) {
  const asset = useRecord('assets', id), quote = useQuote(id), history = useRecord('history', id)
  const txs = useMoves().filter((t) => t.assetId === id).sort(byDate).reverse()
  const pos = usePositions().all.find((p) => p.asset.id === id)
  const points = useMemo(() => Object.entries(history?.points ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value })), [history])
  if (!asset) return <p>Cette fiche a été supprimée.</p>
  const market = quote?.market, trend = market ?? quote, d = doubt(quote, today())
  const auto = !asset.grade && (asset.cardId || asset.marketId)
  const del = async (t: Transaction) => { const no = deletionRefusal(t); if (no) return toast(`Suppression impossible. ${no}`); await deleteTransaction(t.id); toast('Mouvement supprimé.', { label: 'Annuler', run: () => void saveTransaction(t) }) }
  return <div className="cardsheet">
    <div className="cs-art stack"><CardImage card={asset} quality="high" /><Button icon={ImageIcon} onClick={() => openPhoto(asset)}>Changer la photo</Button></div>
    <div className="stack">
      <p className="muted">{assetSubtitle(asset)}</p>
      <div><p className="bigprice">{quote ? money(quote.price) : 'Pas de cote'}</p>
        {pos && pos.qty > pos.unknown && quote && <Delta amount={pos.gain} ratio={pos.invested ? pos.gainPct : undefined} />}
        <p className="muted">{quote ? `${origin(quote, asset)}.` : auto ? 'Elle arrivera à la prochaine actualisation, ou saisis-la à la main.' : 'Saisis-la pour suivre la valeur.'}</p>
        {market && <p>Tendance du marché : <b>{money(market.price)}</b>{d.move != null && Math.abs(d.move) >= 0.005 ? `, ${percent(d.move)} depuis ton relevé` : ''}. <span className="muted">Toutes langues et tous états. Tes alertes suivent ce prix.</span></p>}
        {d.why === 'moved' && <p className="warn">Le marché a bougé depuis ton relevé : pense à revoir ton prix.</p>}
        {d.why === 'old' && <p className="warn">Prix noté il y a {d.days} jours : pense à le revoir.</p>}</div>
      {trend?.avg7 != null && <dl className="facts"><div><dt>Toutes langues, 7 j</dt><dd>{money(trend.avg7)}</dd></div><div><dt>Toutes langues, 30 j</dt><dd>{money(trend.avg30)}</dd></div></dl>}
      {pos && <dl className="facts strong"><div><dt>En stock</dt><dd>{pos.qty}</dd></div><div><dt>Prix moyen</dt><dd>{pos.qty > pos.unknown ? money(pos.avgCost) : pos.qty ? 'inconnu' : '–'}</dd></div><div><dt>Investi</dt><dd>{money(pos.invested)}</dd></div><div><dt>Valeur estimée</dt><dd>{money(pos.value)}</dd></div></dl>}
      {pos && pos.unknown > 0 && <p className="muted">{unknownText(pos.unknown, pos.qty)}</p>}
      {pos && pos.realized !== 0 && <p className="muted">Déjà gagné sur tes ventes : {signedMoney(pos.realized)}</p>}
      {pos && pos.missing > 0 && <p className="warn" role="alert">Une vente dépasse le stock présent à sa date ({pos.missing} en trop). Corrige les dates ou les quantités ci-dessous : cette vente n’est pas comptée dans tes gains.</p>}
      <div className="row wrap">
        <Button kind="primary" icon={Plus} onClick={() => openTx(asset, { type: 'buy', price: quote?.price })}>{pos?.qty ? 'Racheter' : 'Acheter'}</Button>
        {pos && pos.qty > 0 && <Button onClick={() => openTx(asset, { type: 'sell', price: quote?.price })}>Vendre</Button>}
        <Button icon={Pencil} onClick={() => openSheet('Saisir la cote', <ManualPrice asset={asset} />)}>Saisir la cote</Button>
        {quote?.source === 'manual' && auto && <Button onClick={() => void clearManualPrice(id).then((r) => toast(r.updated ? 'Cote automatique rétablie.' : 'Cote automatique indisponible pour le moment.'))}>Cote automatique</Button>}
      </div>
      <Section title="Cardmarket"><MarketLink asset={asset} /></Section>
      {points.length > 0 && <Section title="Évolution de la cote">
        {points.length < 3 && <p className="muted">La courbe se remplit d’un point par jour.</p>}
        <LineChart label={`Cote de ${asset.name}`} height={190} series={[{ name: 'Cote', color: 'var(--c1)', points, area: true }]} refLine={pos && pos.qty > pos.unknown ? { name: 'Ton prix moyen', value: pos.avgCost } : undefined} />
      </Section>}
      {assetPanels().map((p) => <p.Component key={p.id} asset={asset} />)}
      <Section title={plural(txs.length, 'mouvement')}>
        <ul className="lots">{txs.map((t) => <li key={t.id}><div><b>{moveTitle(t)}</b><small>{longDate(t.date)}{t.fees ? `, frais ${money(t.fees)}` : ''}{t.condition ? `, ${t.condition} ${t.lang ?? ''}` : ''}{t.note ? `, ${t.note}` : ''}</small></div>
          {isEntry(t) ? <><Button kind="ghost" icon={Pencil} aria-label="Modifier ce mouvement" onClick={() => openTx(asset, { edit: t })} /><Button kind="ghost" icon={Trash2} aria-label="Supprimer ce mouvement" onClick={() => void del(t)} /></>
            : <Button kind="ghost" icon={Pencil} aria-label="Modifier l’ouverture" onClick={() => { const o = get('openings', t.openingId!); if (o) openOpening({ edit: o }) }} />}</li>)}</ul>
      </Section>
    </div>
  </div>
}
export const openAsset = (id: string) => openSheet(get('assets', id)?.name ?? 'Fiche', <AssetSheet id={id} />, { wide: true })
