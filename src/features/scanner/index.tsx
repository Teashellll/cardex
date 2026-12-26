import { useCallback, useEffect, useRef, useState } from 'react'
import type { FeatureModule } from '../../app/module.ts'
import { candidatesFor, getCard, getSeries, knownTotal, matchByName, variantsOf, type CardRef, type Hit } from '../../data/catalog/index.ts'
import { addPurchases, refreshQuotes } from '../../data/actions.ts'
import { DEMO } from '../../data/env.ts'
import { today } from '../../core/dates.ts'
import { parseAmount, plural } from '../../core/format.ts'
import { toCardLike } from '../../shared/CardSheet.tsx'
import { openOpening } from '../../shared/OpeningForm.tsx'
import { CardSearch } from '../../shared/AddSheet.tsx'
import { cardNumber, VARIANTS } from '../../shared/labels.ts'
import { CardImage } from '../../ui/CardImage.tsx'
import { Button, closeSheet, Field, MoneyInput, openSheet, Section, toast } from '../../ui/kit.tsx'
import { Camera, ImageIcon, PackageOpen, ScanLine, Trash2, Zap, ZapOff } from '../../ui/icons.ts'
import { getWorker, readName, readNumber, stopWorker, type Rect, type Source } from './ocr.ts'
import type { ScanRead } from '../../core/scan.ts'
import type { Variant } from '../../core/types.ts'

interface Row { key: number; hits: Hit[]; pick: number; qty: number; price: string; /** Reconnue sans doute possible, ou confirmée. Sinon elle attend un coup d'œil. */ sure: boolean; variant?: Variant; variants: Variant[] }
let rowKey = 0
/** La pile survit à un changement d'onglet : on ne perd pas 20 scans par erreur. */
let saved: Row[] = []

const RATIO = 63 / 88
/** Plus grand cadre au format carte, centré, occupant 86 % de l'image. */
export function frameRect(w: number, h: number, fill = 0.86): Rect {
  const cw = Math.min(w * fill, h * fill * RATIO), ch = cw / RATIO
  return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch }
}

function Page() {
  const video = useRef<HTMLVideoElement>(null), file = useRef<HTMLInputElement>(null), alive = useRef(true), working = useRef(false), lastCard = useRef('')
  const [stream, setStream] = useState<MediaStream>(), [status, setStatus] = useState(''), [torch, setTorch] = useState(false), [rows, setRowsState] = useState<Row[]>(saved)
  const setRows = useCallback((f: (r: Row[]) => Row[]) => setRowsState((r) => (saved = f(r))), [])
  const patch = (key: number, p: Partial<Row>) => setRows((l) => l.map((r) => (r.key === key ? { ...r, ...p } : r)))

  useEffect(() => { alive.current = true; void getSeries(); return () => { alive.current = false; void stopWorker() } }, [])
  useEffect(() => { if (video.current && stream) { video.current.srcObject = stream; void video.current.play().catch(() => {}) } return () => stream?.getTracks().forEach((t) => t.stop()) }, [stream])

  const loadVariants = async (key: number, card: CardRef) => {
    const v = variantsOf(await getCard(card.id).catch(() => undefined))
    patch(key, { variants: v, variant: v[0] })
  }
  const add = useCallback((hits: Hit[], sure: boolean) => {
    const key = ++rowKey
    setRows((l) => [{ key, hits, pick: 0, qty: 1, price: '', sure, variants: [] }, ...l])
    navigator.vibrate?.(60)
    void loadVariants(key, hits[0].card)
  }, [setRows]) // eslint-disable-line react-hooks/exhaustive-deps

  const identify = useCallback(async (src: Source, rect: Rect, known?: ScanRead) => {
    const read = known ?? (await readNumber(src, rect, await knownTotal()))
    if (!read) return { read, hits: await matchByName(await readName(src, rect, () => false)), sure: false }
    const verdict = await candidatesFor(read)
    const { hits, sure } = verdict(await readName(src, rect, (names) => verdict(names).settled))
    return { read, hits, sure }
  }, [])

  // Lecture automatique : il faut lire deux fois de suite le même numéro pour valider une carte.
  useEffect(() => {
    if (!stream) return
    let on = true, prev = ''
    void (async () => {
      setStatus('Préparation de la lecture…')
      try { await getWorker() } catch { setStatus('Le moteur de lecture n’a pas pu être téléchargé. Vérifie ta connexion.'); return }
      setStatus('Place la carte dans le cadre, bien à plat.')
      while (on && alive.current) {
        const v = video.current
        if (v?.videoWidth && !working.current) {
          working.current = true
          try {
            const c = document.createElement('canvas')
            c.width = v.videoWidth; c.height = v.videoHeight
            c.getContext('2d')!.drawImage(v, 0, 0)
            const rect = frameRect(c.width, c.height), read = await readNumber(c, rect, await knownTotal()), id = read ? `${read.promo ?? `${read.number}/${read.total}`}` : ''
            if (!id) lastCard.current = prev === '' ? '' : lastCard.current // carte retirée : on peut rescanner la même
            else if (id === prev && id !== lastCard.current) {
              setStatus(`Numéro ${id} lu, identification…`)
              const { hits, sure } = await identify(c, rect, read)
              if (on && hits.length) { lastCard.current = id; add(hits, sure); setStatus(sure ? `${hits[0].card.name} ajoutée à la pile. Carte suivante.` : `${hits[0].card.name} ? À vérifier dans la pile. Carte suivante.`) }
              else setStatus('Numéro lu, mais aucune carte ne correspond. Réessaie avec plus de lumière.')
            }
            prev = id
          } catch { /* image illisible : on passe à la suivante */ }
          working.current = false
        }
        await new Promise((r) => setTimeout(r, 250))
      }
    })()
    return () => { on = false; working.current = false }
  }, [stream, add, identify])

  const openCamera = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } })
      setStream(s)
    } catch (e) { setStatus(e instanceof DOMException && e.name === 'NotAllowedError' ? 'Accès à la caméra refusé. Autorise-la dans les réglages du navigateur, ou prends une photo.' : 'Caméra introuvable sur cet appareil. Tu peux choisir une photo.') }
  }
  const toggleTorch = async () => {
    try { await stream!.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] }); setTorch(!torch) } catch { toast('Pas de lampe disponible sur cette caméra.') }
  }
  const photos = async (files: FileList) => {
    let found = 0
    for (const [i, f] of [...files].entries()) {
      setStatus(`Lecture de la photo ${i + 1} sur ${files.length}…`)
      try {
        const bmp = await createImageBitmap(f)
        // Photo recadrée sur la carte, ou carte au milieu d'une photo plus large.
        const tight = Math.abs(bmp.width / bmp.height - RATIO) < 0.06
        const tries = tight ? [frameRect(bmp.width, bmp.height, 1), frameRect(bmp.width, bmp.height)] : [frameRect(bmp.width, bmp.height), frameRect(bmp.width, bmp.height, 1), frameRect(bmp.width, bmp.height, 0.7)]
        let best: Hit[] = [], certain = false
        for (const r of tries) { const { read, hits, sure } = await identify(bmp, r); if (hits.length && (read || !best.length)) { best = hits; certain = sure } if (sure) break }
        if (best.length) { add(best, certain); found++ }
      } catch { /* fichier illisible */ }
    }
    setStatus(found === files.length ? `${plural(found, 'carte')} reconnue${found > 1 ? 's' : ''}.` : `${found} sur ${files.length} reconnue${found > 1 ? 's' : ''}. Pour les autres : photo bien droite, sans reflet, avec le bas de la carte net.`)
  }
  const fake = async () => {
    const sets = (await getSeries()).flatMap((s) => s.sets).filter((s) => ['sv08.5', 'sv10', 'me06', 'base1'].includes(s.id)), set = sets[Math.floor(Math.random() * sets.length)], c = set.cards[Math.floor(Math.random() * set.cards.length)]
    add([{ card: c, score: 1 }], true)
  }
  const saveAll = async () => {
    const bad = rows.find((r) => r.price && parseAmount(r.price) == null)
    if (bad) return toast('Un des prix n’est pas valide.')
    // Les cartes en doute restent dans la pile tant qu'elles ne sont pas confirmées.
    const list = saved.filter((r) => r.sure), doubt = saved.filter((r) => !r.sure)
    if (!list.length) return toast('Confirme d’abord les cartes à vérifier.')
    // La pile est vidée avant l'écriture : un second appui ne trouve plus rien à ajouter.
    setRows(() => doubt); saved = doubt; lastCard.current = ''
    await addPurchases(list.map((r) => ({ card: r.hits[r.pick].card, variant: r.variant ?? 'normal', qty: r.qty, unitPrice: parseAmount(r.price), date: today(), condition: 'NM', lang: 'FR' })))
    toast(`${plural(list.length, 'carte ajoutée', 'cartes ajoutées')} au stock.${doubt.length ? ` Il en reste ${doubt.length} à vérifier.` : ''}`)
    void refreshQuotes()
  }
  /** La pile vient d'un booster ou d'un display : elle part dans une ouverture, sans prix à saisir. */
  const toOpening = () => {
    const list = saved.filter((r) => r.sure)
    if (!list.length) return toast('Confirme d’abord les cartes à vérifier.')
    const keys = new Set(list.map((r) => r.key))
    openOpening({ scanned: list.map((r) => ({ card: r.hits[r.pick].card, variant: r.variant ?? 'normal', qty: r.qty })), onSaved: () => { setRows((l) => l.filter((r) => !keys.has(r.key))); lastCard.current = '' } })
  }
  const noPrice = rows.filter((r) => !r.price).length, unsure = rows.filter((r) => !r.sure).length
  return <div className="page">
    <header className="pagehead"><div><h1>Scanner</h1><p className="muted">Le scanner lit le numéro en bas de la carte et le nom en haut. Vérifie l’illustration avant d’ajouter.</p></div></header>
    <div className="scan">
      <div className="viewer">
        {stream ? <><video ref={video} playsInline muted /><div className="mask"><i /></div></> : <div className="viewer-off"><ScanLine size={44} aria-hidden />{DEMO ? <><p>La caméra est désactivée dans la démonstration.</p><Button kind="primary" onClick={() => void fake()}>Simuler un scan</Button></> : <Button kind="primary" icon={Camera} onClick={() => void openCamera()}>Ouvrir la caméra</Button>}</div>}
      </div>
      <p className="scanstatus" role="status">{status}</p>
      {!DEMO && <div className="row wrap center">{stream && <><Button icon={torch ? ZapOff : Zap} onClick={() => void toggleTorch()}>{torch ? 'Éteindre la lampe' : 'Lampe'}</Button><Button onClick={() => { setStream(undefined); setTorch(false); setStatus('') }}>Fermer la caméra</Button></>}<Button icon={ImageIcon} onClick={() => file.current?.click()}>Choisir des photos</Button></div>}
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const f = e.target.files; if (f?.length) void photos(f).finally(() => { e.target.value = '' }) }} />
    </div>
    {rows.length > 0 && <Section title={`Pile de scan : ${plural(rows.length, 'carte')}`} action={<div className="row wrap"><Button icon={PackageOpen} onClick={toOpening}>Viennent d’un produit ouvert</Button><Button kind="primary" onClick={() => void saveAll()}>Tout ajouter au stock</Button></div>}>
      {unsure > 0 && <p className="warn">{plural(unsure, 'carte')} à vérifier : compare l’image avec ta carte. Elle{unsure > 1 ? 's' : ''} ne ser{unsure > 1 ? 'ont' : 'a'} pas ajoutée{unsure > 1 ? 's' : ''} avant ta confirmation.</p>}
      {noPrice > 0 && <p className="muted">{plural(noPrice, 'carte')} sans prix : enregistrée{noPrice > 1 ? 's' : ''} avec un prix inconnu, hors du calcul du gain. Tape 0 pour une carte reçue ou sortie d’un booster.</p>}
      <ul className="scanrows">{rows.map((r) => { const c = r.hits[r.pick].card; return <li key={r.key}>
        <CardImage card={toCardLike(c)} />
        <div className="stack"><div><b>{c.name}</b><small>{!r.sure && <em className="doubt">à vérifier</em>}{c.set.name} {cardNumber({ localId: c.localId, setOfficial: c.set.official })}</small></div>
          {r.hits.length > 1 && <div className="alts" role="group" aria-label="Autres possibilités">{r.hits.slice(0, 6).map((h, i) => <button type="button" key={h.card.id} aria-pressed={i === r.pick} title={`${h.card.name}, ${h.card.set.name}`} aria-label={`${h.card.name}, ${h.card.set.name}`} onClick={() => { patch(r.key, { pick: i, sure: true }); void loadVariants(r.key, h.card) }}><CardImage card={toCardLike(h.card)} /></button>)}</div>}
          <div className="scanfields">
            <Field label="Prix payé">{(id) => <MoneyInput id={id} value={r.price} onChange={(price) => patch(r.key, { price })} placeholder="inconnu" />}</Field>
            <Field label="Qté">{(id) => <input id={id} type="number" min={1} value={r.qty} onChange={(e) => patch(r.key, { qty: Math.max(1, Math.floor(Number(e.target.value)) || 1) })} />}</Field>
            {r.variants.length > 1 && <Field label="Version">{(id) => <select id={id} value={r.variant} onChange={(e) => patch(r.key, { variant: e.target.value as Variant })}>{r.variants.map((v) => <option key={v} value={v}>{VARIANTS[v]}</option>)}</select>}</Field>}
          </div>
          <div className="row wrap">{!r.sure && <Button kind="primary" onClick={() => patch(r.key, { sure: true })}>C’est bien elle</Button>}<Button onClick={() => openSheet('Corriger la carte', <CardSearch initial={c.name} onPick={(card) => { patch(r.key, { hits: [{ card, score: 1 }], pick: 0, sure: true }); void loadVariants(r.key, card); closeSheet() }} />, { wide: true })}>Ce n’est pas elle</Button><Button kind="ghost" icon={Trash2} aria-label="Retirer de la pile" onClick={() => setRows((l) => l.filter((x) => x.key !== r.key))} /></div>
        </div></li> })}</ul>
    </Section>}
  </div>
}
export default { id: 'scanner', label: 'Scanner', icon: ScanLine, order: 45, nav: 'more', Page } satisfies FeatureModule
