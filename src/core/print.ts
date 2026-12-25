/**
 * Isole les petits caractères imprimés sur une carte, sans dépendre du décor derrière eux.
 * Sur les cartes illustrées (AR, ex, full art…), le numéro est noir cerclé de blanc, posé sur l'illustration : la lecture
 * directe échoue. On découpe donc l'image en taches de même teinte, et on ne garde que celles qui ont la taille d'un chiffre,
 * sont alignées, et ne touchent pas le bord (le décor, lui, le touche presque toujours).
 */

/** halo : noir cerclé de blanc. dark : noir sur couleur vive. light : clair sur fond sombre. */
export type InkMode = 'halo' | 'dark' | 'light'
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
/** Tache d’encre d’un seul tenant. */
export interface Spot { id: number; area: number; x0: number; x1: number; y0: number; y1: number; tone: number; edge: boolean }
export interface Ink { labels: Int32Array; blobs: Spot[]; width: number; height: number }
export interface Bitmap { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }

export function findInk({ data: p, width: w, height: h }: Pixels, mode: InkMode, level: number): Ink {
  const n = w * h, on = new Uint8Array(n), labels = new Int32Array(n), stack = new Int32Array(n), blobs: Spot[] = []
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = p[j], b = p[j + 1], c = p[j + 2]
    on[i] = (mode === 'halo' ? Math.min(a, b, c) < level : mode === 'dark' ? Math.max(a, b, c) < level : Math.min(a, b, c) > level) ? 1 : 0
  }
  for (let s = 0; s < n; s++) {
    if (!on[s] || labels[s]) continue
    const id = blobs.length + 1
    let top = 0, area = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, tone = 0
    const push = (i: number) => { if (on[i] && !labels[i]) { labels[i] = id; stack[top++] = i } }
    push(s)
    while (top) {
      const i = stack[--top], x = i % w, y = (i / w) | 0
      area++; tone += Math.max(p[4 * i], p[4 * i + 1], p[4 * i + 2])
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (x > 0) push(i - 1)
      if (x < w - 1) push(i + 1)
      if (y > 0) push(i - w)
      if (y < h - 1) push(i + w)
    }
    blobs.push({ id, area, x0, x1, y0, y1, tone: tone / area, edge: x0 === 0 || y0 === 0 || x1 === w - 1 || y1 === h - 1 })
  }
  return { labels, blobs, width: w, height: h }
}

/** Lignes de caractères d'environ `size` pixels de haut. Plusieurs chiffres peuvent se toucher. */
export function findLines(ink: Ink, size: number, mode: InkMode): Spot[][] {
  const ok = ink.blobs.filter((b) => {
    const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1
    // Le numéro est noir : une étoile dorée ou un détail coloré est écarté par sa teinte.
    return !b.edge && h > size * 0.6 && h < size * 1.4 && w > size * 0.12 && w < h * 3.2 && b.area > size * size * 0.05 && (mode === 'light' || b.tone < 140)
  }).sort((a, b) => a.x0 - b.x0)
  const lines: { mid: number; end: number; blobs: Spot[] }[] = []
  for (const b of ok) {
    const mid = (b.y0 + b.y1) / 2
    let l = lines.find((x) => Math.abs(x.mid - mid) < size * 0.3 && b.x0 - x.end < size * 0.9)
    if (!l) lines.push((l = { mid, end: 0, blobs: [] }))
    l.blobs.push(b); l.mid = mid; l.end = Math.max(l.end, b.x1)
  }
  return lines.filter((l) => l.end - l.blobs[0].x0 > size * 1.5).map((l) => l.blobs)
}

/** Redessine seulement ces taches, en noir sur blanc. */
export function drawSpots(ink: Ink, blobs: Spot[], pad = 24): Bitmap {
  const min = (f: (b: Spot) => number) => blobs.reduce((m, b) => Math.min(m, f(b)), Infinity), max = (f: (b: Spot) => number) => blobs.reduce((m, b) => Math.max(m, f(b)), 0)
  const x0 = min((b) => b.x0), y0 = min((b) => b.y0), x1 = max((b) => b.x1), y1 = max((b) => b.y1)
  const width = x1 - x0 + 1 + 2 * pad, height = y1 - y0 + 1 + 2 * pad, data = new Uint8ClampedArray(width * height * 4).fill(255), keep = new Set(blobs.map((b) => b.id))
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (keep.has(ink.labels[y * ink.width + x])) {
    const j = 4 * ((y - y0 + pad) * width + x - x0 + pad)
    data[j] = data[j + 1] = data[j + 2] = 0
  }
  return { data, width, height }
}

/** Lettres du nom, en haut de la carte : tailles plus variées, tout est gardé sur une seule image. */
export const nameSpots = (ink: Ink) => ink.blobs.filter((b) => {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1
  return h > 22 && h < 115 && w < 260 && b.area > 60 && b.y0 > 0 && b.y1 < ink.height - 1
})
