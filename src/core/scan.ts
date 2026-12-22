import { normalize } from './format.ts'

export interface ScanRead {
  number?: string // « 199 », « TG12 »
  total?: string // « 165 », « TG30 »
  promo?: string // « SWSH123 »
}

const digits = (s: string) => s.replace(/[OoQD]/g, '0').replace(/[Il|!]/g, '1').replace(/S/g, '5').replace(/B/g, '8')

/** Extrait le numéro de collection d'un texte lu par OCR. */
export function parseCollectorNumber(text: string): ScanRead | undefined {
  const t = text.replace(/[\u2044\u2215\\]/g, '/')
  const sub = t.match(/\b(TG|GG|SV|RC|H)\s?(\d{1,3})\s*\/\s*(TG|GG|SV|RC|H)\s?(\d{1,3})/i)
  if (sub) return { number: sub[1].toUpperCase() + sub[2], total: sub[3].toUpperCase() + sub[4] }
  for (const m of t.matchAll(/([0-9OoQDIl|!SB]{1,3})\s*\/\s*([0-9OoQDIl|!SB]{2,3})(?![0-9])/g)) {
    const n = digits(m[1]), d = digits(m[2])
    if (/^\d+$/.test(n) && /^\d+$/.test(d) && Number(n) > 0 && Number(d) >= 9) return { number: String(Number(n)), total: String(Number(d)) }
  }
  const promo = t.match(/\b(SWSH|SM|XY|BW|DP|HGSS)\s?(\d{2,3})\b/)
  return promo ? { promo: promo[1] + promo[2] } : undefined
}

/** « 007 » et « 7 » désignent la même carte ; « TG07 » reste « TG7 ». */
export const normLocalId = (id: string) => id.toUpperCase().replace(/^([A-Z]*)0+(?=\d)/, '$1')

/** Similarité 0 à 1 entre deux noms, tolérante aux erreurs de lecture. */
export function similarity(a: string, b: string): number {
  const x = normalize(a).replace(/[^a-z0-9]/g, ''), y = normalize(b).replace(/[^a-z0-9]/g, '')
  if (!x || !y) return 0
  if (x.includes(y) || y.includes(x)) return 0.6 + 0.4 * (Math.min(x.length, y.length) / Math.max(x.length, y.length))
  let prev = Array.from({ length: y.length + 1 }, (_, i) => i)
  for (let i = 1; i <= x.length; i++) {
    const cur = [i]
    for (let j = 1; j <= y.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1))
    prev = cur
  }
  return 1 - prev[y.length] / Math.max(x.length, y.length)
}

/** Meilleure ressemblance entre le texte du haut de la carte (souvent bruité) et un nom. */
export function nameScore(ocr: string, name: string): number {
  const words = ocr.split(/\s+/).filter((w) => w.length > 1)
  const n = Math.max(1, name.split(/[\s-]+/).length)
  let best = 0
  for (let i = 0; i < words.length; i++) for (let k = 1; k <= n + 1; k++) best = Math.max(best, similarity(words.slice(i, i + k).join(' '), name))
  return best
}
