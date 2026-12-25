import { useMemo, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { put, remove, uid, useTable } from '../../data/db.ts'
import { ensureCardAsset, onAlerts, quoteOf, refreshQuotes } from '../../data/actions.ts'
import { getCard, variantsOf } from '../../data/catalog/index.ts'
import { setSettings, settings, useSettings } from '../../data/settings.ts'
import { DEMO } from '../../data/env.ts'
import { describeRule, windowLabel } from '../../core/alerts.ts'
import { money, parseAmount } from '../../core/format.ts'
import { usePositions } from '../../shared/hooks.ts'
import { CardSearch } from '../../shared/AddSheet.tsx'
import { openAsset } from '../../shared/AssetSheet.tsx'
import { assetSubtitle } from '../../shared/labels.ts'
import { go } from '../../app/router.ts'
import { Button, closeSheet, Empty, Field, MoneyInput, openSheet, Section, toast } from '../../ui/kit.tsx'
import { Bell, BellRing, Pencil, Plus, Trash2, TrendingDown, TrendingUp } from '../../ui/icons.ts'
import type { AlertKind, AlertRule, AlertWindow, Asset } from '../../core/types.ts'

const KINDS: [AlertKind, string][] = [['move', 'Hausse ou baisse'], ['rise', 'Hausse'], ['drop', 'Baisse'], ['above', 'Dépasse un prix'], ['below', 'Passe sous un prix']]

function RuleForm({ target, rule }: { target?: Asset; rule?: AlertRule }) {
  const { held } = usePositions(), assets = useTable('assets')
  const [who, setWho] = useState(rule?.target ?? target?.id ?? 'all')
  const [kind, setKind] = useState<AlertKind>(rule?.kind ?? 'move'), [win, setWin] = useState<AlertWindow>(rule?.window ?? 7)
  const [v, setV] = useState(rule ? String(rule.threshold).replace('.', ',') : '20'), [min, setMin] = useState(String(rule?.minPrice ?? 5))
  const [pick, setPick] = useState(false)
  const price = kind === 'above' || kind === 'below', n = parseAmount(v)
  const asset = assets.find((a) => a.id === who), mine = who !== 'all' ? quoteOf(who) : undefined, quote = mine?.market ?? mine
  const choices = useMemo(() => {
    const l = [...held].sort((a, b) => b.value - a.value).map((p) => p.asset)
    return asset && !l.includes(asset) ? [asset, ...l] : l
  }, [held, asset])
  const kinds = who === 'all' ? KINDS.slice(0, 3) : KINDS
  if (pick) return <CardSearch onPick={async (c) => {
    const variant = variantsOf(await getCard(c.id).catch(() => undefined))[0]
    const a = await ensureCardAsset(c, variant)
    setWho(a.id); setPick(false)
  }} />
  return <form className="stack" onSubmit={async (e) => {
    e.preventDefault()
    if (!n) return
    await put('alertRules', { id: rule?.id ?? uid(), target: who, kind, threshold: n, window: win, minPrice: who === 'all' ? parseAmount(min) ?? 0 : undefined, enabled: true, fired: {} })
    if (who !== 'all') void refreshQuotes({ only: [who] })
    toast(rule ? 'Alerte modifiée.' : 'Alerte créée.')
    closeSheet()
  }}>
    <Field label="Surveiller">{(id) => <select id={id} value={who} onChange={(e) => { if (e.target.value === '+') return setPick(true); setWho(e.target.value); if (e.target.value === 'all' && price) { setKind('move'); setV('20') } }}>
      <option value="all">Tout mon stock</option><option value="+">Une carte que je n’ai pas…</option>{choices.map((a) => <option key={a.id} value={a.id}>{a.name}, {assetSubtitle(a)}</option>)}</select>}</Field>
    <Field label="Me prévenir en cas de">{(id) => <select id={id} value={kind} onChange={(e) => { const k = e.target.value as AlertKind, p = k === 'above' || k === 'below'; if (p !== price) setV(p ? (quote ? String(Math.round(quote.price * (k === 'above' ? 1.2 : 0.8) * 100) / 100).replace('.', ',') : '') : '20'); setKind(k) }}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>}</Field>
    <div className="grid2">
      <Field label={price ? 'Prix' : 'Au moins'} hint={price && quote ? `${mine?.market ? 'Tendance du marché' : 'Cote actuelle'} : ${money(quote.price)}` : undefined}>{(id) => <MoneyInput id={id} value={v} onChange={setV} suffix={price ? '€' : '%'} />}</Field>
      {!price && <Field label="Sur la période">{(id) => <select id={id} value={String(win)} onChange={(e) => setWin(e.target.value === 'cost' ? 'cost' : (Number(e.target.value) as AlertWindow))}>{([1, 7, 30, 'cost'] as AlertWindow[]).map((w) => <option key={w} value={String(w)}>{windowLabel(w)}</option>)}</select>}</Field>}
    </div>
    {who === 'all' && <Field label="Ignorer les cartes sous" hint="Une commune qui passe de 0,05 € à 0,10 € fait +100 % : ce filtre évite ce bruit.">{(id) => <MoneyInput id={id} value={min} onChange={setMin} />}</Field>}
    <div className="row end"><Button kind="primary" type="submit" disabled={!n}>{rule ? 'Enregistrer' : 'Créer l’alerte'}</Button></div>
  </form>
}
const openRule = (o: { target?: Asset; rule?: AlertRule } = {}) => openSheet(o.rule ? 'Modifier l’alerte' : 'Nouvelle alerte', <RuleForm {...o} />)

function RuleRow({ r, name }: { r: AlertRule; name?: string }) {
  return <li className={r.enabled ? '' : 'off'}><label className="check"><input type="checkbox" checked={r.enabled} onChange={(e) => void put('alertRules', { ...r, enabled: e.target.checked, fired: {} })} /><span>{describeRule(r, name)}{r.target === 'all' && r.minPrice ? `, cartes de ${money(r.minPrice)} et plus` : ''}</span></label>
    <Button kind="ghost" icon={Pencil} aria-label="Modifier" onClick={() => openRule({ rule: r })} /><Button kind="ghost" icon={Trash2} aria-label="Supprimer l’alerte" onClick={() => { void remove('alertRules', r.id); toast('Alerte supprimée.', { label: 'Annuler', run: () => void put('alertRules', r) }) }} /></li>
}

function Events({ limit }: { limit?: number }) {
  const events = [...useTable('alertEvents')].sort((a, b) => b.at - a.at)
  return <ul className="events">{events.slice(0, limit).map((e) => <li key={e.id} className={e.read ? '' : 'new'}><button type="button" onClick={() => { if (!e.read) void put('alertEvents', { ...e, read: true }); openAsset(e.assetId) }}>
    <span className={'evt ' + (e.up ? 'up' : 'down')}>{e.up ? <TrendingUp size={18} aria-hidden /> : <TrendingDown size={18} aria-hidden />}</span><span><b>{e.title}</b><small>{e.body}</small></span><time>{new Date(e.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</time></button></li>)}</ul>
}

function Page() {
  const rules = useTable('alertRules'), events = useTable('alertEvents'), assets = useTable('assets')
  const names = new Map(assets.map((a) => [a.id, a.name])), unread = events.filter((e) => !e.read)
  return <div className="page narrow">
    <header className="pagehead"><h1>Alertes</h1><Button kind="primary" icon={Plus} onClick={() => openRule()}>Nouvelle alerte</Button></header>
    {!rules.length && !events.length && <Empty icon={Bell} title="Aucune alerte pour l’instant"><p>Fixe un seuil de prix ou un pourcentage de hausse ou de baisse, sur une carte ou sur tout ton stock.</p></Empty>}
    {events.length > 0 && <Section title="Déclenchées" action={unread.length > 0 && <Button onClick={() => void put('alertEvents', ...unread.map((e) => ({ ...e, read: true })))}>Tout marquer comme lu</Button>}><Events limit={50} /></Section>}
    {rules.length > 0 && <Section title="Surveillance en cours"><ul className="rules">{rules.map((r) => <RuleRow key={r.id} r={r} name={names.get(r.target)} />)}</ul></Section>}
    {rules.length > 0 && <p className="muted">Une alerte part une seule fois quand le seuil est franchi, puis se réarme quand la cote repasse de l’autre côté. Les alertes suivent la tendance du marché, même pour une carte dont tu as noté le prix.</p>}
  </div>
}

function Widget() {
  const unread = useTable('alertEvents').filter((e) => !e.read)
  if (!unread.length) return null
  return <Section title="Alertes récentes" action={<Button onClick={() => go('alertes')}>Tout voir</Button>}><Events limit={4} /></Section>
}
function AssetPanel({ asset }: { asset: Asset }) {
  const rules = useTable('alertRules').filter((r) => r.target === asset.id)
  return <Section title="Alertes" action={<Button icon={Bell} onClick={() => openRule({ target: asset })}>Créer une alerte</Button>}>
    {rules.length ? <ul className="rules">{rules.map((r) => <RuleRow key={r.id} r={r} name={asset.name} />)}</ul> : <p className="muted">Aucune alerte propre à cette fiche.</p>}</Section>
}
function NotificationSettings() {
  const { notifications } = useSettings(), can = 'Notification' in window && !DEMO
  return <><label className="check"><input type="checkbox" checked={notifications && can} disabled={!can} onChange={async (e) => {
    if (!e.target.checked) return setSettings({ notifications: false })
    const p = await Notification.requestPermission()
    setSettings({ notifications: p === 'granted' })
    if (p !== 'granted') toast('Le navigateur refuse les notifications. Autorise-les dans ses réglages.')
  }} />Afficher une notification quand une alerte se déclenche</label>
    <p className="muted">{can ? 'Ces notifications partent quand Cardex s’ouvre et actualise les cotes. Pour être prévenu app fermée, active le veilleur quotidien : la marche à suivre est dans INSTALLATION.md.' : 'Indisponible ici. Sur iPhone, ajoute d’abord Cardex à l’écran d’accueil.'}</p></>
}
function start() {
  onAlerts(async (events) => {
    toast(events.length > 1 ? `${events.length} alertes déclenchées.` : events[0].title, { label: 'Voir', run: () => go('alertes') })
    if (!settings().notifications || !('Notification' in window) || Notification.permission !== 'granted') return
    const reg = await navigator.serviceWorker?.getRegistration()
    for (const e of events.slice(0, 5)) {
      const o = { body: e.body, tag: e.id, icon: './icon-192.png' }
      if (reg) void reg.showNotification(e.title, o)
      else try { new Notification(e.title, o) } catch { /* mobile sans service worker */ }
    }
  })
}
export default {
  id: 'alertes', label: 'Alertes', icon: BellRing, order: 40, nav: 'main', Page, start,
  useBadge: () => useTable('alertEvents').filter((e) => !e.read).length,
  widgets: [{ id: 'alerts', order: 30, Component: Widget }],
  assetPanels: [{ id: 'alerts', order: 10, Component: AssetPanel }],
  settings: [{ id: 'notifications', order: 40, title: 'Notifications', Component: NotificationSettings }],
} satisfies FeatureModule
