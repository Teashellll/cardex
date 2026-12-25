import { useState } from 'react'
import { getCard, variantsOf, type CardRef } from '../data/catalog/index.ts'
import { ensureCardAsset, getBasis } from '../data/actions.ts'
import { put, remove, useRecord } from '../data/db.ts'
import { today } from '../core/dates.ts'
import { langEnabled, langPrices, useLangState } from '../data/langPrices.ts'
import { cardQuote } from '../core/quotes.ts'
import { money } from '../core/format.ts'
import { Button, closeSheet, Field, openSheet, Segmented, toast } from '../ui/kit.tsx'
import { Heart } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { TransactionForm } from './TransactionForm.tsx'
import { openAsset } from './AssetSheet.tsx'
import { usePositions, useAsync } from './hooks.ts'
import { APPROX, cardNumber, rarity, VARIANTS } from './labels.ts'
import type { Variant } from '../core/types.ts'

export const toCardLike = (c: CardRef) => ({ name: c.name, localId: c.localId, setId: c.set.id, serieId: c.set.serieId, setOfficial: c.set.official, type: c.type })

/** Offre française la plus basse, demandée au clic pour ménager le quota gratuit du jour. */
function FrenchPrice({ id }: { id: number }) {
  const lang = useLangState(), [busy, setBusy] = useState(false), row = lang.day === today() ? lang.rows['c' + id] : undefined
  if (!langEnabled()) return null
  if (row) return <p><b>{row.FR ? `En français : dès ${money(row.FR)}` : 'Aucune offre française connue'}</b></p>
  return <Button busy={busy} onClick={() => { setBusy(true); void langPrices('cards', [id]).finally(() => setBusy(false)) }}>Voir le prix français</Button>
}

/** Fiche d'une carte du catalogue : cote, versions, et ajout au stock. */
export function CardSheet({ card, onSaved }: { card: CardRef; onSaved?: () => void }) {
  const { data, loading, error } = useAsync(() => getCard(card.id), [card.id])
  const options = variantsOf(data)
  const [picked, setPicked] = useState<Variant>(), [grade, setGrade] = useState('')
  const variant = picked && options.includes(picked) ? picked : options[0]
  const quote = data && cardQuote(data, variant, getBasis())
  const wish = useRecord('wishes', card.id)
  const mine = usePositions().held.filter((p) => p.asset.cardId === card.id)
  return <div className="cardsheet">
    <div className="cs-art"><CardImage card={toCardLike(card)} quality="high" /></div>
    <div className="stack">
      <p className="muted">{card.set.name}, n° {cardNumber({ localId: card.localId, setOfficial: card.set.official })}{rarity(data?.rarity ?? card.rarity) && `, ${rarity(data?.rarity ?? card.rarity)}`}</p>
      <p className="bigprice">{loading ? 'Cote en cours…' : error ? 'Cote indisponible' : quote ? money(quote.price) : 'Pas encore cotée'}</p>
      {quote?.productId && variant !== 'reverse' && variant !== 'firstEdition' && <FrenchPrice id={quote.productId} />}
      {quote && <p className="muted">Tendance toutes langues. Moyenne 7 jours {money(quote.avg7)}, 30 jours {money(quote.avg30)}{quote.approx ? `. ${APPROX[quote.approxWhy ?? 'version']}.` : ''}</p>}
      {mine.map((p) => <button type="button" className="rowlink" key={p.asset.id} onClick={() => openAsset(p.asset.id)}>En stock : {p.qty} × {VARIANTS[p.asset.variant ?? 'normal']}{p.asset.grade ? ` ${p.asset.grade}` : ''}, prix moyen {p.qty > p.unknown ? money(p.avgCost) : 'inconnu'}</button>)}
      <Button icon={Heart} aria-pressed={!!wish} onClick={async () => { if (wish) await remove('wishes', card.id); else await put('wishes', { id: card.id, name: card.name, setName: card.set.name }); toast(wish ? 'Retirée des cartes recherchées.' : 'Ajoutée aux cartes recherchées.') }}>{wish ? 'Recherchée' : 'Marquer comme recherchée'}</Button>
      <h3>Ajouter au stock</h3>
      {options.length > 1 && <Segmented label="Version" value={variant} onChange={setPicked} options={options.map((v) => [v, VARIANTS[v]])} />}
      <TransactionForm kind="card" price={quote?.price} resolve={() => ensureCardAsset(card, variant, grade.trim().toUpperCase())} onSaved={onSaved ?? closeSheet} />
      <details><summary>Carte gradée ?</summary><Field label="Société et note" hint="Une carte gradée est suivie à part, avec une cote que tu saisis toi-même.">{(id) => <input id={id} placeholder="PSA 10" value={grade} maxLength={20} onChange={(e) => setGrade(e.target.value)} />}</Field></details>
    </div>
  </div>
}
export const openCard = (card: CardRef, onSaved?: () => void) => openSheet(card.name, <CardSheet card={card} onSaved={onSaved} />, { wide: true })
