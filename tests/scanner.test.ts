import { describe, expect, it, vi } from 'vitest'
import { Ballot, judge, nameScore, oneDigitOff, parseDigits, type ScanRead } from '../src/core/scan'
import { drawSpots, findInk, findLines, type InkMode, type Pixels } from '../src/core/print'

vi.stubGlobal('location', { search: '' })
vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} })
vi.stubGlobal('fetch', async () => new Response('[]')) // catalogue embarqué seulement
const { candidatesFor, knownTotal, matchByName } = await import('../src/data/catalog')

/** Chiffres dessinés à la main, 5 × 7 points, pour reproduire une impression sans image réelle. */
const GLYPH: Record<string, string> = { '1': '00110001100011000110001100011000110', '2': '11111000010000111111100001000011111', '7': '11111000010000100001000010000100001', '/': '00001000110001000110001000110001000' }
const S = 8 // un point = 8 pixels : chiffres de 56 de haut
function scene(text: string, paint: { back: (x: number, y: number) => number[]; ink: number[]; halo?: number[] }): Pixels {
  const width = text.length * 6 * S + 80, height = 7 * S + 80, data = new Uint8ClampedArray(width * height * 4)
  const set = (x: number, y: number, c: number[]) => data.set([...c, 255], 4 * (y * width + x))
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) set(x, y, paint.back(x, y))
  const each = (f: (x: number, y: number) => void) => [...text].forEach((ch, i) => [...GLYPH[ch]].forEach((v, k) => { if (v === '1') for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) f(40 + (i * 6 + (k % 5)) * S + a, 40 + Math.floor(k / 5) * S + b) }))
  if (paint.halo) each((x, y) => { for (let a = -5; a <= 5; a++) for (let b = -5; b <= 5; b++) set(x + a, y + b, paint.halo!) })
  each((x, y) => set(x, y, paint.ink))
  return { data, width, height }
}
const found = (px: Pixels, mode: InkMode, level: number) => findLines(findInk(px, mode, level), 56, mode)
/** Décor chargé : bandes sombres et vives, comme une illustration. */
const art = (x: number, y: number) => ((x + y) % 37 < 18 ? [20, 30, 90] : [230, 120, 20])

describe('isoler le numéro', () => {
  it('noir cerclé de blanc sur une illustration (AR, ex, full art)', () => {
    const px = scene('112/172', { back: art, ink: [10, 10, 10], halo: [255, 255, 255] }), lines = found(px, 'halo', 150)
    expect(lines).toHaveLength(1)
    expect(lines[0].length).toBeGreaterThanOrEqual(7)
    expect(found(scene('112/172', { back: art, ink: [10, 10, 10] }), 'halo', 150)).toHaveLength(0) // sans contour, rien n'est inventé
  })
  it('noir sur couleur vive, et clair sur fond sombre', () => {
    expect(found(scene('172', { back: () => [120, 200, 60], ink: [15, 15, 15] }), 'dark', 110)[0]).toHaveLength(3)
    expect(found(scene('172', { back: () => [10, 40, 40], ink: [250, 250, 250] }), 'light', 170)[0]).toHaveLength(3)
  })
  it('redessine le numéro seul, noir sur blanc', () => {
    const ink = findInk(scene('172', { back: art, ink: [10, 10, 10], halo: [255, 255, 255] }), 'halo', 150), b = drawSpots(ink, findLines(ink, 56, 'halo')[0])
    const values = new Set(b.data)
    expect([...values].sort()).toEqual([0, 255])
    expect(b.data[0]).toBe(255)
  })
})

describe('lire et voter', () => {
  it('lit une ligne isolée, même quand la barre est prise pour un 7', () => {
    expect(parseDigits('112/103')).toMatchObject({ number: '112', total: '103', weight: 1 })
    expect(parseDigits('0257182')).toMatchObject({ number: '25', total: '182' })
    expect(parseDigits('1952/214')).toBeUndefined() // « 195a/214 » mal lu : mieux vaut rien
    expect(parseDigits('000/100')).toBeUndefined()
  })
  const vote = (lines: string[], total = '182') => { const b = new Ballot((t) => t === total); for (const l of lines) { const r = b.add(l, true); if (r) return r } return b.result() }
  it('attend deux lectures concordantes et écarte les totaux impossibles', () => {
    expect(vote(['190/182', '190/182'])).toMatchObject({ number: '190', votes: 2 })
    expect(vote(['190/988', '190/988'])).toBeUndefined()
    expect(vote(['9/182', '159/182'])).toMatchObject({ number: '159' })
  })
  it('garde un numéro seul pour les promos récentes, s’il est vu deux fois', () => {
    expect(vote(['084', '084'])).toEqual({ promo: '084', votes: 2 })
    expect(vote(['084'])).toBeUndefined()
  })
})

describe('trancher ou demander', () => {
  const read: ScanRead = { number: '128', total: '86', votes: 2 }, c = (name: string, near?: boolean) => ({ card: name, name, near })
  it('le nom départage deux extensions au même total', () => {
    expect(judge(read, [c('Judokrak'), c('Géolithe')], ['Judokrak 110'])).toMatchObject({ sure: true, hits: [{ card: 'Judokrak' }, { card: 'Géolithe' }] })
    expect(judge(read, [c('Judokrak'), c('Géolithe')], ['PV Wz 7'])).toMatchObject({ sure: false })
  })
  it('un numéro unique lu deux fois suffit, une seule fois non', () => {
    expect(judge(read, [c('Scalpion')], ['???']).sure).toBe(true)
    expect(judge({ ...read, votes: 1 }, [c('Scalpion')], ['???']).sure).toBe(false)
  })
  it('un nom bien lu corrige un chiffre faux', () => {
    expect(judge({ ...read, votes: 1 }, [c('Chamallot'), c('Sorboul', true)], ['Sorboul 90'])).toMatchObject({ sure: true, hits: [{ card: 'Sorboul' }, { card: 'Chamallot' }] })
    // Numéro lu deux fois mais nom différent : les deux se contredisent, on demande.
    expect(judge(read, [c('Chamallot'), c('Sorboul', true)], ['Sorboul 90'])).toMatchObject({ sure: false, hits: [{ card: 'Sorboul' }, { card: 'Chamallot' }] })
    expect(judge(read, [c('Chamallot'), c('Sorboul', true)], ['Chamallot 90']).hits[0].card).toBe('Chamallot')
    expect(oneDigitOff('223', '224')).toBe(true)
    expect(oneDigitOff('7', '017')).toBe(true)
    expect(oneDigitOff('223', '214')).toBe(false)
  })
  it('ne confond pas la carte avec celle dont elle évolue, juste avant dans l’extension', () => {
    const v = judge(read, [c('Sepiatroce-ex'), c('Sepiatop', true)], ['Évolution de : Sepiatop La forme'])
    expect(v.hits[0].card).toBe('Sepiatroce-ex')
  })
  it('un numéro de promo seul ne suffit jamais', () => {
    expect(judge({ promo: '084', votes: 5 }, [c('Palmaval-ex'), c('Lucario')], ['illisible']).hits).toEqual([])
    expect(judge({ promo: '084', votes: 2 }, [c('Palmaval-ex'), c('Lucario')], ['Palmaval 320'])).toMatchObject({ sure: true })
  })
  it('un fragment de deux lettres ne reconnaît plus un nom', () => {
    expect(nameScore('PAIN IT à', 'Statitik')).toBeLessThan(0.5)
    expect(nameScore('Dynavolt 80', 'Dynavolt')).toBe(1)
  })
})

describe('sur le vrai catalogue', () => {
  it('retrouve une AR par son numéro et son nom', async () => {
    const v = (await candidatesFor({ number: '128', total: '86', votes: 2 }))(['Judokrak 110'])
    expect(v).toMatchObject({ sure: true })
    expect(v.hits[0].card.id).toBe('sv10.5b-128')
  })
  it('retrouve une promo récente et une carte à lettres', async () => {
    expect((await candidatesFor({ promo: '084', votes: 2 }))(['Palmaval 320']).hits[0]?.card.set.id).toBe('svp')
    expect((await candidatesFor({ number: 'TG12', total: 'TG30', votes: 1 }))(['']).hits.length).toBeGreaterThan(1)
  })
  it('connaît les totaux imprimés, et se rabat sur le nom', async () => {
    const known = await knownTotal()
    expect([known('182'), known('988')]).toEqual([true, false])
    expect((await matchByName(['Théffroyable 240'])).length).toBeGreaterThan(0)
    expect(await matchByName(['', 'x'])).toEqual([])
  })
})
