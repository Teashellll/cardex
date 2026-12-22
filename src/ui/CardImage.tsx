import { useEffect, useState } from 'react'
import { imageUrls } from '../data/catalog/index.ts'
import { useRecord } from '../data/db.ts'
import { ItemArt } from './ItemArt.tsx'

const HUE: Record<string, string> = { g: '#4c9a4e', r: '#d9532c', w: '#2f7fc4', l: '#d9a514', p: '#9250a8', f: '#a8623a', d: '#3f4358', m: '#7d8c99', n: '#8d7a2c', y: '#cf5f92', c: '#8f8a80', t: '#5b6f86' }

export interface CardLike { id?: string; itemType?: string; name: string; localId?: string; setId?: string; serieId?: string; setOfficial?: number; type?: string; kind?: string }

/** Image d'une fiche : photo choisie, puis illustration française, puis anglaise, puis dessin neutre. */
export function CardImage({ card, quality = 'low', dim, photo }: { card: CardLike; quality?: 'low' | 'high'; dim?: boolean; photo?: string }) {
  const saved = useRecord('photos', card.id ?? '')?.src, own = photo ?? saved
  const urls = [...(own ? [own] : []), ...imageUrls(card, quality)]
  const [i, setI] = useState(0)
  useEffect(() => setI(0), [card.setId, card.localId, quality, own])
  if (i < urls.length) return <img className={'cardimg' + (dim ? ' dim' : '') + (own && i === 0 ? ' photo' : '')} src={urls[i]} alt={card.name} loading="lazy" decoding="async" onError={() => setI(i + 1)} />
  if (card.kind === 'item') return <ItemArt name={card.name} type={card.itemType} />
  let h = 7
  for (const c of card.name + card.localId) h = (h * 31 + c.charCodeAt(0)) % 997
  const a = h % 40, b = 20 + (h % 23)
  return <svg className={'cardimg' + (dim ? ' dim' : '')} viewBox="0 0 63 88" role="img" aria-label={card.name}>
    <rect width="63" height="88" rx="3" fill={HUE[card.type ?? 't'] ?? HUE.t} />
    <rect x="3" y="3" width="57" height="82" rx="2" fill="#fff" opacity=".14" />
    <g fill="#fff"><circle cx={10 + a} cy="34" r={b / 1.6} opacity=".16" /><path d={`M3 ${40 + a / 4}L${b + 16} ${18 + a / 3}L60 ${38 + a / 5}V56H3Z`} opacity=".2" /><path d={`M3 ${50 - a / 6}L${60 - b} ${36 + a / 6}L60 52V56H3Z`} opacity=".22" /></g>
    <text x="6" y="12" fontSize="5.2" fontWeight="700" fill="#fff" textLength={card.name.length > 17 ? 51 : undefined} lengthAdjust="spacingAndGlyphs">{card.name}</text>
    <text x="6" y="81" fontSize="4.6" fill="#fff" opacity=".9">{card.localId}{card.setOfficial ? `/${card.setOfficial}` : ''}</text>
  </svg>
}
