// Veilleur quotidien, lancé par GitHub Actions : relève les cotes, complète les courbes et envoie les alertes
// sur le téléphone, même application fermée. Il utilise exactement le même code de calcul que l'app (src/core).
import fs from 'node:fs'
import { ConflictError, githubStore } from '../src/data/sync/github.ts'
import { assetsToQuote, runDaily } from '../src/core/daily.ts'
import { fetchCard, fetchQuotes, fetchUsdToEur, type RawCard, type SealedFile } from '../src/core/tcgdex.ts'
import { emptyDump, mergeDumps } from '../src/core/merge.ts'
import { movements } from '../src/core/openings.ts'
import type { AlertEvent, Dump } from '../src/core/types.ts'
import { assetLang, fetchLangPrices } from '../src/core/langprice.ts'
import { isBasis, type PriceBasis } from '../src/core/quotes.ts'

export interface WatchOptions { repo: string; token: string; topic?: string; langKey?: string; sealed?: SealedFile; appUrl?: string; timeZone?: string }

/** Avec 40 demandes par appareil, deux appareils et le veilleur restent sous les 100 gratuites. */
const LANG_BUDGET = 15

async function notify(topic: string, events: AlertEvent[], click?: string) {
  const send = (title: string, message: string, up?: boolean) => fetch('https://ntfy.sh/', { method: 'POST', body: JSON.stringify({ topic, title, message, tags: up == null ? [] : [up ? 'chart_with_upwards_trend' : 'chart_with_downwards_trend'], click }) })
  for (const e of events.slice(0, 8)) await send(e.title, e.body, e.up)
  if (events.length > 8) await send('Cardex', `Et ${events.length - 8} autres alertes à voir dans l'application.`)
}

export async function watch(o: WatchOptions) {
  const store = githubStore(o.repo, o.token)
  let { data, rev } = await store.pull()
  if (!data) return { quoted: 0, failed: 0, alerts: 0 }
  const at = Date.now(), now = new Intl.DateTimeFormat('fr-CA', { timeZone: o.timeZone ?? 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  const getCard = async (id: string): Promise<RawCard> => fetchCard(id, 'fr').catch((e: Error) => { if (e.message === 'HTTP 404') return fetchCard(id, 'en'); throw e })
  const pref = data.prefs?.find((p) => p.id === 'basis' && !p.deleted)?.value, basis: PriceBasis = isBasis(pref) ? pref : 'lang', alive = <T extends { deleted?: boolean }>(l: T[] = []) => l.filter((r) => !r.deleted), txs = movements(alive(data.transactions), alive(data.openings))
  let used = 0
  const r = await fetchQuotes(assetsToQuote(data), { basis, at, now, getCard, langOf: (id) => assetLang(id, txs), previous: new Map(data.quotes.map((q) => [q.id, q])), langPrices: o.langKey ? async (kind, ids) => { const x = await fetchLangPrices(kind, ids, o.langKey!, LANG_BUDGET - used); used += x.used; return x.prices } : undefined, usdToEur: fetchUsdToEur, sealed: o.sealed && new Map(o.sealed.products.map((p) => [p[0], p])), sealedDate: o.sealed?.updated })
  const day = runDaily(data, r.quotes, now, at)
  // Une alerte déjà enregistrée aujourd'hui par le téléphone n'est pas renvoyée.
  const known = new Set(data.alertEvents.map((e) => e.id)), fresh = day.alertEvents.filter((e) => !known.has(e.id))
  const patch: Dump = { ...emptyDump(), exportedAt: at, ...day, alertEvents: fresh }
  for (let i = 0; ; i++) {
    try { await store.push(mergeDumps(data, patch), rev); break } catch (e) {
      if (!(e instanceof ConflictError) || i >= 3) throw e
      const again = await store.pull()
      data = again.data ?? data; rev = again.rev
    }
  }
  if (o.topic && fresh.length) await notify(o.topic, fresh, o.appUrl)
  return { quoted: r.quotes.length, failed: r.failed.length, alerts: fresh.length }
}

if (process.argv[1]?.endsWith('veilleur.ts')) {
  const { DATA_REPO, DATA_TOKEN, NTFY_TOPIC, RAPIDAPI_KEY, APP_URL } = process.env
  if (!DATA_REPO || !DATA_TOKEN) console.log('Veilleur non configuré : DATA_REPO et DATA_TOKEN manquent. Rien à faire.')
  else {
    const f = 'dist/data/sealed.json'
    const r = await watch({ repo: DATA_REPO, token: DATA_TOKEN, topic: NTFY_TOPIC || undefined, langKey: RAPIDAPI_KEY || undefined, appUrl: APP_URL || undefined, sealed: fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : undefined })
    // Journal public si le dépôt l'est : uniquement des nombres, jamais le contenu du stock.
    console.log(`${r.quoted} cotes relevées, ${r.failed} en échec, ${r.alerts} alertes.`)
  }
}
