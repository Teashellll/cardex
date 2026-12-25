import { useSyncState } from '../data/sync/index.ts'
import { useSettings } from '../data/settings.ts'
import { CloudAlert, CloudCheck, CloudUpload, RefreshCw } from '../ui/icons.ts'
import { go } from './router.ts'

/** État de la synchronisation, visible sur toutes les pages. Rien si elle n'est pas configurée. */
export function SyncBadge() {
  const st = useSyncState(), s = useSettings()
  if (!s.syncRepo || !s.syncToken) return null
  const [Icon, label] = st.status === 'error' ? [CloudAlert, 'Synchro en panne'] as const
    : st.status === 'busy' ? [RefreshCw, 'Synchro en cours'] as const
      : s.dirty ? [CloudUpload, 'Envoi en attente'] as const : [CloudCheck, 'Tout est synchronisé'] as const
  return <button type="button" className={'syncbadge' + (st.status === 'error' ? ' bad' : '')} aria-label={label} title={`${label}${s.lastSync ? `. Dernière fois : ${new Date(s.lastSync).toLocaleString('fr-FR')}` : ''}`} onClick={() => go('reglages')}>
    <Icon size={20} aria-hidden className={st.status === 'busy' ? 'spin' : undefined} /><span>{label}</span></button>
}
