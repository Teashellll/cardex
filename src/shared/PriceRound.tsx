import { useState } from 'react'
import { useRecord, useTable } from '../data/db.ts'
import { setManualPrice } from '../data/actions.ts'
import { DEMO } from '../data/env.ts'
import { assetCondition, assetLang } from '../core/langprice.ts'
import { daysBetween, today } from '../core/dates.ts'
import { money, parseAmount } from '../core/format.ts'
import { Button, MoneyInput, openSheet, toast } from '../ui/kit.tsx'
import { Check, ExternalLink } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { usePositions } from './hooks.ts'
import { assetSubtitle, langName, marketUrl } from './labels.ts'
import type { Asset, Quote } from '../core/types.ts'

/** Cardmarket bloque la lecture automatique de ses pages : on ouvre la page déjà filtrée, et la personne recopie le prix. */
const age = (q?: Quote) => (q?.source === 'manual' ? daysBetween(today(new Date(q.fetchedAt)), today()) : undefined)

/** Une fiche : lien vers la page filtrée, et le prix à recopier juste en dessous. */
export function PriceRow({ asset, onSaved }: { asset: Asset; onSaved?: () => void }) {
  const quote = useRecord('quotes', asset.id), txs = useTable('transactions'), [v, setV] = useState('')
  const lang = assetLang(asset.id, txs), condition = assetCondition(asset.id, txs), n = parseAmount(v), days = age(quote)
  return <div className="pricerow">
    <CardImage card={asset} />
    <div><b>{asset.name}</b><small>{assetSubtitle(asset)}</small><small>{quote ? money(quote.price) : 'Sans cote'}{days != null ? `, relevé ${days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : `il y a ${days} jours`}` : quote ? ', automatique' : ''}</small></div>
    <form onSubmit={(e) => { e.preventDefault(); if (!n) return; void setManualPrice(asset.id, n); setV(''); toast(`${asset.name} : ${money(n)}.`); onSaved?.() }}>
      <a className="btn see" style={DEMO ? { display: 'none' } : undefined} href={marketUrl(asset, { productId: quote?.productId, lang, condition })} target="_blank" rel="noreferrer">Voir les offres : {langName(lang)}{asset.kind === 'card' ? `, ${condition}` : ''} <ExternalLink size={16} aria-hidden /></a>
      <MoneyInput value={v} onChange={setV} placeholder={quote ? String(quote.price.toFixed(2)).replace('.', ',') : '0,00'} aria-label={`Prix relevé pour ${asset.name}`} />
      <Button kind="primary" type="submit" icon={Check} disabled={!n}>OK</Button>
    </form>
  </div>
}

function PriceRound() {
  const { held } = usePositions()
  // Ordre figé à l'ouverture : une ligne ne doit pas sauter au moment où l'on valide. Jamais relevées d'abord, puis les plus anciennes.
  const [order] = useState(() => held.filter((p) => !p.asset.grade && (p.quote?.price ?? p.avgCost) >= 5)
    .sort((a, b) => Math.floor((age(b.quote) ?? 9999) / 7) - Math.floor((age(a.quote) ?? 9999) / 7) || b.value - a.value).map((p) => p.asset))
  const [limit, setLimit] = useState(15)
  return <div className="stack">
    <p className="muted">Ouvre la page Cardmarket déjà filtrée sur la langue, les vendeurs en France et l’état de ta carte (ou mieux), puis recopie la première offre. Seules les fiches de 5 € et plus sont listées, en commençant par celles à revoir.</p>
    {!order.length && <p>Aucune fiche de 5 € ou plus pour l’instant.</p>}
    <ul className="round">{order.slice(0, limit).map((a) => <li key={a.id}><PriceRow asset={a} /></li>)}</ul>
    {order.length > limit && <div className="row center"><Button onClick={() => setLimit(limit + 15)}>Afficher la suite</Button></div>}
  </div>
}
export const openPriceRound = () => openSheet('Relever les prix', <PriceRound />)
