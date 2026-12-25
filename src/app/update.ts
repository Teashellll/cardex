import { useSyncExternalStore } from 'react'

/** Prévient quand une nouvelle version vient d'être installée en arrière-plan : un seul rechargement suffit alors. */
let ready = false
const listeners = new Set<() => void>()
export const useUpdateReady = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f) } }, () => ready)

export function watchUpdates() {
  const sw = navigator.serviceWorker
  if (!sw) return
  const hadOne = !!sw.controller // au tout premier passage, ce n'est pas une mise à jour
  sw.addEventListener('controllerchange', () => { if (hadOne) { ready = true; listeners.forEach((f) => f()) } })
  let last = Date.now()
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || Date.now() - last < 36e5) return
    last = Date.now()
    void sw.getRegistration().then((r) => r?.update()).catch(() => {})
  })
}
