import { useState } from 'react'
import { setManualPrice } from '../data/actions.ts'
import { daysBetween, today } from '../core/dates.ts'
import { doubt } from '../core/valuation.ts'
import { money, parseAmount, percent } from '../core/format.ts'
import { Button, MoneyInput, openSheet, toast } from '../ui/kit.tsx'
import { Check } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { usePositions, useQuote } from './hooks.ts'
import { assetSubtitle } from './labels.ts'
import { MarketLink } from './MarketLink.tsx'
import type { Asset, Quote } from '../core/types.ts'

/** Cardmarket bloque la lecture automatique de ses pages : on ouvre la page déjà filtrée, et la personne recopie le prix. */
const age = (q?: Quote) => (q?.source === 'manual' ? daysBetween(today(new Date(q.fetchedAt)), today()) : undefined)

/** Une fiche : lien vers la page filtrée, et le prix à recopier juste en dessous. */
export function PriceRow({ asset, onSaved }: { asset: Asset; onSaved?: () => void }) {
  const quote = useQuote(asset.id), [v, setV] = useState('')
  const n = parseAmount(v), days = age(quote)
  return <div className="pricerow">
    <CardImage card={asset} />
    <div><b>{asset.name}</b><small>{assetSubtitle(asset)}</small><small>{quote ? money(quote.price) : 'Sans cote'}{days != null ? `, relevé ${days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`}` : quote ? ', automatique' : ''}{quote?.market ? `. Marché : ${money(quote.market.price)}` : ''}</small>{doubt(quote, today()).why === 'moved' && <small className="warn">Le marché a bougé de {percent(doubt(quote, today()).move)} depuis</small>}</div>
    <div className="stack"><MarketLink asset={asset} />
      <form onSubmit={(e) => { e.preventDefault(); if (!n) return; void setManualPrice(asset.id, n); setV(''); toast(`${asset.name} : ${money(n)}.`); onSaved?.() }}>
        <MoneyInput value={v} onChange={setV} placeholder={quote ? String(quote.price.toFixed(2)).replace('.', ',') : '0,00'} aria-label={`Prix relevé pour ${asset.name}`} />
        <Button kind="primary" type="submit" icon={Check} disabled={!n}>OK</Button>
      </form></div>
  </div>
}

function PriceRound() {
  const { held } = usePositions()
  // Ordre figé à l'ouverture : une ligne ne doit pas sauter au moment où l'on valide. Jamais relevées d'abord, puis les plus anciennes.
  const [order] = useState(() => held.filter((p) => !p.asset.grade && (p.quote?.price ?? p.avgCost) >= 5)
    .sort((a, b) => Number(doubt(b.quote, today()).why === 'moved') - Number(doubt(a.quote, today()).why === 'moved') || Math.floor((age(b.quote) ?? 9999) / 7) - Math.floor((age(a.quote) ?? 9999) / 7) || b.value - a.value).map((p) => p.asset))
  const [limit, setLimit] = useState(15)
  return <div className="stack">
    <p className="muted">Colle une fois le lien Cardmarket de la carte. Ensuite, un clic ouvre sa page, filtrée sur la langue, les vendeurs en France et l’état (ou mieux) : recopie la première offre. Seules les fiches de 5 € et plus sont listées, en commençant par celles à revoir.</p>
    {!order.length && <p>Aucune fiche de 5 € ou plus pour l’instant.</p>}
    <ul className="round">{order.slice(0, limit).map((a) => <li key={a.id}><PriceRow asset={a} /></li>)}</ul>
    {order.length > limit && <div className="row center"><Button onClick={() => setLimit(limit + 15)}>Afficher la suite</Button></div>}
  </div>
}
export const openPriceRound = () => openSheet('Relever les prix', <PriceRound />)
