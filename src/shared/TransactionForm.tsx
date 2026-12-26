import { useEffect, useRef, useState } from 'react'
import { Button, closeSheet, Field, MoneyInput, Segmented, toast } from '../ui/kit.tsx'
import { cleanMarketLink, CONDITIONS, LANGS } from './labels.ts'
import { today } from '../core/dates.ts'
import { money, parseAmount } from '../core/format.ts'
import { allMoves, movementRefusal, refreshQuotes, saveTransaction, setMarketLink } from '../data/actions.ts'
import { all, get } from '../data/db.ts'
import { lotUnit, replay } from '../core/portfolio.ts'
import type { Asset, Transaction } from '../core/types.ts'

type Resolve = () => Promise<Asset>

/** Saisie d'un achat ou d'une vente. `resolve` crée la fiche au moment d'enregistrer, pas avant. */
export function TransactionForm({ kind, resolve, asset, edit, type = 'buy', price, onSaved }: { kind: 'card' | 'item'; resolve: Resolve; asset?: Asset; edit?: Transaction; type?: 'buy' | 'sell'; price?: number; onSaved?: () => void }) {
  const last = all('transactions').filter((t) => t.type === 'buy').sort((a, b) => b.updatedAt - a.updatedAt)[0]
  // Un lot se modifie par son prix total : c'est ce qui a été payé, l'unité n'en est que la division.
  const lot = !!edit && edit.qty > 1 && Math.abs(edit.unitPrice * 100 - Math.round(edit.unitPrice * 100)) > 1e-6
  const [mode, setMode] = useState<'unit' | 'total'>(lot ? 'total' : 'unit')
  const [f, set] = useState({
    qty: String(edit?.qty ?? 1), price: edit && !edit.priceUnknown ? String(lot ? Math.round(edit.unitPrice * edit.qty * 100) / 100 : edit.unitPrice).replace('.', ',') : '', fees: edit?.fees ? String(edit.fees).replace('.', ',') : '',
    date: edit?.date ?? today(), condition: edit?.condition ?? last?.condition ?? 'NM', lang: edit?.lang ?? last?.lang ?? 'FR', note: edit?.note ?? '',
  })
  const [unknown, setUnknown] = useState(!!edit?.priceUnknown)
  const sending = useRef(false), [link, setLink] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const up = (p: Partial<typeof f>) => { set({ ...f, ...p }); setError('') }
  useEffect(() => { if (type === 'sell' && !edit && price) up({ price: String(price).replace('.', ',') }) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const owned = asset ? replay(allMoves().filter((t) => t.assetId === asset.id && t.id !== edit?.id)).qty : 0
  const qty = Number(f.qty), p = parseAmount(f.price), fees = f.fees && !unknown ? parseAmount(f.fees) : 0
  const unit = unknown ? 0 : p != null && qty > 0 ? (mode === 'total' ? lotUnit(p, qty) : p) : undefined
  const total = unit != null && fees != null ? unit * qty + (type === 'buy' ? fees : -fees) : undefined

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!Number.isInteger(qty) || qty < 1) return setError('La quantité doit être un nombre entier, au moins 1.')
    if (unit == null) return setError('Indique le prix payé, par exemple 12,50. Mets 0 pour une carte reçue ou sortie d’un booster, ou coche « prix inconnu ».')
    if (fees == null) return setError('Les frais doivent être un montant, par exemple 1,20.')
    if (!f.date || f.date > today()) return setError('La date ne peut pas être dans le futur.')
    if (type === 'sell' && qty > owned) return setError(`Tu n'en as que ${owned} en stock.`)
    const market = link.trim() ? cleanMarketLink(link) : undefined
    if (link.trim() && !market) return setError('Ce lien n’est pas celui d’une fiche Cardmarket. Ouvre la page de la carte elle-même, puis copie son adresse.')
    const movement = { id: edit?.id, type, qty, unitPrice: unit, priceUnknown: unknown || undefined, fees, date: f.date, note: f.note.trim() || undefined, lang: f.lang, ...(kind === 'card' ? { condition: f.condition } : {}) }
    const no = asset && movementRefusal({ ...movement, assetId: asset.id })
    if (no) return setError(no)
    if (sending.current) return // double appui
    sending.current = true
    setBusy(true)
    const a = asset ?? (await resolve())
    if (market) await setMarketLink(a.id, market)
    await saveTransaction({ ...movement, assetId: a.id })
    void refreshQuotes({ only: [a.id] })
    toast(edit ? 'Mouvement modifié.' : type === 'buy' ? `${a.name} ajouté au stock.` : `Vente de ${a.name} enregistrée.`)
    setBusy(false); sending.current = false
    onSaved ? onSaved() : closeSheet()
  }
  return <form className="stack" onSubmit={submit} noValidate>
    <div className="grid2">
      <Field label="Quantité">{(id) => <input id={id} type="number" min={1} step={1} inputMode="numeric" value={f.qty} onChange={(e) => up({ qty: e.target.value })} />}</Field>
      <Field label={mode === 'total' ? 'Prix total' : type === 'buy' ? 'Prix payé à l’unité' : 'Prix de vente à l’unité'} hint={price && type === 'buy' ? `Cote du moment : ${money(price)}` : undefined}>{(id) => <MoneyInput id={id} value={unknown ? '' : f.price} disabled={unknown} onChange={(v) => up({ price: v })} placeholder={unknown ? 'inconnu' : '0,00'} />}</Field>
    </div>
    {type === 'buy' && <label className="check"><input type="checkbox" checked={unknown} onChange={(e) => { setUnknown(e.target.checked); setError('') }} /><span>Prix inconnu<small className="muted">La carte compte dans la valeur de ton stock, pas dans ton gain.</small></span></label>}
    {qty > 1 && !unknown && <Segmented label="Le prix saisi est" value={mode} onChange={setMode} options={[['unit', 'Prix à l’unité'], ['total', 'Prix du lot']]} />}
    <div className="grid2">
      <Field label="Date">{(id) => <input id={id} type="date" max={today()} value={f.date} onChange={(e) => up({ date: e.target.value })} />}</Field>
      <Field label="Frais (port, commission)">{(id) => <MoneyInput id={id} value={unknown ? '' : f.fees} disabled={unknown} onChange={(v) => up({ fees: v })} placeholder="0,00" />}</Field>
    </div>
    <div className="grid2">
      {kind === 'card' && <Field label="État">{(id) => <select id={id} value={f.condition} onChange={(e) => up({ condition: e.target.value })}>{CONDITIONS.map(([v, l]) => <option key={v} value={v}>{v}, {l}</option>)}</select>}</Field>}
      <Field label="Langue">{(id) => <select id={id} value={f.lang} onChange={(e) => up({ lang: e.target.value })}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>
    </div>
    {type === 'buy' && !edit && !(asset && get('links', asset.id)) && <Field label="Lien Cardmarket (facultatif)" hint="Colle l’adresse de la page exacte pour la rouvrir en un clic.">{(id) => <input id={id} inputMode="url" autoCapitalize="none" autoComplete="off" placeholder="https://www.cardmarket.com/…" value={link} onChange={(e) => { setLink(e.target.value); setError('') }} />}</Field>}
    <Field label="Note (vendeur, rangement…)">{(id) => <input id={id} value={f.note} maxLength={200} onChange={(e) => up({ note: e.target.value })} />}</Field>
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row between"><span className="muted">{total != null && !unknown ? `Total ${money(total)}` : ''}</span><Button kind="primary" type="submit" busy={busy}>{edit ? 'Enregistrer' : type === 'buy' ? 'Ajouter au stock' : 'Enregistrer la vente'}</Button></div>
  </form>
}
