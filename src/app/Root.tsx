import { App } from './App.tsx'
import { useStorageStatus } from '../data/db.ts'
import { ErrorBoundary } from '../ui/ErrorBoundary.tsx'

const Notice = ({ title, text, reload }: { title: string; text: string; reload?: boolean }) =>
  <main className="page narrow"><div className="empty"><h1>{title}</h1><p>{text}</p>{reload && <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Recharger</button>}</div></main>

/** Premier écran : jamais de page blanche, même si la base locale ne s'ouvre pas tout de suite. */
export function Root() {
  const s = useStorageStatus()
  if (s === 'opening') return <Notice title="Ouverture de Cardex" text="Lecture de ton stock…" />
  if (s === 'blocked') return <Notice title="Ferme les autres onglets Cardex" text="Une ancienne version est encore ouverte et empêche la mise à jour. Ferme-la : cette page s’ouvrira toute seule." />
  if (s === 'closed') return <Notice title="Cardex a été mise à jour" text="Une version plus récente est ouverte dans un autre onglet. Recharge celui-ci pour continuer." reload />
  return <ErrorBoundary what="Cardex"><App /></ErrorBoundary>
}
