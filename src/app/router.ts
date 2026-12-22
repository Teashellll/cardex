import { useSyncExternalStore } from 'react'

const read = () => { try { return decodeURIComponent(location.hash.slice(1)) } catch { return '' } }
export function useRoute() {
  const h = useSyncExternalStore((f) => { addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, read)
  const i = h.indexOf('-')
  return i < 0 ? { id: h, param: undefined } : { id: h.slice(0, i), param: h.slice(i + 1) }
}
export const go = (id: string, param?: string) => { location.hash = param ? `${id}-${param}` : id; scrollTo(0, 0) }
