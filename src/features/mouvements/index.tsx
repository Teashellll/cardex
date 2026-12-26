import { useMemo, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { put, useTable } from '../../data/db.ts'
import { DEMO } from '../../data/env.ts'
import { openAdd } from '../../shared/AddSheet.tsx'
import { openAsset } from '../../shared/AssetSheet.tsx'
import { assetSubtitle } from '../../shared/labels.ts'
import { CardImage } from '../../ui/CardImage.tsx'
import { Button, Empty, Section, Segmented, toast } from '../../ui/kit.tsx'
import { Download, PackageOpen, Plus, ReceiptText } from '../../ui/icons.ts'
import { go } from '../../app/router.ts'
import { useMoves, usePositions } from '../../shared/hooks.ts'
import { longDate, money, plural, shortDate, signedMoney } from '../../core/format.ts'
import { byDate, isFree, type Move } from '../../core/portfolio.ts'
import { saveFile } from '../../shared/files.ts'
import type { Asset, Transaction } from '../../core/types.ts'

const amount = (t: Move) => t.qty * t.unitPrice + (t.type === 'buy' ? t.fees : -t.fees)

/** CSV lisible par Excel en français : point-virgule, virgule décimale, et protection contre les formules. */
export function toCsv(txs: Move[], assets: Map<string, Asset>) {
  const n = (x: number) => String(x).replace('.', ','), q = (s = '') => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`
  const head = 'Date;Type;Nom;Détail;Quantité;Prix unitaire;Frais;Total;État;Langue;Note'
  return '\ufeff' + [head, ...txs.map((t) => { const a = assets.get(t.assetId); if (t.type === 'open' || t.type === 'pull') return [t.date, t.type === 'open' ? 'Ouverture' : 'Obtenue', q(a?.name), q(a && assetSubtitle(a)), t.qty, '', '', t.type === 'pull' && !t.blind ? n(Math.round((t.cost ?? 0) * 100) / 100) : '', t.condition ?? '', t.lang ?? '', q(t.from ? `Coût réparti depuis ${assets.get(t.from)?.name ?? 'un produit'}` : t.note)].join(';')
    return [t.date, t.type === 'buy' ? 'Achat' : 'Vente', q(a?.name), q(a && assetSubtitle(a)), t.qty, t.priceUnknown ? 'inconnu' : n(Math.round(t.unitPrice * 1e4) / 1e4), n(t.fees), t.priceUnknown ? '' : n(Math.round(amount(t) * 100) / 100), t.condition ?? '', t.lang ?? '', q(t.note)].join(';') })].join('\r\n')
}

/** Bilan par année : ce qui est sorti, ce qui est rentré, et ce que les ventes ont rapporté. */
function Summary() {
  const { balance: b } = usePositions()
  const rows = [...b.years, ...(b.years.length > 1 ? [['Total', b.all] as (typeof b.years)[number]] : [])]
  return <Section title="Bilan par année"><div className="scroll"><table className="sheet-table"><thead><tr><th>Année</th><th>Dépensé</th><th>Vendu</th><th>Résultat des ventes</th></tr></thead>
    <tbody>{rows.map(([y, x]) => <tr key={y}><th scope="row">{y}</th><td>{money(x.spent)}<small>{plural(x.bought, 'pièce')}</small></td><td>{money(x.sold)}<small>{plural(x.soldQty, 'pièce')}</small></td><td>{x.soldQty ? signedMoney(x.realized) : '–'}{x.wins > 0 && x.losses > 0 && <small>+{money(x.wins)} et −{money(x.losses)}</small>}</td></tr>)}</tbody></table></div>
    <p className="muted">Dépensé : frais compris. Vendu : frais déduits. Résultat des ventes : prix de vente moins le prix moyen payé.{b.all.soldUnknown > 0 && ` ${money(b.all.soldUnknown)} de ventes n’y sont pas : leur prix d’achat est inconnu.`}{b.all.wasted > 0 && ` ${money(b.all.wasted)} perdus en ouvertures sans rien de gardé, comptés dans le résultat global.`}</p></Section>
}

/** Trie les achats à 0 € : vraiment gratuits, ou prix oublié. */
function NoPrice({ free }: { free: Transaction[] }) {
  const mark = async () => {
    await put('transactions', ...free.map((t) => ({ ...t, priceUnknown: true })))
    toast(`${plural(free.length, 'achat marqué', 'achats marqués')} « prix inconnu ».`, { label: 'Annuler', run: () => void put('transactions', ...free) })
  }
  return <div className="stack"><p className="muted">Un achat à 0 € compte comme gratuit : toute sa valeur devient du gain. Si tu as seulement oublié le prix, ouvre la fiche, modifie l’achat et coche « Prix inconnu ».</p>
    {free.length > 0 && <div className="row"><Button onClick={() => void mark()}>{free.length > 1 ? `Marquer les ${free.length} achats à 0 € « prix inconnu »` : 'Marquer l’achat à 0 € « prix inconnu »'}</Button></div>}</div>
}

function Page() {
  const txs = useMoves(), assets = useTable('assets')
  const [f, setF] = useState<'all' | 'buy' | 'sell' | 'zero'>('all'), [limit, setLimit] = useState(100)
  const byId = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets])
  const list = useMemo(() => txs.filter((t) => f === 'all' ? t.type !== 'pull' : (f === 'zero' ? t.priceUnknown || isFree(t) : t.type === f)).sort(byDate).reverse(), [txs, f])
  const months = useMemo(() => {
    const m = new Map<string, Move[]>()
    for (const t of list.slice(0, limit)) { const k = t.date.slice(0, 7); (m.get(k) ?? m.set(k, []).get(k)!).push(t) }
    return [...m]
  }, [list, limit])
  if (!txs.length) return <div className="page"><Empty icon={ReceiptText} title="Aucun achat enregistré"><p>Tous tes achats et tes ventes apparaîtront ici, mois par mois.</p><Button kind="primary" icon={Plus} onClick={() => openAdd()}>Ajouter un achat</Button></Empty></div>
  const sum = (k: string, type: string) => txs.filter((t) => t.date.startsWith(k) && t.type === type).reduce((s, t) => s + amount(t), 0)
  return <div className="page">
    <header className="pagehead"><h1>Achats et ventes</h1><div className="row wrap"><Button icon={PackageOpen} onClick={() => go('ouvertures')}>Ouvertures</Button>{!DEMO && <Button icon={Download} onClick={() => saveFile('cardex-mouvements.csv', toCsv([...txs].sort(byDate), byId), 'text/csv')}>Exporter pour Excel</Button>}</div></header>
    <div className="tools"><Segmented label="Type" value={f} onChange={setF} options={[['all', 'Tout'], ['buy', 'Achats'], ['sell', 'Ventes'], ...(txs.some((t) => t.priceUnknown || isFree(t)) ? [['zero', 'Sans prix'] as ['zero', string]] : [])]} /><span className="muted">{plural(list.length, 'mouvement')}</span></div>
    {f === 'zero' && <NoPrice free={list.filter((t): t is Move & Transaction => isFree(t))} />}
    {f === 'all' && <Summary />}
    {months.map(([k, l]) => <section className="section" key={k}>
      <header><h2>{new Date(`${k}-15T12:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</h2><span className="muted">Achats {money(sum(k, 'buy'))}{sum(k, 'sell') ? `, ventes ${money(sum(k, 'sell'))}` : ''}</span></header>
      <ul className="movers wide">{l.map((t) => { const a = byId.get(t.assetId); return <li key={t.id}><button type="button" onClick={() => openAsset(t.assetId)}><CardImage card={a ?? { name: '?' }} /><span><b>{a?.name ?? 'Fiche supprimée'}</b><small title={longDate(t.date)}>{t.type === 'open' ? `Ouverture du ${shortDate(t.date)}, ${t.qty} ouvert${t.qty > 1 ? 's' : ''}` : <>{t.type === 'buy' ? 'Achat' : 'Vente'} du {shortDate(t.date)}, {t.qty} × {t.priceUnknown ? 'prix inconnu' : money(t.unitPrice)}</>}</small></span><span className="num"><b>{t.priceUnknown || t.type === 'open' ? '–' : `${t.type === 'sell' ? '+' : ''}${money(amount(t))}`}</b></span></button></li> })}</ul>
    </section>)}
    {list.length > limit && <div className="row center"><Button onClick={() => setLimit(limit + 100)}>Afficher la suite</Button></div>}
  </div>
}
export default { id: 'achats', label: 'Achats', icon: ReceiptText, order: 50, nav: 'more', Page } satisfies FeatureModule
