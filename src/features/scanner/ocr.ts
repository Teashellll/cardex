import { Ballot, parseCollectorNumber, type ScanRead } from '../../core/scan.ts'
import { drawSpots, findInk, findLines, nameSpots, type Bitmap, type InkMode } from '../../core/print.ts'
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
function crop(src: Source, r: Rect, width: number) {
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
  for (let i = 0; i < p.length; i += 4) { const v = Math.max(0, Math.min(255, (p[i] - lo) * k)); p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255 }
  g.putImageData(d, 0, 0)
  return c
}
const band = (c: Rect, x: number, y: number, w: number, h: number): Rect => ({ x: c.x + c.w * x, y: c.y + c.h * y, w: c.w * w, h: c.h * h })

/** Zone de la carte ramenée à une taille fixe : la carte entière ferait 3000 pixels de large, un chiffre du numéro 55 de haut. */
const CARD_WIDTH = 3000, DIGIT = 55
function pixels(src: Source, r: Rect, card: Rect) {
  const c = document.createElement('canvas')
  c.width = Math.round((CARD_WIDTH * r.w) / card.w); c.height = Math.round((CARD_WIDTH * r.h) / card.w)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, c.width, c.height)
  return g.getImageData(0, 0, c.width, c.height)
}
function toCanvas(b: Bitmap) {
  const c = document.createElement('canvas')
  c.width = b.width; c.height = b.height
  c.getContext('2d')!.putImageData(new ImageData(b.data, b.width, b.height), 0, 0)
  return c
}

/** Du plus au moins fréquent. On s'arrête dès que deux lectures concordent. */
const PASSES: [InkMode, number][] = [['halo', 150], ['dark', 110], ['halo', 115], ['dark', 80], ['halo', 185], ['light', 170], ['dark', 140], ['light', 200]]

/** Numéro isolé du décor, en bas à gauche (depuis 2017) puis à droite (avant). */
async function readIsolated(w: Worker, src: Source, card: Rect, known: (total: string) => boolean): Promise<ScanRead | undefined> {
  await w.setParameters({ tessedit_pageseg_mode: '7' as never, tessedit_char_whitelist: '0123456789/' })
  const ballot = new Ballot(known)
  for (const [i, z] of [band(card, 0.02, 0.905, 0.44, 0.09), band(card, 0.56, 0.905, 0.42, 0.09)].entries()) {
    const px = pixels(src, z, card)
    for (const [mode, level] of PASSES) {
      const ink = findInk(px, mode, level)
      for (const line of findLines(ink, DIGIT, mode).slice(0, 4)) {
        const sure = ballot.add((await w.recognize(toCanvas(drawSpots(ink, line)))).data.text, i === 0)
        if (sure) return sure
      }
    }
  }
  return ballot.result()
}

/** Lecture directe : garde les numéros à lettres (TG12/TG30, SWSH123), que la première méthode ne lit pas. */
async function readPlain(w: Worker, src: Source, card: Rect): Promise<ScanRead | undefined> {
  await w.setParameters({ tessedit_pageseg_mode: '6' as never, tessedit_char_whitelist: '' })
  for (const z of [band(card, 0.02, 0.915, 0.5, 0.075), band(card, 0.48, 0.9, 0.5, 0.09)]) {
    const read = parseCollectorNumber((await w.recognize(crop(src, z, 1100))).data.text)
    if (read) return { ...read, votes: 1 }
  }
  return undefined
}
export async function readNumber(src: Source, card: Rect, known: (total: string) => boolean): Promise<ScanRead | undefined> {
  const w = await getWorker(), read = await readIsolated(w, src, card, known)
  if (read && (read.total || (read.votes ?? 0) >= 2)) return read
  const plain = await readPlain(w, src, card)
  return plain && (plain.promo || /[A-Z]/.test(plain.total ?? '') || known(plain.total!)) ? plain : read
}

/** Lit le nom de plusieurs façons. `enough` arrête dès qu'il suffit à trancher. */
export async function readName(src: Source, card: Rect, enough: (texts: string[]) => boolean): Promise<string[]> {
  const w = await getWorker(), out: string[] = []
  await w.setParameters({ tessedit_pageseg_mode: '6' as never, tessedit_char_whitelist: '' })
  const read = async (c: HTMLCanvasElement) => { out.push((await w.recognize(c)).data.text.replace(/\s+/g, ' ').trim()); return enough(out) }
  if (await read(crop(src, band(card, 0.03, 0.025, 0.94, 0.085), 1200))) return out
  const z = band(card, 0.03, 0.02, 0.94, 0.095), px = pixels(src, z, { ...card, w: card.w * (CARD_WIDTH * 0.94) / 1320 })
  for (const [mode, level] of [['dark', 90], ['halo', 150], ['light', 180]] as [InkMode, number][]) {
    const ink = findInk(px, mode, level), blobs = nameSpots(ink)
    if (blobs.length && (await read(toCanvas(drawSpots(ink, blobs))))) break
  }
  return out
}
