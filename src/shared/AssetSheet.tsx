import { useMemo, useState } from 'react'
import { get, useRecord, useTable } from '../data/db.ts'
import { clearManualPrice, deleteTransaction, saveTransaction, setManualPrice } from '../data/actions.ts'
import { assetPanels } from '../app/registry.ts'
import { Button, Delta, Field, MoneyInput, openSheet, Section, toast, closeSheet } from '../ui/kit.tsx'
import { ExternalLink, ImageIcon, Pencil, Plus, Trash2 } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { LineChart } from '../ui/LineChart.tsx'
import { TransactionForm } from './TransactionForm.tsx'
import { openPhoto } from './PhotoPicker.tsx'
import { usePositions } from './hooks.ts'
import { assetLang } from '../core/langprice.ts'
import { assetSubtitle, langName, marketUrl, SOURCES } from './labels.ts'
import { byDate } from '../core/portfolio.ts'
import { longDate, money, parseAmount, plural, signedMoney } from '../core/format.ts'
import type { Asset, Transaction } from '../core/types.ts'

function ManualPrice({ asset, current }: { asset: Asset; current?: number }) {
  const [v, setV] = useState(current ? String(current).replace('.', ',') : ''), n = parseAmount(v)
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); if (n) { void setManualPrice(asset.id, n); toast('Cote enregistrée.'); closeSheet() } }}>
    <Field label="Cote actuelle" hint="Elle remplace la cote automatique jusqu’à ce que tu y reviennes. Chaque saisie alimente la courbe.">{(id) => <MoneyInput id={id} value={v} onChange={setV} placeholder="0,00" />}</Field>
    <div className="row end"><Button kind="primary" type="submit" disabled={!n}>Enregistrer la cote</Button></div>
  </form>
}

const openTx = (asset: Asset, o: { type?: 'buy' | 'sell'; edit?: Transaction; price?: number }) =>
  openSheet(o.edit ? 'Modifier le mouvement' : o.type === 'sell' ? `Vendre ${asset.name}` : `Acheter ${asset.name}`,
    <TransactionForm kind={asset.kind} asset={asset} resolve={async () => asset} type={o.edit?.type ?? o.type} edit={o.edit} price={o.price} />)

function AssetSheet({ id }: { id: string }) {
  const asset = useRecord('assets', id), quote = useRecord('quotes', id), history = useRecord('history', id)
  const txs = useTable('transactions').filter((t) => t.assetId === id).sort(byDate).reverse()
  const pos = usePositions().all.find((p) => p.asset.id === id)
  const points = useMemo(() => Object.entries(history?.points ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value })), [history])
  if (!asset) return <p>Cette fiche a été supprimée.</p>
  const auto = !asset.grade && (asset.cardId || asset.marketId)
  const del = async (t: Transaction) => { await deleteTransaction(t.id); toast('Mouvement supprimé.', { label: 'Annuler', run: () => void saveTransaction(t) }) }
  return <div className="cardsheet">
    <div className="cs-art stack"><CardImage card={asset} quality="high" /><Button icon={ImageIcon} onClick={() => openPhoto(asset)}>Changer la photo</Button></div>
    <div className="stack">
      <p className="muted">{assetSubtitle(asset)}</p>
      <div><p className="bigprice">{quote ? money(quote.price) : 'Pas de cote'}</p>
        {pos && pos.qty > 0 && quote && <Delta amount={pos.gain} ratio={pos.invested ? pos.gainPct : undefined} />}
        <p className="muted">{quote ? quote.kind?.startsWith('lang:') ? `Offre la plus basse en ${langName(quote.kind.slice(5))}${asset.kind === 'card' ? ', état Near Mint au moins' : ''}, relevée le ${longDate(quote.langDate!)}.` : `Cote ${SOURCES[quote.source]}${quote.sourceDate ? ` du ${longDate(quote.sourceDate)}` : ''}${quote.approx ? ', d’une version voisine' : ''}${quote.langMissing ? `. Tendance toutes langues : pas de prix ${langName(quote.langMissing)} pour cette fiche` : ''}.` : auto ? 'Elle arrivera à la prochaine actualisation, ou saisis-la à la main.' : 'Saisis-la pour suivre la valeur.'}</p></div>
      {quote?.avg7 != null && <dl className="facts"><div><dt>Toutes langues, 7 j</dt><dd>{money(quote.avg7)}</dd></div><div><dt>Toutes langues, 30 j</dt><dd>{money(quote.avg30)}</dd></div></dl>}
      {pos && <dl className="facts strong"><div><dt>En stock</dt><dd>{pos.qty}</dd></div><div><dt>Prix moyen</dt><dd>{pos.qty ? money(pos.avgCost) : '–'}</dd></div><div><dt>Investi</dt><dd>{money(pos.invested)}</dd></div><div><dt>Valeur</dt><dd>{money(pos.value)}</dd></div></dl>}
      {pos && pos.realized !== 0 && <p className="muted">Déjà gagné sur tes ventes : {signedMoney(pos.realized)}</p>}
      <div className="row wrap">
        <Button kind="primary" icon={Plus} onClick={() => openTx(asset, { type: 'buy', price: quote?.price })}>{pos?.qty ? 'Racheter' : 'Acheter'}</Button>
        {pos && pos.qty > 0 && <Button onClick={() => openTx(asset, { type: 'sell', price: quote?.price })}>Vendre</Button>}
        <Button icon={Pencil} onClick={() => openSheet('Saisir la cote', <ManualPrice asset={asset} current={quote?.price} />)}>Saisir la cote</Button>
        {quote?.source === 'manual' && auto && <Button onClick={() => void clearManualPrice(id).then((r) => toast(r.updated ? 'Cote automatique rétablie.' : 'Cote automatique indisponible pour le moment.'))}>Cote automatique</Button>}
      </div>
      {points.length > 0 && <Section title="Évolution de la cote">
        {points.length < 3 && <p className="muted">La courbe se remplit d’un point par jour.</p>}
        <LineChart label={`Cote de ${asset.name}`} height={190} series={[{ name: 'Cote', color: 'var(--c1)', points, area: true }]} refLine={pos?.qty ? { name: 'Ton prix moyen', value: pos.avgCost } : undefined} />
      </Section>}
      {assetPanels().map((p) => <p.Component key={p.id} asset={asset} />)}
      <Section title={plural(txs.length, 'mouvement')}>
        <ul className="lots">{txs.map((t) => <li key={t.id}><div><b>{t.type === 'buy' ? 'Achat' : 'Vente'} de {t.qty} à {money(t.unitPrice)}</b><small>{longDate(t.date)}{t.fees ? `, frais ${money(t.fees)}` : ''}{t.condition ? `, ${t.condition} ${t.lang ?? ''}` : ''}{t.note ? `, ${t.note}` : ''}</small></div>
          <Button kind="ghost" icon={Pencil} aria-label="Modifier ce mouvement" onClick={() => openTx(asset, { edit: t })} /><Button kind="ghost" icon={Trash2} aria-label="Supprimer ce mouvement" onClick={() => void del(t)} /></li>)}</ul>
      </Section>
      <a className="ext" href={marketUrl(asset, quote?.productId, assetLang(id, txs))} target="_blank" rel="noreferrer">Voir sur Cardmarket <ExternalLink size={15} aria-hidden /></a>
    </div>
  </div>
}
export const openAsset = (id: string) => openSheet(get('assets', id)?.name ?? 'Fiche', <AssetSheet id={id} />, { wide: true })
