import { isDump } from '../../core/merge.ts'
import type { Dump } from '../../core/types.ts'
import type { RemoteStore } from './index.ts'

export class ConflictError extends Error {}
const FILE = 'cardex.json'

const toBase64 = (s: string) => {
  const bytes = new TextEncoder().encode(s)
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(out)
}

/** Range les données dans un dépôt GitHub PRIVÉ : gratuit, et chaque version reste récupérable. */
export function githubStore(repo: string, token: string): RemoteStore {
  const call = async (path: string, init: RequestInit = {}, accept = 'application/vnd.github+json') => {
    // Une clé mal copiée peut contenir un caractère interdit : le navigateur refuserait l'envoi sans le dire.
    if (!/^[\x21-\x7e]+$/.test(token)) throw new Error('La clé contient un caractère ou un espace en trop. Recopie-la depuis GitHub.')
    // Pas de « / » final : GitHub refuse alors les appels venant d'un navigateur.
    const url = `https://api.github.com/repos/${repo}${path && '/' + path}`
    let r: Response
    try {
      r = await fetch(url, { ...init, cache: 'no-store', headers: { Accept: accept, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' } })
    } catch { throw new Error('GitHub est injoignable. Les données restent sur cet appareil.') }
    if (r.status === 401) throw new Error('Clé GitHub refusée ou expirée.')
    if (r.status === 403) throw new Error("La clé GitHub n'a pas le droit d'écrire dans ce dépôt.")
    return r
  }
  return {
    async pull() {
      const list = await call('contents')
      if (list.status === 404) {
        // Dépôt vide ou introuvable : on distingue les deux.
        if (!(await call('')).ok) throw new Error('Dépôt introuvable. Vérifie son nom et les droits de la clé.')
        return {}
      }
      if (!list.ok) throw new Error(`GitHub a répondu ${list.status}.`)
      const sha = ((await list.json()) as { name: string; sha: string }[]).find((f) => f.name === FILE)?.sha
      if (!sha) return {}
      const blob = await call(`git/blobs/${sha}`, {}, 'application/vnd.github.raw+json')
      if (!blob.ok) throw new Error(`GitHub a répondu ${blob.status}.`)
      const data: unknown = JSON.parse(await blob.text())
      if (!isDump(data)) throw new Error('Le fichier du dépôt est illisible. Rien n’a été modifié.')
      return { data, rev: sha }
    },
    async push(data: Dump, rev) {
      const r = await call(`contents/${FILE}`, { method: 'PUT', body: JSON.stringify({ message: `Synchronisation du ${new Date().toISOString().slice(0, 16)}`, content: toBase64(JSON.stringify(data)), sha: rev }) })
      if (r.status === 409 || r.status === 422) throw new ConflictError('Modifié ailleurs')
      if (r.status === 404) throw new Error('Dépôt introuvable. Vérifie son nom et les droits de la clé.')
      if (!r.ok) throw new Error(`GitHub a répondu ${r.status}.`)
    },
  }
}
