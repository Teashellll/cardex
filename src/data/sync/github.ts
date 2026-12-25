import { mergeDumps } from '../../core/merge.ts'
import { NotCardexError, readDump } from '../../core/schema.ts'
import type { Dump } from '../../core/types.ts'
import type { RemoteStore } from './index.ts'

export class ConflictError extends Error {}
/** Panne passagère (réseau, GitHub surchargé) : réessayer a un sens. */
export class RetryError extends Error {}

const FILE = 'cardex-v2.json'
/**
 * Fichier du format 1. On le lit mais on ne l'écrit jamais : les anciennes versions de l'app y supprimaient ce qu'elles ne
 * connaissaient pas. Un appareil pas encore à jour continue de s'en servir, et ses changements sont repris ici.
 */
const LEGACY = 'cardex.json'

const toBase64 = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/** Range les données dans un dépôt GitHub PRIVÉ : gratuit, et chaque version reste récupérable. */
export function githubStore(repo: string, token: string): RemoteStore {
  const call = async (path: string, init: RequestInit = {}, accept = 'application/vnd.github+json', seconds = 20) => {
    // Une clé mal copiée peut contenir un caractère interdit : le navigateur refuserait l'envoi sans le dire.
    if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('La clé contient un caractère ou un espace en trop. Recopie-la depuis GitHub.')
    // Pas de « / » final : GitHub refuse alors les appels venant d'un navigateur.
    const url = `https://api.github.com/repos/${repo}${path && '/' + path}`
    let r: Response
    try {
      r = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(seconds * 1000), headers: { Accept: accept, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } })
    } catch { throw new RetryError('GitHub est injoignable.') }
    if (r.status === 401) throw new Error('Clé GitHub refusée ou expirée.')
    if (r.status === 429 || r.status >= 500 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0')) throw new RetryError('GitHub demande de patienter.')
    if (r.status === 403) throw new Error("La clé GitHub n'a pas le droit d'écrire dans ce dépôt.")
    return r
  }
  const read = async (sha: string) => {
    const blob = await call(`git/blobs/${sha}`, {}, 'application/vnd.github.raw+json', 60)
    if (!blob.ok) throw new RetryError(`GitHub a répondu ${blob.status}.`)
    try { return JSON.parse(await blob.text()) as unknown } catch { throw new NotCardexError('Le fichier partagé est illisible. Rien n’a été modifié.') }
  }
  let legacy: string | undefined // version de l'ancien fichier déjà reprise
  return {
    async pull() {
      const list = await call('contents')
      if (list.status === 404) {
        // Dépôt vide ou introuvable : on distingue les deux.
        if (!(await call('')).ok) throw new Error('Dépôt introuvable. Vérifie son nom et les droits de la clé.')
        return {}
      }
      if (!list.ok) throw new RetryError(`GitHub a répondu ${list.status}.`)
      const files = (await list.json()) as { name: string; sha: string }[]
      const rev = files.find((f) => f.name === FILE)?.sha, old = files.find((f) => f.name === LEGACY)?.sha
      const raw = rev ? await read(rev) : undefined
      let data = raw ? readDump(raw) : undefined
      legacy = old
      if (!old || (raw as { legacy?: string } | undefined)?.legacy === old) return { data, rev }
      const before = readDump(await read(old))
      data = data ? mergeDumps(data, before) : before
      return { data, rev, stale: true }
    },
    async push(data: Dump, rev) {
      const content = toBase64(JSON.stringify({ ...data, exportedAt: Date.now(), legacy }))
      const r = await call(`contents/${FILE}`, { method: 'PUT', body: JSON.stringify({ message: `Synchronisation du ${new Date().toISOString().slice(0, 16)}`, content, sha: rev }) }, undefined, 90)
      if (r.status === 409 || r.status === 422) throw new ConflictError('L’autre appareil écrit en même temps.')
      if (r.status === 404) throw new Error('Dépôt introuvable. Vérifie son nom et les droits de la clé.')
      if (!r.ok) throw new RetryError(`GitHub a répondu ${r.status}.`)
    },
  }
}
