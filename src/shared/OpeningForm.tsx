import { useEffect, useMemo, useRef, useState } from 'react'
import { all, get } from '../data/db.ts'
import { allMoves, cardAssetId, createItem, getBasis, openingRefusal, quoteOf, saveOpening, type OpeningDraft, type PulledLine } from '../data/actions.ts'
import { getCard, getSealed, guessSet, variantsOf, type CardRef } from '../data/catalog/index.ts'
import { today } from '../core/dates.ts'
import { longDate, money, parseAmount, plural, signedMoney } from '../core/format.ts'
import { rankProducts, typeFromName } from '../core/items.ts'
import { isFree, ledger } from '../core/portfolio.ts'
import { cardQuote } from '../core/quotes.ts'
import type { Opening, Variant } from '../core/types.ts'
import { Button, closeSheet, Field, MoneyInput, openSheet, toast } from '../ui/kit.tsx'
import { Package, Plus, Trash2 } from '../ui/icons.ts'
import { CardImage } from '../ui/CardImage.tsx'
import { CardSearch } from './AddSheet.tsx'
import { toCardLike } from './CardSheet.tsx'
import { useAsync, usePositions } from './hooks.ts'
import { assetSubtitle, cardNumber, VARIANTS } from './labels.ts'

/** Une ligne en cours de saisie. `value` est un texte : la personne peut le corriger. */
interface Line { key: number; assetId: string; card?: CardRef; variant?: Variant; variants?: Variant[]; qty: number; value: string; condition?: string; lang?: string; replaces?: string }
export interface ScannedCard { card: CardRef; variant: Variant; qty: number }
let lineKey = 0
const asText = (n?: number) => (n == null ? '' : String(Math.round(n * 100) / 100).replace('.', ','))
const nameOf = (l: Line) => l.card?.name ?? get('assets', l.assetId)?.name ?? 'Fiche supprimée'
const detailOf = (l: Line) => { const a = get('assets', l.assetId); return l.card ? `${l.card.set.name}, ${cardNumber({ localId: l.card.localId, setOfficial: l.card.set.official })}` : a ? assetSubtitle(a) : '' }

/** Ajoute des boosters sortis d'un display : ils entrent en stock et s'ouvrent plus tard. */
function InnerItem({ from, onAdd }: { from: string; onAdd: (assetId: string, qty: number, value?: number) => void }) {
  const [name, setName] = useState(`Booster ${from.replace(/^(display|etb|coffret|tripack|blister)\s*/i, '').replace(/\(.*\)/, '').trim()}`), [qty, setQty] = useState('36'), [pick, setPick] = useState<number>()
  const sealed = useAsync(async () => getSealed(), []).data, set = useAsync(() => guessSet(name), [name]).data
  const hits = useMemo(() => (sealed && name.length > 2 ? rankProducts(sealed.products, (p) => p[1], name, set).slice(0, 5) : []), [sealed, name, set])
  const n = Number(qty), chosen = hits.find((h) => h[0] === pick)
  return <form className="stack" onSubmit={async (e) => {
    e.preventDefault()
    if (!Number.isInteger(n) || n < 1 || name.trim().length < 2) return toast('Indique un nom et une quantité.')
    const a = await createItem(name.trim(), typeFromName(name) ?? 'Booster', chosen?.[0])
    onAdd(a.id, n, chosen?.[3] ?? quoteOf(a.id)?.price)
    closeSheet()
  }}>
    <Field label="Nom de l’item">{(id) => <input id={id} value={name} autoComplete="off" onChange={(e) => { setName(e.target.value); setPick(undefined) }} />}</Field>
    <Field label="Nombre">{(id) => <input id={id} type="number" min={1} inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />}</Field>
    {hits.length > 0 && <><p className="muted">Choisis le bon produit pour suivre sa cote (facultatif) :</p><ul className="picks">{hits.map((p) => <li key={p[0]}><button type="button" aria-pressed={p[0] === pick} onClick={() => setPick(p[0] === pick ? undefined : p[0])}><span>{p[1]}</span><b>{money(p[3])}</b></button></li>)}</ul></>}
    <div className="row end"><Button kind="primary" type="submit">Ajouter à l’ouverture</Button></div>
  </form>
}

function OpeningForm({ edit, assetId, scanned, onSaved }: { edit?: Opening; assetId?: string; scanned?: ScannedCard[]; onSaved?: () => void }) {
  const { held } = usePositions()
  const [source, setSource] = useState(edit?.assetId ?? assetId ?? ''), [qty, setQty] = useState(String(edit?.qty ?? 1)), [date, setDate] = useState(edit?.date ?? today()), [note, setNote] = useState(edit?.note ?? '')
  const [lines, setLines] = useState<Line[]>(() => (edit?.contents ?? []).map((c) => ({ key: ++lineKey, assetId: c.assetId, qty: c.qty, value: asText(c.value), condition: c.condition, lang: c.lang })))
  const [error, setError] = useState(''), sending = useRef(false), [busy, setBusy] = useState(false)
  const patch = (key: number, p: Partial<Line>) => { setLines((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x))); setError('') }

  /** Propose la cote du jour ; une valeur déjà saisie n'est jamais remplacée. */
  const price = async (key: number, l: Pick<Line, 'assetId' | 'card' | 'variant'>) => {
    let v = quoteOf(l.assetId)?.price
    if (l.card) {
      const raw = await getCard(l.card.id).catch(() => undefined), variants = variantsOf(raw)
      v ??= raw && cardQuote(raw, l.variant ?? 'normal', getBasis())?.price
      setLines((x) => x.map((y) => (y.key === key ? { ...y, variants } : y)))
    }
    if (v != null) setLines((x) => x.map((y) => (y.key === key && !y.value ? { ...y, value: asText(v) } : y)))
  }
  const addCard = async (card: CardRef, variant?: Variant, n = 1) => {
    const v = variant ?? variantsOf(await getCard(card.id).catch(() => undefined))[0], line: Line = { key: ++lineKey, assetId: cardAssetId(card.id, v), card, variant: v, qty: n, value: '', condition: 'NM', lang: 'FR' }
    setLines((l) => [...l, line]); setError('')
    void price(line.key, line)
  }
  useEffect(() => { for (const s of scanned ?? []) void addCard(s.card, s.variant, s.qty) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const items = held.filter((p) => p.asset.kind === 'item'), n = Number(qty)
  // Ce que coûte la quantité ouverte, sans compter cette ouverture elle-même quand on la modifie.
  const cost = useMemo(() => {
    if (!source || !Number.isInteger(n) || n < 1) return undefined
    const last = ledger(allMoves().filter((m) => m.assetId === source && m.date <= date && !(edit && m.openingId === edit.id))).at(-1)
    return last && last.qty >= n ? { value: (last.cost * n) / last.qty, unknown: last.unknown > 0 } : undefined
  }, [source, n, date, edit])
  // Cartes déjà saisies à 0 € ou à un prix inconnu : souvent sorties d'un produit ouvert avant cette fonction.
  const loose = useMemo(() => all('transactions').filter((t) => t.type === 'buy' && (isFree(t) || t.priceUnknown) && t.assetId !== source && get('assets', t.assetId)?.kind === 'card').sort((a, b) => b.date.localeCompare(a.date)), [source])
  const taken = new Set(lines.map((l) => l.replaces)), value = lines.reduce((s, l) => s + (parseAmount(l.value) ?? 0) * l.qty, 0)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!source) return setError('Choisis le produit que tu as ouvert.')
    if (!Number.isInteger(n) || n < 1) return setError('La quantité doit être un nombre entier, au moins 1.')
    if (!date || date > today()) return setError('La date ne peut pas être dans le futur.')
    if (lines.some((l) => l.assetId === source)) return setError('Un produit ne peut pas se contenir lui-même.')
    if (lines.some((l) => l.value.trim() && parseAmount(l.value) == null)) return setError('Une des valeurs n’est pas un montant, par exemple 12,50.')
    const draft: OpeningDraft = {
      id: edit?.id, assetId: source, qty: n, date, note: note.trim() || undefined, replaces: lines.flatMap((l) => l.replaces ?? []),
      lines: lines.map((l): PulledLine => ({ assetId: l.assetId, card: l.card, variant: l.variant, qty: l.qty, value: parseAmount(l.value), condition: l.condition, lang: l.lang })),
    }
    const no = openingRefusal(draft)
    if (no) return setError(no)
    if (sending.current) return // double appui
    sending.current = true; setBusy(true)
    await saveOpening(draft)
    toast(edit ? 'Ouverture modifiée.' : `Ouverture enregistrée${lines.length ? ` : ${plural(lines.reduce((s, l) => s + l.qty, 0), 'pièce ajoutée', 'pièces ajoutées')} au stock` : ''}.`)
    closeSheet(); onSaved?.()
  }

  const name = get('assets', source)?.name ?? ''
  return <form className="stack" onSubmit={submit} noValidate>
    <Field label="Produit ouvert">{(id) => <select id={id} value={source} disabled={!!edit} onChange={(e) => { setSource(e.target.value); setError('') }}><option value="">Choisir…</option>
      {source && !items.some((p) => p.asset.id === source) && <option value={source}>{name}</option>}{items.map((p) => <option key={p.asset.id} value={p.asset.id}>{p.asset.name} ({p.qty} en stock)</option>)}</select>}</Field>
    {!items.length && !source && <p className="muted">Aucun item scellé en stock. Ajoute d’abord l’achat du produit, avec le bouton +.</p>}
    <div className="grid2">
      <Field label="Quantité ouverte">{(id) => <input id={id} type="number" min={1} step={1} inputMode="numeric" value={qty} onChange={(e) => { setQty(e.target.value); setError('') }} />}</Field>
      <Field label="Date">{(id) => <input id={id} type="date" max={today()} value={date} onChange={(e) => { setDate(e.target.value); setError('') }} />}</Field>
    </div>
    <h3>Ce que tu en as sorti</h3>
    <p className="muted">Note seulement ce que tu gardes. Le coût du produit est réparti selon la valeur de chaque carte.</p>
    {lines.length > 0 && <ul className="pulled">{lines.map((l) => <li key={l.key}>
      <CardImage card={l.card ? toCardLike(l.card) : get('assets', l.assetId) ?? { name: '?' }} />
      <div className="stack"><div><b>{nameOf(l)}</b><small>{detailOf(l)}</small></div>
        <div className="scanfields"><Field label="Valeur unitaire">{(id) => <MoneyInput id={id} value={l.value} placeholder="inconnue" onChange={(v) => patch(l.key, { value: v })} />}</Field>
          <Field label="Qté">{(id) => <input id={id} type="number" min={1} value={l.qty} onChange={(e) => patch(l.key, { qty: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />}</Field>
          {l.card && (l.variants?.length ?? 0) > 1 && <Field label="Version">{(id) => <select id={id} value={l.variant} onChange={(e) => { const variant = e.target.value as Variant, next = { assetId: cardAssetId(l.card!.id, variant), variant, value: '' }; patch(l.key, next); void price(l.key, { ...l, ...next }) }}>{l.variants!.map((v) => <option key={v} value={v}>{VARIANTS[v]}</option>)}</select>}</Field>}</div></div>
      <Button kind="ghost" icon={Trash2} aria-label={`Retirer ${nameOf(l)}`} onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} /></li>)}</ul>}
    <div className="row wrap"><Button icon={Plus} onClick={() => openSheet('Carte obtenue', <CardSearch onPick={(c) => { closeSheet(); void addCard(c) }} />, { wide: true })}>Ajouter une carte</Button>
      <Button icon={Package} onClick={() => openSheet('Boosters obtenus', <InnerItem from={name} onAdd={(id, q, v) => setLines((l) => [...l, { key: ++lineKey, assetId: id, qty: q, value: asText(v) }])} />)}>Ajouter des boosters</Button></div>
    {loose.length > 0 && <details><summary>Cartes déjà ajoutées à 0 € ou sans prix ({loose.length})</summary><p className="muted">Coche celles qui viennent de ce produit : leur ajout à 0 € est remplacé par cette ouverture, sans doublon.</p>
      <ul className="rules loose">{loose.map((t) => { const a = get('assets', t.assetId)!; return <li key={t.id}><label className="check"><input type="checkbox" checked={taken.has(t.id)} onChange={(e) => setLines((l) => e.target.checked ? [...l, { key: ++lineKey, assetId: t.assetId, qty: t.qty, value: asText(quoteOf(t.assetId)?.price), condition: t.condition, lang: t.lang, replaces: t.id }] : l.filter((x) => x.replaces !== t.id))} /><span>{t.qty > 1 ? `${t.qty} × ` : ''}{a.name}<small>{assetSubtitle(a)}, {longDate(t.date)}</small></span></label></li> })}</ul></details>}
    <Field label="Note (facultatif)">{(id) => <input id={id} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />}</Field>
    {cost && <dl className="facts strong"><div><dt>Coût</dt><dd>{cost.unknown ? 'inconnu' : money(cost.value)}</dd></div><div><dt>Valeur sortie</dt><dd>{money(value)}</dd></div>{!cost.unknown && <div><dt>Résultat estimé</dt><dd>{signedMoney(value - cost.value)}</dd></div>}</dl>}
    {!lines.length && source && <p className="muted">Sans rien noter, le coût du produit devient une perte. Tu pourras compléter plus tard.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row end"><Button kind="primary" type="submit" busy={busy}>{edit ? 'Enregistrer' : 'Enregistrer l’ouverture'}</Button></div>
  </form>
}
export const openOpening = (o: { edit?: Opening; assetId?: string; scanned?: ScannedCard[]; onSaved?: () => void } = {}) => openSheet(o.edit ? 'Modifier l’ouverture' : 'Ouvrir un produit', <OpeningForm {...o} />, { wide: true })
