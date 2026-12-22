import type { ISODate } from './types.ts'

export function today(d = new Date()): ISODate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
/** Midi local : évite les décalages d'heure d'été. */
export const parseDate = (s: ISODate) => new Date(`${s}T12:00:00`)
export const addDays = (s: ISODate, n: number) => {
  const d = parseDate(s)
  d.setDate(d.getDate() + n)
  return today(d)
}
export const daysBetween = (a: ISODate, b: ISODate) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 864e5)
