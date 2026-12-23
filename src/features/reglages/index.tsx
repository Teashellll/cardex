import { useRef, useState, useSyncExternalStore } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { settingsSections } from '../../app/registry.ts'
import { applyTheme, themes } from '../../app/theme.ts'
import { setSettings, useSettings } from '../../data/settings.ts'
import { absorb, dump, useTable } from '../../data/db.ts'
import { getBasis, refreshQuotes, setBasis } from '../../data/actions.ts'
import { DAILY_LIMIT, testLangKey, useLangState } from '../../data/langPrices.ts'
import { DEMO } from '../../data/env.ts'
import { subscribeSync, syncNow, syncState } from '../../data/sync/index.ts'
import { saveFile } from '../../shared/files.ts'
import { isDump } from '../../core/merge.ts'
import { today } from '../../core/dates.ts'
import { plural } from '../../core/format.ts'
import type { PriceBasis } from '../../core/quotes.ts'
import { Button, Field, Section, Segmented, toast } from '../../ui/kit.tsx'
import { Check, Download, RefreshCw, Settings, Upload } from '../../ui/icons.ts'

function Appearance() {
  const s = useSettings()
  return <div className="stack">
    <div className="styles" role="group" aria-label="Style graphique">{themes.map((t) => <button type="button" key={t.id} aria-pressed={s.style === t.id} onClick={() => { setSettings({ style: t.id }); applyTheme() }}>
      <span className="sw">{t.swatches.map((c) => <i key={c} style={{ background: c }} />)}</span><b>{t.name}{s.style === t.id && <Check size={16} aria-hidden />}</b><small>{t.description}</small></button>)}</div>
    <Segmented label="Mode" value={s.mode} onChange={(mode) => { setSettings({ mode }); applyTheme() }} options={[['auto', 'Comme l’appareil'], ['light', 'Clair'], ['dark', 'Sombre']]} />
  </div>
}
const LANG_STATUS = {
  none: '', ok: 'Le service répond : les prix par langue sont actifs.', quota: 'Limite du jour atteinte. Les fiches restantes seront relevées demain.',
  key: 'Clé refusée. Vérifie que tu es bien abonné à l’offre gratuite, puis recopie la clé.', error: 'Le service ne répond pas. Les derniers prix connus sont conservés.',
}
function LangKey() {
  const s = useSettings(), st = useLangState(), [key, setKey] = useState(s.langKey)
  if (DEMO) return null
  const ok = /^[\x21-\x7e]{20,}$/.test(key.trim())
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); setSettings({ langKey: key.trim() }); void testLangKey().then((x) => { if (x === 'ok') { toast('Prix par langue activés.'); void refreshQuotes() } }) }}>
    <Field label="Clé du service de prix par langue" hint={<>Gratuite, à créer sur <a href="https://rapidapi.com/tcggopro/api/pokemon-tcg-api/pricing" target="_blank" rel="noreferrer">RapidAPI</a>. Gardée uniquement sur cet appareil.</>}>{(id) => <input id={id} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />}</Field>
    <div className="row wrap"><Button kind="primary" type="submit" disabled={!ok}>{s.langKey ? 'Vérifier la clé' : 'Activer les prix par langue'}</Button>{s.langKey && <Button onClick={() => { setSettings({ langKey: '' }); setKey('') }}>Retirer la clé</Button>}</div>
    {s.langKey ? <p className={st.status === 'key' ? 'error' : 'muted'} role="status">{LANG_STATUS[st.status]} {st.day === today() ? st.used : 0} demandes sur {DAILY_LIMIT} aujourd’hui.</p> : <p className="muted">Facultatif. Sans clé, la cote automatique est la tendance toutes langues, et « Relever les prix » dans le stock sert à noter les prix français toi-même.</p>}
  </form>
}
function Prices() {
  useTable('prefs')
  const basis = getBasis()
  return <div className="stack"><Field label="Prix utilisé comme cote" hint="Réglage commun à tous tes appareils. Changer de cote fait repartir à zéro les comparaisons des alertes en pourcentage.">{(id) => <select id={id} value={basis} onChange={(e) => { void setBasis(e.target.value as PriceBasis).then(() => refreshQuotes()) }}>
    <option value="lang">Prix le plus bas dans la langue de la carte</option><option value="trend">Tendance, toutes langues</option><option value="avg7">Moyenne sur 7 jours, toutes langues</option><option value="avg30">Moyenne sur 30 jours, toutes langues</option></select>}</Field>
    {basis === 'lang' && !DEMO && <details><summary>Option avancée : prix par langue automatique</summary><LangKey /></details>}</div>
}
function Sync() {
  const s = useSettings(), st = useSyncExternalStore(subscribeSync, syncState)
  const [repo, setRepo] = useState(s.syncRepo), [token, setToken] = useState(s.syncToken)
  if (DEMO) return <p className="muted">Désactivée dans la démonstration. Dans l’application, tes données passent par un dépôt GitHub privé qui t’appartient.</p>
  const clean = repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), ok = /^[\w.-]+\/[\w.-]+$/.test(clean) && token.trim().length > 10
  return <form className="stack" onSubmit={(e) => { e.preventDefault(); setSettings({ syncRepo: clean, syncToken: token.trim() }); void syncNow() }}>
    <p className="muted">Le téléphone et l’ordinateur partagent le même stock grâce à un dépôt GitHub privé. La marche à suivre est dans INSTALLATION.md.</p>
    <Field label="Dépôt privé">{(id) => <input id={id} placeholder="ton-pseudo/cardex-donnees" value={repo} onChange={(e) => setRepo(e.target.value)} autoCapitalize="none" autoComplete="off" spellCheck={false} />}</Field>
    <Field label="Clé d’accès" hint="Gardée uniquement sur cet appareil. Limite-la à ce seul dépôt.">{(id) => <input id={id} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" />}</Field>
    <div className="row wrap"><Button kind="primary" type="submit" icon={RefreshCw} disabled={!ok} busy={st.status === 'busy'}>{s.syncRepo ? 'Synchroniser' : 'Activer'}</Button>{s.syncRepo && <Button onClick={() => { setSettings({ syncRepo: '', syncToken: '' }); setRepo(''); setToken(''); void syncNow() }}>Désactiver sur cet appareil</Button>}</div>
    {st.status === 'error' ? <p className="error" role="alert">{st.message}</p> : s.lastSync > 0 && <p className="muted">Dernière synchronisation : {new Date(s.lastSync).toLocaleString('fr-FR')}</p>}
  </form>
}
function Backup() {
  const file = useRef<HTMLInputElement>(null), n = useTable('transactions').length
  if (DEMO) return <p className="muted">Désactivée dans la démonstration.</p>
  return <div className="stack"><p className="muted">{plural(n, 'mouvement')} sur cet appareil. Importer une sauvegarde complète le stock actuel sans l’effacer.</p>
    <div className="row wrap"><Button icon={Download} onClick={() => saveFile(`cardex-${today()}.json`, JSON.stringify(dump()), 'application/json')}>Télécharger une sauvegarde</Button><Button icon={Upload} onClick={() => file.current?.click()}>Importer</Button></div>
    <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
      const f = e.target.files?.[0]
      e.target.value = ''
      try {
        const d: unknown = JSON.parse(await f!.text())
        if (!isDump(d)) throw 0
        await absorb(d); void syncNow(); toast('Sauvegarde importée.')
      } catch { toast('Ce fichier n’est pas une sauvegarde Cardex.') }
    }} /></div>
}
function Page() {
  return <div className="page narrow"><header className="pagehead"><h1>Réglages</h1></header>{settingsSections().map((s) => <Section key={s.id} title={s.title}><s.Component /></Section>)}
    <p className="muted">Données et illustrations des cartes : TCGdex. Cotes : Cardmarket et TCGplayer via TCGdex, prix par langue via TCGGO. Cardex est un outil personnel, sans lien avec The Pokémon Company.</p></div>
}
export default {
  id: 'reglages', label: 'Réglages', icon: Settings, order: 90, nav: 'more', Page,
  settings: [{ id: 'style', order: 10, title: 'Style', Component: Appearance }, { id: 'prix', order: 20, title: 'Cote', Component: Prices }, { id: 'sync', order: 30, title: 'Téléphone et ordinateur', Component: Sync }, { id: 'backup', order: 50, title: 'Sauvegarde', Component: Backup }],
} satisfies FeatureModule
