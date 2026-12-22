import { useEffect, useMemo, useState } from 'react'
import { useTable } from '../data/db.ts'
import { buildPositions, totals } from '../core/portfolio.ts'

/** Stock calculé en direct à partir des mouvements et des cotes. */
export function usePositions() {
  const assets = useTable('assets'), txs = useTable('transactions'), quotes = useTable('quotes')
  return useMemo(() => {
    const all = buildPositions(assets, txs, new Map(quotes.map((q) => [q.id, q])))
    return { all, held: all.filter((p) => p.qty > 0), totals: totals(all) }
  }, [assets, txs, quotes])
}

/** Quantité possédée par carte du catalogue, toutes versions confondues. */
export function useOwned() {
  const { held } = usePositions()
  return useMemo(() => {
    const m = new Map<string, number>()
    for (const p of held) if (p.asset.cardId) m.set(p.asset.cardId, (m.get(p.asset.cardId) ?? 0) + p.qty)
    return m
  }, [held])
}

export function useAsync<T>(load: () => Promise<T>, deps: unknown[]) {
  const [s, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    let on = true
    set((x) => ({ ...x, loading: true, error: undefined }))
    load().then((data) => on && set({ data, loading: false }), (e) => on && set({ error: e instanceof Error ? e.message : 'Erreur', loading: false }))
    return () => { on = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return s
}
