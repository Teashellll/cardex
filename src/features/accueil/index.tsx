import { useMemo, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { widgets } from '../../app/registry.ts'
import { useTable } from '../../data/db.ts'
import { refreshQuotes } from '../../data/actions.ts'
import { useSettings } from '../../data/settings.ts'
import { useMoves, usePositions } from '../../shared/hooks.ts'
import { openAdd } from '../../shared/AddSheet.tsx'
import { openAsset } from '../../shared/AssetSheet.tsx'
import { assetSubtitle } from '../../shared/labels.ts'
import { CardImage } from '../../ui/CardImage.tsx'
import { ErrorBoundary } from '../../ui/ErrorBoundary.tsx'
import { LineChart } from '../../ui/LineChart.tsx'
import { Button, Delta, Empty, openSheet, Section, Segmented, toast } from '../../ui/kit.tsx'
import { Boxes, House, Plus, RefreshCw, ScanLine } from '../../ui/icons.ts'
import { go } from '../../app/router.ts'
import { addDays, today } from '../../core/dates.ts'
import { longDate, money, percent, plural, signedMoney } from '../../core/format.ts'
import { investedSeries } from '../../core/portfolio.ts'
import { variation } from '../../core/quotes.ts'
import { signal } from '../../core/valuation.ts'
import { periodResult, timeline } from '../../core/timeline.ts'

type Range = '30' | '90' | '365' | 'all'

export function RefreshButton() {
  const { lastRefresh } = useSettings(), [p, setP] = useState('')
  const run = async () => {
    setP('…')
    const r = await refreshQuotes({ onProgress: (d, t) => setP(`${d}/${t}`) }).catch(() => undefined)
    setP('')
    toast(!r || (r.failed && !r.updated) ? 'Impossible de joindre la source des cotes. Les dernières connues restent affichées.'
      : `${plural(r.updated, 'cote')} à jour${r.missing ? `, ${r.missing} sans cote chez Cardmarket` : ''}${r.failed ? `, ${r.failed} en échec` : ''}.`)
  }
  return <Button icon={RefreshCw} busy={!!p} onClick={() => void run()} title={lastRefresh ? `Dernière actualisation : ${new Date(lastRefresh).toLocaleString('fr-FR')}` : undefined}>{p && p !== '…' ? p : 'Actualiser'}</Button>
}

/** Explique chaque montant de l'accueil avec les chiffres du moment. */
function Figures() {
  const { totals: t, balance: b, overall: o } = usePositions()
  return <ul className="howlist">
          <li><b>Valeur estimée</b> : ton prix noté s’il existe, sinon la cote automatique. Frais et commissions de revente non déduits.</li>
          <li><b>Investi</b> : ce que t’ont coûté les pièces encore en stock, frais compris.</li>
          <li><b>Résultat global</b> : {signedMoney(t.gain)} sur le stock et {signedMoney(t.realized)} sur tes ventes{o.ratio != null && <>, soit {percent(o.ratio)} des {money(b.all.spent)} dépensés depuis le début</>}.</li>
          <li><b>Prix inconnu</b> : une pièce dont tu as oublié le prix compte dans la valeur, jamais dans le gain. Une pièce à 0 € est considérée comme gratuite.</li>
          <li><b>Produit ouvert</b> : il sort du stock, et ce qu’il a coûté passe aux cartes que tu as gardées, selon leur valeur ce jour-là.</li>
          <li>Un achat ajouté avec une date passée est compté au prix payé jusqu’à sa première cote connue.</li></ul>
}

function Hero() {
  const { totals: t, held, overall: o } = usePositions(), snaps = useTable('snapshots'), txs = useMoves(), hist = useTable('history')
  const [range, setRange] = useState<Range>('90')
  const now = today()
  const best = useMemo(() => held.filter((p) => p.asset.cardId).sort((a, b) => b.value / b.qty - a.value / a.qty).slice(0, 3), [held])
  const { series, period } = useMemo(() => {
    const from = range === 'all' ? '0000' : addDays(now, -Number(range))
    const value = timeline(txs, hist, snaps.filter((s) => s.id >= from && s.id < now).map((s) => s.id)).map((d) => ({ date: d.date, value: d.value }))
    value.push({ date: now, value: t.value })
    const all = investedSeries(txs), before = all.filter((p) => p.date < from).at(-1), inside = all.filter((p) => p.date >= from)
    // Point de départ : on prolonge le montant investi jusqu'au bord gauche de la période.
    const start = range === 'all' ? undefined : value[0].date < (inside[0]?.date ?? now) ? value[0].date : inside[0]?.date
    const invested = [...(before && start && start !== inside[0]?.date ? [{ date: start, value: before.value }] : []), ...inside]
    if (invested.at(-1)?.date !== now) invested.push({ date: now, value: t.invested })
    return { series: [{ name: 'Valeur estimée', color: 'var(--c1)', points: value, area: true }, { name: 'Montant investi', color: 'var(--c2)', points: invested, step: true, area: 'theme' as const }], period: range === 'all' ? undefined : periodResult(t, txs, hist, snaps, from, now) }
  }, [snaps, txs, hist, range, t, now])
  return <div className="hero">
    <div className="hero-in">
      <div className="hero-fig"><div className="score"><h1>Valeur estimée du stock</h1><p className="figure">{money(t.value)}</p><Delta amount={t.gain} ratio={t.invested ? t.gainPct : undefined} size={18} />{best.length > 0 && <div className="fan" aria-hidden>{best.map((p) => <CardImage key={p.asset.id} card={p.asset} />)}</div>}</div>
        <dl className="facts"><div><dt>Investi</dt><dd>{money(t.invested)}</dd></div><div><dt>Résultat global</dt><dd>{signedMoney(o.result)}</dd></div><div><dt>Pièces</dt><dd>{t.count.toLocaleString('fr-FR')}</dd></div></dl>
        <button type="button" className="how" onClick={() => openSheet('D’où viennent ces chiffres ?', <Figures />)}>D’où viennent ces chiffres ?</button>
        {t.unknown > 0 && <p className="note">{plural(Math.ceil(t.unknown), 'pièce')} au prix payé inconnu : dans la valeur, pas dans le gain.</p>}
        {t.unquoted > 0 && <p className="note">{plural(t.unquoted, 'fiche')} sans cote : comptée{t.unquoted > 1 ? 's' : ''} au prix payé.</p>}
      </div>
      <div className="hero-chart">
        <h2 className="chart-title">Évolution</h2>
        <div className="row between wrap"><Segmented label="Période" value={range} onChange={setRange} options={[['30', '1 mois'], ['90', '3 mois'], ['365', '1 an'], ['all', 'Tout']]} />{period != null && <span className="note">Résultat {period.since ? `depuis le ${longDate(period.since)}` : 'sur la période'}, ventes comprises : <Delta amount={period.gain} /></span>}</div>
        <LineChart label="Valeur estimée du stock et montant investi" series={series} height={240} zero />
        {snaps.length < 3 && <p className="note">La courbe de valeur démarre aujourd’hui et gagne un point par jour.</p>}
      </div>
    </div>
  </div>
}

function Movers() {
  const { held } = usePositions(), hist = useTable('history')
  const rows = useMemo(() => {
    const h = new Map(hist.map((x) => [x.id, x])), now = today()
    return held.map((p) => { const s = signal(p.quote, h.get(p.asset.id)); return { p, price: s?.quote.price ?? 0, market: !!p.quote?.market, v: variation(7, now, s?.quote, s?.history) } }).filter((r) => r.v != null && Math.abs(r.v) >= 0.005 && r.price >= 1)
      .sort((a, b) => Math.abs(b.v!) - Math.abs(a.v!)).slice(0, 6)
  }, [held, hist])
  if (!rows.length) return null
  return <Section title="Ce qui bouge sur 7 jours" action={<RefreshButton />}>
    <ul className="movers">{rows.map(({ p, v, price, market }) => <li key={p.asset.id}><button type="button" onClick={() => openAsset(p.asset.id)}><CardImage card={p.asset} /><span><b>{p.asset.name}</b><small>{assetSubtitle(p.asset)}{market && ', tendance du marché'}</small></span><span className="num"><b>{money(price)}</b><Delta ratio={v} /></span></button></li>)}</ul>
  </Section>
}

function Breakdown() {
  const { held, totals: t } = usePositions()
  const rows = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of held) { const k = p.asset.kind === 'item' ? 'Items scellés' : p.asset.setName ?? 'Autre'; m.set(k, (m.get(k) ?? 0) + p.value) }
    const l = [...m].sort((a, b) => b[1] - a[1])
    return l.length > 6 ? [...l.slice(0, 5), [`${l.length - 5} autres extensions`, l.slice(5).reduce((s, x) => s + x[1], 0)] as [string, number]] : l
  }, [held])
  if (!rows.length || !t.value) return null
  const max = Math.max(...rows.map((r) => r[1]))
  return <Section title="Où est la valeur">
    <ul className="hbars">{rows.map(([k, v]) => <li key={k} title={`${k} : ${money(v)}`}><span>{k}</span><span className="num">{money(v)} <small>{percent(v / t.value).replace('+', '')}</small></span><i style={{ width: `${Math.max(1, (v / max) * 100)}%` }} /></li>)}</ul>
  </Section>
}

function Page() {
  const { all } = usePositions()
  if (!all.length) return <div className="page"><Empty icon={Boxes} title="Ton stock est vide">
    <p>Ajoute une première carte avec son prix d’achat : la valeur, le prix moyen et les graphiques se calculent tout seuls.</p>
    <div className="row wrap center"><Button kind="primary" icon={Plus} onClick={() => openAdd()}>Ajouter un achat</Button><Button icon={ScanLine} onClick={() => go('scanner')}>Scanner une carte</Button></div>
  </Empty></div>
  return <><Hero /><div className="page board">{widgets().map((w) => <ErrorBoundary key={w.id} what="Ce bloc"><w.Component /></ErrorBoundary>)}</div></>
}

export default {
  id: 'accueil', label: 'Accueil', icon: House, order: 10, nav: 'main', Page,
  widgets: [{ id: 'movers', order: 10, Component: Movers }, { id: 'breakdown', order: 20, Component: Breakdown }],
} satisfies FeatureModule
