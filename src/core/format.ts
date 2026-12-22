const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' })
const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const pct = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' })
const dateF = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })
const dateS = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' })

export const money = (n?: number) => (n == null ? '–' : eur.format(n))
export const moneyRound = (n: number) => eur0.format(n)
export const signedMoney = (n: number) => (n > 0 ? '+' : '') + eur.format(n)
export const percent = (r?: number) => (r == null || !isFinite(r) ? '–' : pct.format(r))
export const longDate = (iso: string) => dateF.format(new Date(`${iso.slice(0, 10)}T12:00:00`))
export const shortDate = (iso: string) => dateS.format(new Date(`${iso.slice(0, 10)}T12:00:00`))
export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`

/** Lit « 12,50 », « 12.5 » ou « 1 200 » ; undefined si ce n'est pas un nombre positif. */
export function parseAmount(s: string): number | undefined {
  const t = s.replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return undefined
  return Number(t)
}

export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, ' ').trim()
