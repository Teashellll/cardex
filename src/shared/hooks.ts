import { useEffect, useMemo, useState } from 'react'
import { useRecord, useTable } from '../data/db.ts'
import { effectiveQuote, effectiveQuotes } from '../core/valuation.ts'
import { movements } from '../core/openings.ts'
import { balance, buildPositions, overall, totals } from '../core/portfolio.ts'

/** Achats, ventes et mouvements déduits des ouvertures. */
export function useMoves() {
  const txs = useTable('transactions'), openings = useTable('openings')
  return useMemo(() => movements(txs, openings), [txs, openings])
}
/** Prix retenu de chaque fiche. */
export function useQuotes() {
  const quotes = useTable('quotes'), noted = useTable('valuations')
  return useMemo(() => effectiveQuotes(quotes, noted), [quotes, noted])
}

/** Stock calculé en direct à partir des mouvements et des cotes. */
export function usePositions() {
  const assets = useTable('assets'), moves = useMoves(), quotes = useQuotes()
  return useMemo(() => {
    const all = buildPositions(assets, moves, quotes)
    const t = totals(all), b = balance(moves)
    return { all, held: all.filter((p) => p.qty > 0), totals: t, balance: b, overall: overall(t, b.all.spent) }
  }, [assets, moves, quotes])
}

/** Prix retenu d'une fiche : noté à la main, sinon automatique. */
export const useQuote = (id: string) => effectiveQuote(useRecord('quotes', id), useRecord('valuations', id))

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
