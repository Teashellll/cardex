import { nameScore, parseCollectorNumber, type ScanRead } from '../../core/scan.ts'
import type { Worker } from 'tesseract.js'

/** Lecture de carte : le numéro en bas (fiable) puis le nom en haut (départage). Tout se passe sur l'appareil. */
let worker: Promise<Worker> | undefined
export const getWorker = () => (worker ??= import('tesseract.js').then(async (T) => {
  const w = await T.createWorker('fra', T.OEM.LSTM_ONLY)
  return w
}).catch((e) => { worker = undefined; throw e }))
export async function stopWorker() { const w = worker; worker = undefined; (await w?.catch(() => undefined))?.terminate() }

export type Source = HTMLVideoElement | HTMLCanvasElement | ImageBitmap
export interface Rect { x: number; y: number; w: number; h: number }

/** Découpe une bande de la carte, l'agrandit et la passe en gris contrasté. */
function crop(src: Source, r: Rect, width: number, mode: 'gray' | 'invert' = 'gray') {
  const c = document.createElement('canvas')
  c.width = width; c.height = Math.max(8, Math.round((width * r.h) / r.w))
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data, hist = new Uint32Array(256)
  for (let i = 0; i < p.length; i += 4) { const v = (p[i] * 77 + p[i + 1] * 150 + p[i + 2] * 29) >> 8; p[i] = v; hist[v]++ }
  const n = p.length / 4
  let lo = 0, hi = 255
  for (let s = 0; lo < 255 && (s += hist[lo]) < n * 0.02; lo++);
  for (let s = 0; hi > 0 && (s += hist[hi]) < n * 0.02; hi--);
  const k = 255 / Math.max(1, hi - lo)
  for (let i = 0; i < p.length; i += 4) { let v = Math.max(0, Math.min(255, (p[i] - lo) * k)); if (mode === 'invert') v = 255 - v; p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255 }
  g.putImageData(d, 0, 0)
  return c
}
const band = (c: Rect, x: number, y: number, w: number, h: number): Rect => ({ x: c.x + c.w * x, y: c.y + c.h * y, w: c.w * w, h: c.h * h })

/** Essaie les emplacements connus du numéro : en bas à gauche (depuis 2020) puis à droite (avant), en clair puis en négatif. */
export async function readNumber(src: Source, card: Rect, quick = false): Promise<ScanRead | undefined> {
  const w = await getWorker()
  await w.setParameters({ tessedit_pageseg_mode: '6' as never, tessedit_char_whitelist: '' })
  const zones = [band(card, 0.02, 0.915, 0.5, 0.075), band(card, 0.48, 0.9, 0.5, 0.09)]
  for (const mode of quick ? (['gray'] as const) : (['gray', 'invert'] as const)) for (const z of zones) {
    const read = parseCollectorNumber((await w.recognize(crop(src, z, 1100, mode))).data.text)
    if (read) return read
  }
  return undefined
}
export async function readName(src: Source, card: Rect): Promise<string> {
  const w = await getWorker()
  await w.setParameters({ tessedit_pageseg_mode: '6' as never, tessedit_char_whitelist: '' })
  return (await w.recognize(crop(src, band(card, 0.03, 0.025, 0.94, 0.085), 1200))).data.text.replace(/\s+/g, ' ').trim()
}
export { nameScore }
