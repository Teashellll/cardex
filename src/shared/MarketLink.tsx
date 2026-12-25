import { useState } from 'react'
import { useRecord, useTable } from '../data/db.ts'
import { setMarketLink } from '../data/actions.ts'
import { getCard } from '../data/catalog/index.ts'
import { DEMO } from '../data/env.ts'
import { assetCondition, assetLang } from '../core/langprice.ts'
import { Button, toast } from '../ui/kit.tsx'
import { Check, ExternalLink, Pencil, Trash2 } from '../ui/icons.ts'
import { useAsync, useQuote } from './hooks.ts'
import { cleanMarketLink, langName, marketUrl } from './labels.ts'
import type { Asset } from '../core/types.ts'

/** Accès à la page Cardmarket : le lien exact collé par la personne, sinon une recherche en attendant. */
export function MarketLink({ asset: a }: { asset: Asset }) {
  const asset = useRecord('assets', a.id) ?? a, quote = useQuote(a.id), link = useRecord('links', a.id), txs = useTable('transactions')
  const [open, setOpen] = useState(false), [v, setV] = useState(''), [bad, setBad] = useState(false)
  const saved = link?.url, lang = assetLang(a.id, txs), condition = assetCondition(a.id, txs)
  // Les cotes notées à la main avant cette version n'ont pas gardé l'identifiant du produit : on le retrouve.
  const found = useAsync(async () => (!DEMO && !saved && !quote?.productId && asset.cardId ? (await getCard(asset.cardId)).pricing?.cardmarket?.idProduct : undefined), [saved, quote?.productId, asset.cardId]).data
  const productId = quote?.productId ?? (typeof found === 'number' ? found : undefined)
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    const link = cleanMarketLink(v)
    if (!link) return setBad(true)
    void setMarketLink(a.id, link)
    setV(''); setOpen(false)
    toast('Lien enregistré.')
  }
  return <div className="mlink">
    <a className={saved ? 'btn btn-primary' : 'btn'} href={marketUrl({ ...asset, marketLink: saved }, { productId, lang, condition })} target="_blank" rel="noreferrer">{saved ? `Ouvrir la fiche : ${langName(lang)}${asset.kind === 'card' ? `, ${condition}` : ''}` : 'Chercher sur Cardmarket'} <ExternalLink size={16} aria-hidden /></a>
    {saved && !open && <div className="row"><Button kind="ghost" icon={Pencil} onClick={() => { setOpen(true); setV(saved) }}>Modifier le lien</Button><Button kind="ghost" icon={Trash2} aria-label="Retirer le lien" onClick={() => { void setMarketLink(a.id); toast('Lien retiré.', { label: 'Annuler', run: () => void setMarketLink(a.id, saved) }) }} /></div>}
    {(!saved || open) && <form onSubmit={save}>
      <input aria-label={`Lien Cardmarket de ${asset.name}`} aria-invalid={bad} inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="Coller le lien exact" value={v} onChange={(e) => { setV(e.target.value); setBad(false) }} />
      <Button type="submit" icon={Check} disabled={!v.trim()} aria-label="Enregistrer le lien" />
    </form>}
    {bad && <p className="error" role="alert">Ce lien n’est pas celui d’une fiche. Ouvre la page de la carte elle-même sur Cardmarket, puis copie son adresse.</p>}
  </div>
}
