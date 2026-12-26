import { useEffect, useState } from 'react'
import { modules } from './registry.ts'
import type { FeatureModule } from './module.ts'
import { go, useRoute } from './router.ts'
import { Button, Overlays } from '../ui/kit.tsx'
import { Plus } from '../ui/icons.ts'
import { openAdd } from '../shared/AddSheet.tsx'
import { useStorageStatus } from '../data/db.ts'
import { useSyncState } from '../data/sync/index.ts'
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx'
import { SyncBadge } from './SyncBadge.tsx'
import { useUpdateReady } from './update.ts'
import { DEMO } from '../data/env.ts'

function NavLink({ m, active }: { m: FeatureModule; active: boolean }) {
  const badge = m.useBadge?.() ?? 0
  return <a href={`#${m.id}`} aria-current={active ? 'page' : undefined} aria-label={badge ? `${m.label}, ${badge} non lues` : m.label} onClick={(e) => { e.preventDefault(); go(m.id) }}>
    <span className="nav-ico"><m.icon size={21} aria-hidden />{badge > 0 && <b className="badge">{badge > 9 ? '9+' : badge}</b>}</span><span>{m.label}</span>
  </a>
}

export function App() {
  const route = useRoute(), list = modules()
  const current = list.find((m) => m.id === route.id) ?? list[0]
  const main = list.filter((m) => m.nav === 'main'), more = list.filter((m) => m.nav === 'more')
  const storage = useStorageStatus(), sync = useSyncState(), update = useUpdateReady()
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    const f = () => setOffline(!navigator.onLine)
    addEventListener('online', f); addEventListener('offline', f)
    return () => { removeEventListener('online', f); removeEventListener('offline', f) }
  }, [])
  useEffect(() => { document.title = `${current.label} | Cardex` }, [current])
  const half = Math.ceil(main.length / 2)
  return <>
    <a className="skip" href="#contenu" onClick={(e) => { e.preventDefault(); document.getElementById('contenu')?.focus() }}>Aller au contenu</a>
    <aside className="side"><div className="brand">Cardex</div>
      <SyncBadge />
      <Button kind="primary" icon={Plus} onClick={() => openAdd()}>Ajouter un achat</Button>
      <nav aria-label="Menu">{[...main, ...list.filter((m) => m.nav !== 'main')].map((m) => <NavLink key={m.id} m={m} active={m === current} />)}</nav>
    </aside>
    <header className="top"><div className="brand">Cardex</div><nav aria-label="Autres pages"><SyncBadge />{more.map((m) => <NavLink key={m.id} m={m} active={m === current} />)}</nav></header>
    <div className="strips">
      {DEMO && <p className="strip">Démonstration : stock et cotes fictifs, illustrations remplacées par des dessins neutres.</p>}
      {update && <p className="strip">Une nouvelle version de Cardex est prête. <button type="button" onClick={() => location.reload()}>Recharger</button></p>}
      {storage === 'unavailable' && <p className="strip bad" role="alert">Le navigateur bloque le stockage : rien ne sera conservé après fermeture.</p>}
      {storage === 'failing' && <p className="strip bad" role="alert">Cet appareil n’arrive plus à enregistrer. Télécharge une sauvegarde dans les réglages avant de fermer. <button type="button" onClick={() => go('reglages')}>Réglages</button></p>}
      {sync.status === 'error' && !offline && <p className="strip bad" role="alert">Synchronisation en panne : {sync.message} Tes changements restent sur cet appareil. <button type="button" onClick={() => go('reglages')}>Réglages</button></p>}
      {offline && !DEMO && <p className="strip">Hors ligne : les dernières cotes connues sont affichées.</p>}
    </div>
    <main id="contenu" tabIndex={-1} key={current.id + (route.param ?? '')}><ErrorBoundary what="Cette page"><current.Page param={route.param} /></ErrorBoundary></main>
    <nav className="bar" aria-label="Navigation">
      {main.slice(0, half).map((m) => <NavLink key={m.id} m={m} active={m === current} />)}
      <button type="button" className="fab" aria-label="Ajouter un achat" onClick={() => openAdd()}><Plus size={26} aria-hidden /></button>
      {main.slice(half).map((m) => <NavLink key={m.id} m={m} active={m === current} />)}
    </nav>
    <Overlays />
  </>
}
