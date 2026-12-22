import { useEffect, useState } from 'react'
import { modules } from './registry.ts'
import type { FeatureModule } from './module.ts'
import { go, useRoute } from './router.ts'
import { Button, Overlays, toast } from '../ui/kit.tsx'
import { Plus } from '../ui/icons.ts'
import { openAdd } from '../shared/AddSheet.tsx'
import { storageError } from '../data/db.ts'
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
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    const f = () => setOffline(!navigator.onLine)
    addEventListener('online', f); addEventListener('offline', f)
    if (storageError) toast('Le navigateur bloque le stockage : rien ne sera conservé après fermeture.')
    return () => { removeEventListener('online', f); removeEventListener('offline', f) }
  }, [])
  useEffect(() => { document.title = `${current.label} | Cardex` }, [current])
  const half = Math.ceil(main.length / 2)
  return <>
    <a className="skip" href="#contenu" onClick={(e) => { e.preventDefault(); document.getElementById('contenu')?.focus() }}>Aller au contenu</a>
    <aside className="side"><div className="brand">Cardex</div>
      <Button kind="primary" icon={Plus} onClick={() => openAdd()}>Ajouter un achat</Button>
      <nav aria-label="Menu">{[...main, ...more].map((m) => <NavLink key={m.id} m={m} active={m === current} />)}</nav>
    </aside>
    <header className="top"><div className="brand">Cardex</div><nav aria-label="Autres pages">{more.map((m) => <NavLink key={m.id} m={m} active={m === current} />)}</nav></header>
    {DEMO && <p className="strip">Démonstration : stock et cotes fictifs, illustrations remplacées par des dessins neutres.</p>}
    {offline && !DEMO && <p className="strip">Hors ligne : les dernières cotes connues sont affichées.</p>}
    <main id="contenu" tabIndex={-1} key={current.id + (route.param ?? '')}><current.Page param={route.param} /></main>
    <nav className="bar" aria-label="Navigation">
      {main.slice(0, half).map((m) => <NavLink key={m.id} m={m} active={m === current} />)}
      <button type="button" className="fab" aria-label="Ajouter un achat" onClick={() => openAdd()}><Plus size={26} aria-hidden /></button>
      {main.slice(half).map((m) => <NavLink key={m.id} m={m} active={m === current} />)}
    </nav>
    <Overlays />
  </>
}
