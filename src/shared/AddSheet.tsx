import { useEffect, useMemo, useState } from 'react'
import { getSealed, guessSet, searchCards, type CardRef } from '../data/catalog/index.ts'
import { createItem, setManualPrice, setPhotoOf } from '../data/actions.ts'
import { Button, closeAllSheets, closeSheet, Field, MoneyInput, openSheet, Segmented } from '../ui/kit.tsx'
import { ScanLine, Search } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { TransactionForm } from './TransactionForm.tsx'
import { openCard, toCardLike } from './CardSheet.tsx'
import { useAsync } from './hooks.ts'
import { cardNumber, ITEM_TYPES } from './labels.ts'
import { money, parseAmount } from '../core/format.ts'
import { PhotoPicker } from './PhotoPicker.tsx'
import { rankProducts, typeFromName } from '../core/items.ts'
import { go } from '../app/router.ts'
import type { SealedRow } from '../core/tcgdex.ts'

/** Recherche de carte réutilisable (ajout, alertes, correction d'un scan). */
export function CardSearch({ onPick, initial = '' }: { onPick: (c: CardRef) => void; initial?: string }) {
  const [q, setQ] = useState(initial), [hits, setHits] = useState<CardRef[]>(), [busy, setBusy] = useState(false)
  useEffect(() => {
    if (q.trim().length < 2) { setHits(undefined); return }
    let on = true
    setBusy(true)
    const t = setTimeout(() => void searchCards(q).then((r) => { if (on) { setHits(r); setBusy(false) } }), 180)
    return () => { on = false; clearTimeout(t) }
  }, [q])
  return <div className="stack">
    <div className="searchbox"><Search size={18} aria-hidden /><input type="search" aria-label="Chercher une carte" placeholder="Dracaufeu, ou 199/165" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" /></div>
    {!hits && <p className="muted">Tape un nom, un nom et une extension, ou le numéro en bas de la carte.</p>}
    {hits && !busy && !hits.length && <p className="muted">Aucune carte trouvée. Essaie seulement le nom du Pokémon, ou le numéro complet comme 199/165.</p>}
    {hits && <div className="cards">{hits.map((c) => <button type="button" className="cardcell" key={c.id} onClick={() => onPick(c)}><CardImage card={toCardLike(c)} /><b>{c.name}</b><small>{c.set.name} {cardNumber({ localId: c.localId, setOfficial: c.set.official })}</small></button>)}</div>}
  </div>
}

function ItemForm() {
  const sealed = useAsync(async () => getSealed(), []).data
  const [name, setName] = useState(''), [type, setType] = useState('Display'), [market, setMarket] = useState<SealedRow>(), [value, setValue] = useState(''), [photo, setPhoto] = useState<string>()
  const set = useAsync(() => guessSet(name), [name]).data
  const hits = useMemo(() => (!sealed || market || name.length < 3 ? [] : rankProducts(sealed.products, (p) => p[1], name, set).slice(0, 8)), [sealed, name, market, set])
  const rename = (v: string) => { setName(v); setMarket(undefined); setPhoto(undefined); const t = typeFromName(v); if (t) setType(t) }
  const ready = name.trim().length > 1
  return <div className="stack">
    <Field label="Nom de l’item" hint={sealed ? 'Choisis une proposition pour avoir sa cote automatique. Tu peux taper en français.' : 'Mets le type et l’extension, par exemple « Display Règne Delta ».'}>{(id) => <input id={id} value={name} placeholder="Display Évolutions Prismatiques" onChange={(e) => rename(e.target.value)} autoComplete="off" />}</Field>
    {hits.length > 0 && <ul className="picks">{hits.map((p) => <li key={p[0]}><button type="button" onClick={() => setMarket(p)}><span>{p[1]}</span><b>{money(p[3])}</b></button></li>)}</ul>}
    {market && <p className="muted">Cote suivie : {market[1]}. <button type="button" className="rowlink" onClick={() => setMarket(undefined)}>Changer</button></p>}
    <div className="grid2">
      <Field label="Type">{(id) => <select id={id} value={type} onChange={(e) => setType(e.target.value)}>{ITEM_TYPES.map((t) => <option key={t}>{t}</option>)}</select>}</Field>
      {market ? <Field label="Cote Cardmarket">{(id) => <output id={id} className="bigprice">{money(market[3])}</output>}</Field>
        : <Field label="Valeur actuelle (facultatif)" hint="Modifiable à tout moment sur sa fiche.">{(id) => <MoneyInput id={id} value={value} onChange={setValue} placeholder="0,00" />}</Field>}
    </div>
    {ready ? <><PhotoPicker card={{ kind: 'item', name, itemType: type }} query={`${type} ${name} ${market?.[1] ?? ''}`} value={photo} onChange={setPhoto} auto />
      <TransactionForm kind="item" price={market?.[3]} onSaved={closeSheet} resolve={async () => {
        const a = await createItem(name.trim(), type, market?.[0]), v = parseAmount(value)
        if (photo) await setPhotoOf(a.id, photo)
        if (!market && v) await setManualPrice(a.id, v)
        return a
      }} /></> : <p className="muted">Donne un nom à l’item pour continuer.</p>}
  </div>
}

function AddSheet({ tab }: { tab: 'card' | 'item' }) {
  const [t, setT] = useState(tab)
  return <div className="stack">
    <div className="row between"><Segmented label="Que veux-tu ajouter ?" value={t} onChange={setT} options={[['card', 'Une carte'], ['item', 'Un item scellé']]} />
      {t === 'card' && <Button icon={ScanLine} onClick={() => { closeAllSheets(); go('scanner') }}>Scanner</Button>}</div>
    {t === 'card' ? <CardSearch onPick={(c) => openCard(c)} /> : <ItemForm />}
  </div>
}
export const openAdd = (tab: 'card' | 'item' = 'card') => openSheet('Ajouter un achat', <AddSheet tab={tab} />, { wide: true })
