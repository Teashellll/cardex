import { useEffect, useRef, useState } from 'react'
import { absorb, dump, listCopies, readCopy, saveCopy, useTable, type Copy } from '../data/db.ts'
import { applyRestore } from '../data/actions.ts'
import { syncConfigured, syncNow, syncState } from '../data/sync/index.ts'
import { DEMO } from '../data/env.ts'
import { problems, readDump } from '../core/schema.ts'
import { restorePlan } from '../core/restore.ts'
import { today } from '../core/dates.ts'
import { plural } from '../core/format.ts'
import type { Dump } from '../core/types.ts'
import { Button, closeSheet, openSheet, toast } from '../ui/kit.tsx'
import { Download, Upload } from '../ui/icons.ts'
import { saveFile } from './files.ts'

const when = (at: number) => new Date(at).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })

/** Montre ce qui va changer avant de toucher à quoi que ce soit. */
function RestoreSheet({ backup, title }: { backup: Dump; title: string }) {
  const [plan] = useState(() => restorePlan(dump(), backup, Date.now())), [busy, setBusy] = useState(false)
  const moves = backup.transactions.filter((t) => !t.deleted).length, nothing = !Object.keys(plan.writes).length
  const run = async (reason: 'avant restauration' | 'avant import', work: () => Promise<void>, done: string) => {
    if (busy) return
    setBusy(true)
    // Sans copie de l'état actuel, pas de retour possible : on s'arrête là.
    if (!(await saveCopy(reason))) { setBusy(false); return toast('Impossible de garder une copie de l’état actuel. Rien n’a été modifié.') }
    await work()
    void syncNow()
    closeSheet()
    toast(done)
  }
  return <div className="stack">
    <p>{title} : {plural(moves, 'mouvement')}.</p>
    <h3>Revenir exactement à cette sauvegarde</h3>
    {nothing ? <p className="muted">Ton stock est déjà identique.</p> : <ul className="plan">
      <li><b>{plan.back}</b> {plan.back > 1 ? 'mouvements reviennent' : 'mouvement revient'}</li><li><b>{plan.gone}</b> {plan.gone > 1 ? 'mouvements disparaissent' : 'mouvement disparaît'}</li><li><b>{plan.changed}</b> {plan.changed > 1 ? 'mouvements reprennent leur ancienne valeur' : 'mouvement reprend son ancienne valeur'}</li></ul>}
    <p className="muted">Tes autres appareils suivront. L’état actuel est gardé dans les copies automatiques, pour pouvoir revenir en arrière.</p>
    <div className="row end"><Button kind="danger" busy={busy} disabled={nothing} onClick={() => void run('avant restauration', () => applyRestore(backup), 'Sauvegarde restaurée.')}>Restaurer</Button></div>
    <h3>Ou seulement compléter</h3>
    <p className="muted">Ajoute ce qui manque ici. Ce que tu as supprimé depuis reste supprimé.</p>
    <div className="row end"><Button busy={busy} onClick={() => void run('avant import', () => absorb(backup), 'Stock complété.')}>Compléter mon stock</Button></div>
  </div>
}

async function open(raw: unknown, title: string) {
  let backup: Dump
  try { backup = readDump(raw) } catch (e) { return toast(e instanceof Error ? e.message : 'Fichier illisible.') }
  const bad = problems(backup)
  if (bad.length) return toast(`Import refusé : ${bad.join(', ')}. Rien n’a été modifié.`)
  // Récupère d'abord l'autre appareil : la comparaison porte alors sur l'ensemble du stock.
  if (syncConfigured()) { await Promise.race([syncNow(), new Promise((r) => setTimeout(r, 8000))]); if (syncState().status === 'error') toast('Synchronisation en panne : la restauration ne portera que sur cet appareil pour l’instant.') }
  openSheet('Restaurer', <RestoreSheet backup={backup} title={title} />)
}

export function BackupPanel() {
  const file = useRef<HTMLInputElement>(null), txs = useTable('transactions'), [copies, setCopies] = useState<Copy[]>([])
  useEffect(() => { void listCopies().then(setCopies) }, [txs])
  if (DEMO) return <p className="muted">Désactivée dans la démonstration.</p>
  return <div className="stack"><p className="muted">{plural(txs.length, 'mouvement')} sur cet appareil. Garde de temps en temps un fichier ailleurs que sur ce téléphone ou cet ordinateur.</p>
    <div className="row wrap"><Button icon={Download} onClick={() => saveFile(`cardex-${today()}.json`, JSON.stringify(dump()), 'application/json')}>Télécharger une sauvegarde</Button><Button icon={Upload} onClick={() => file.current?.click()}>Ouvrir une sauvegarde</Button></div>
    <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
      const f = e.target.files?.[0]
      e.target.value = ''
      if (!f) return
      let raw: unknown
      try { raw = JSON.parse(await f.text()) } catch { return toast('Ce fichier n’est pas une sauvegarde Cardex.') }
      await open(raw, f.name)
    }} />
    {copies.length > 0 && <details><summary>Copies automatiques sur cet appareil ({copies.length})</summary><ul className="lots">{copies.map((c) => <li key={c.key}><div><b>{when(c.at)}</b><small>{plural(c.count, 'mouvement')}{c.reason === 'jour' ? '' : `, ${c.reason}`}</small></div><Button onClick={() => void readCopy(c.key).then((d) => open(d, `Copie du ${when(c.at)}`))}>Ouvrir</Button></li>)}</ul></details>}
  </div>
}
