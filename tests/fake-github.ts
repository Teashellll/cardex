/** Faux GitHub en mémoire : même contrat HTTP que le vrai, y compris les conflits et le refus du « / » final. */
export const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })
export class FakeGithub {
  files = new Map<string, { sha: string; text: string }>()
  conflictOnce = false
  status = 0 // si non nul, toutes les réponses portent ce statut
  puts = 0
  private n = 0
  write(name: string, data: unknown) { this.files.set(name, { sha: `s${++this.n}`, text: typeof data === 'string' ? data : JSON.stringify(data) }) }
  read = (name: string) => JSON.parse(this.files.get(name)!.text)
  handle(url: string, init: RequestInit = {}): Response {
    if (this.status) return json({}, this.status)
    if (url.endsWith('/')) throw new TypeError('Failed to fetch')
    if (url.includes('/git/blobs/')) return new Response([...this.files.values()].find((f) => url.endsWith('/' + f.sha))!.text)
    if (init.method === 'PUT') {
      const name = url.split('/contents/')[1], b = JSON.parse(init.body as string), cur = this.files.get(name)
      if (this.conflictOnce) { this.conflictOnce = false; return json({}, 409) }
      if (cur ? b.sha !== cur.sha : b.sha) return json({}, 409)
      this.puts++
      this.write(name, new TextDecoder().decode(Uint8Array.from(atob(b.content), (c) => c.charCodeAt(0))))
      return json({})
    }
    if (url.endsWith('/contents')) return this.files.size ? json([...this.files].map(([name, f]) => ({ name, sha: f.sha }))) : json({}, 404)
    return json({ ok: 1 })
  }
}
