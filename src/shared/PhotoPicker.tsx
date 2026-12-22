import { useEffect, useRef, useState } from 'react'
import { getProductPhotos, guessSet } from '../data/catalog/index.ts'
import { setPhotoOf } from '../data/actions.ts'
import { get } from '../data/db.ts'
import { DEMO } from '../data/env.ts'
import { rankProducts } from '../core/items.ts'
import { Button, closeSheet, Field, openSheet, toast } from '../ui/kit.tsx'
import { Camera, Trash2 } from '../ui/icons.ts'
import { CardImage, type CardLike } from '../ui/CardImage.tsx'
import { useAsync } from './hooks.ts'
import type { Asset } from '../core/types.ts'

/** Réduit une photo pour qu'elle reste légère à synchroniser (environ 40 Ko). */
export async function shrink(file: Blob, max = 520): Promise<string> {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.82)
}

/** Choix d'une image : photo de produit proposée, photo prise ou choisie, ou lien. */
export function PhotoPicker({ card, query, value, onChange, auto }: { card: CardLike; query?: string; value?: string; onChange: (src?: string) => void; auto?: boolean }) {
  const file = useRef<HTMLInputElement>(null), touched = useRef(false), [url, setUrl] = useState('')
  const sugg = useAsync(async () => (query ? rankProducts(await getProductPhotos(), (r) => r[0], query, await guessSet(query)).slice(0, 10) : []), [query]).data ?? []
  const first = sugg[0]?.[1]
  // La meilleure photo est présélectionnée, bien visible, tant que la personne n'a rien choisi.
  useEffect(() => { if (auto && first && !touched.current) onChange(first) }, [first]) // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (s?: string) => { touched.current = true; onChange(s) }
  return <div className="photopick">
    <CardImage card={card} photo={value} />
    <div className="stack">
      {sugg.length > 0 && <div className="sugg" role="group" aria-label="Photos proposées">{sugg.map((s) => <button type="button" key={s[1]} title={s[0]} aria-label={s[0]} aria-pressed={value === s[1]} onClick={() => choose(s[1])}><CardImage card={{ name: s[0] }} photo={s[1]} /></button>)}</div>}
      <div className="row wrap"><Button icon={Camera} onClick={() => file.current?.click()}>Prendre ou choisir une photo</Button>{value && <Button kind="ghost" icon={Trash2} aria-label="Retirer la photo" onClick={() => choose(undefined)} />}</div>
      {!DEMO && <Field label="Ou coller l’adresse d’une image">{(id) => <input id={id} type="url" inputMode="url" placeholder="https://…" value={url} onChange={(e) => { setUrl(e.target.value); if (/^https:\/\/\S+\.\S+/.test(e.target.value)) choose(e.target.value.trim()) }} />}</Field>}
      <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { choose(await shrink(f)) } catch { toast('Cette image est illisible.') } }} />
    </div>
  </div>
}

function PhotoSheet({ asset }: { asset: Asset }) {
  const [src, setSrc] = useState(get('photos', asset.id)?.src)
  return <div className="stack"><PhotoPicker card={{ ...asset, id: undefined }} query={asset.kind === 'item' ? `${asset.itemType} ${asset.name}` : undefined} value={src} onChange={setSrc} />
    <div className="row end"><Button kind="primary" onClick={() => { void setPhotoOf(asset.id, src); toast(src ? 'Photo enregistrée.' : 'Image d’origine rétablie.'); closeSheet() }}>Enregistrer la photo</Button></div></div>
}
export const openPhoto = (asset: Asset) => openSheet('Photo', <PhotoSheet asset={asset} />)
