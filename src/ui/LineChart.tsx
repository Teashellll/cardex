import { useEffect, useMemo, useRef, useState } from 'react'
import { parseDate } from '../core/dates.ts'
import { longDate, money, moneyRound, shortDate } from '../core/format.ts'
import type { ISODate } from '../core/types.ts'

export interface Series { name: string; color: string; points: { date: ISODate; value: number }[]; /** 'theme' : aplat dessiné seulement par les styles qui le prévoient. */ area?: boolean | 'theme'; step?: boolean }
export interface RefLine { name: string; value: number }

/** « var(--c1) » donne la classe « t1 » : un style peut distinguer le trait (--c1) de l'aplat (--a1). */
const tone = (c: string) => 't' + (c.match(/--c(\d)/)?.[1] ?? '0')
const swatch = (c: string) => c.replace(/var\(--c(\d)\)/, 'var(--a$1, var(--c$1))')

const nice = (span: number, n: number) => {
  const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p
  return (f > 5 ? 10 : f > 2 ? 5 : f > 1 ? 2 : 1) * p
}

/** Courbe temporelle : survol ou doigt pour lire une date, flèches au clavier, tableau des valeurs en dessous. */
export function LineChart({ series, refLine, height = 220, label, zero }: { series: Series[]; refLine?: RefLine; height?: number; label: string; zero?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(600)
  const [hover, setHover] = useState<number>()
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, e.contentRect.width)))
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [])
  const dates = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p.date)))].sort(), [series])
  const maps = useMemo(() => series.map((s) => new Map(s.points.map((p) => [p.date, p.value]))), [series])
  if (!dates.length) return <div ref={box} />

  const vals = [...series.flatMap((s) => s.points.map((p) => p.value)), ...(refLine ? [refLine.value] : [])]
  let lo = zero ? 0 : Math.min(...vals), hi = Math.max(...vals)
  if (hi === lo) { hi += Math.max(1, hi * 0.1); lo = Math.max(0, lo - Math.max(1, lo * 0.1)) }
  const st = nice(hi - lo, 4)
  lo = Math.max(0, Math.floor(lo / st) * st); hi = Math.ceil(hi / st) * st
  const small = hi < 20
  const L = small ? 52 : hi >= 1000 ? 56 : 46, R = 14, T = 12, B = 26
  const t0 = parseDate(dates[0]).getTime(), t1 = parseDate(dates[dates.length - 1]).getTime()
  const x = (d: ISODate) => (t1 === t0 ? (L + w - R) / 2 : L + ((parseDate(d).getTime() - t0) / (t1 - t0)) * (w - L - R))
  const y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (height - T - B)
  const ticks = Array.from({ length: Math.round((hi - lo) / st) + 1 }, (_, i) => lo + i * st)
  const path = (s: Series) => s.points.map((p, i) => (i ? (s.step ? `H${x(p.date)}V${y(p.value)}` : `L${x(p.date)} ${y(p.value)}`) : `M${x(p.date)} ${y(p.value)}`)).join('')
  const nx = Math.max(2, Math.min(5, Math.floor((w - L) / 90)))
  const xt = [...new Set(Array.from({ length: nx }, (_, i) => {
    const t = t0 + (i / (nx - 1)) * (t1 - t0) // repères répartis dans le temps, pas dans la liste
    return dates.reduce((a, b) => (Math.abs(parseDate(b).getTime() - t) < Math.abs(parseDate(a).getTime() - t) ? b : a))
  }))]
  /** Valeur d'une série à une date : pour une série en marches, la dernière connue. */
  const at = (i: number, d: ISODate) => maps[i].get(d) ?? (series[i].step ? series[i].points.filter((p) => p.date <= d).at(-1)?.value : undefined)
  const move = (cx: number) => {
    const px = cx - box.current!.getBoundingClientRect().left
    let best = 0
    dates.forEach((d, i) => { if (Math.abs(x(d) - px) < Math.abs(x(dates[best]) - px)) best = i })
    setHover(best)
  }
  const hd = hover != null ? dates[Math.min(hover, dates.length - 1)] : undefined
  const table = dates.length > 40 ? dates.filter((_, i) => (dates.length - 1 - i) % Math.ceil(dates.length / 40) === 0) : dates
  return <div className="chart" ref={box}>
    {series.length > 1 && <ul className="legend">{series.map((s) => <li key={s.name}><i style={{ background: swatch(s.color) }} />{s.name}</li>)}</ul>}
    <div className="plot" tabIndex={0} role="img" aria-label={label}
      onPointerMove={(e) => move(e.clientX)} onPointerDown={(e) => move(e.clientX)} onPointerLeave={() => setHover(undefined)} onBlur={() => setHover(undefined)}
      onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); setHover((h) => Math.max(0, Math.min(dates.length - 1, (h ?? dates.length - 1) + d))) } }}>
      <svg width={w} height={height} aria-hidden>
        {ticks.map((v) => <g key={v}><line x1={L} x2={w - R} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 8} y={y(v) + 4} textAnchor="end">{small ? money(v) : moneyRound(v)}</text></g>)}
        {xt.map((d, i) => <text key={d} x={x(d)} y={height - 6} textAnchor={xt.length === 1 ? 'middle' : i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'}>{shortDate(d)}</text>)}
        {series.map((s) => s.area && s.points.length > 1 && <path key={s.name} d={`${path(s)}L${x(s.points.at(-1)!.date)} ${y(lo)}L${x(s.points[0].date)} ${y(lo)}Z`} fill={s.color} className={`area ${s.area === 'theme' ? 'area-theme' : ''} ${tone(s.color)}`} />)}
        <line x1={L} x2={w - R} y1={height - B} y2={height - B} className="base" />
        {refLine && <line x1={L} x2={w - R} y1={y(refLine.value)} y2={y(refLine.value)} className="ref" />}
        {[...series].reverse().map((s) => <path key={s.name} d={path(s)} className="stroke" fill="none" stroke={s.color} strokeLinejoin="round" strokeLinecap="round" />)}
        {series.map((s) => s.points.length > 0 && <circle key={s.name} cx={x(s.points.at(-1)!.date)} cy={y(s.points.at(-1)!.value)} r="4" fill={s.color} className={`ring ${tone(s.color)}`} />)}
        {hd && <line x1={x(hd)} x2={x(hd)} y1={T} y2={height - B} className="cross" />}
        {hd && series.map((s, i) => { const v = at(i, hd); return v != null && <circle key={s.name} cx={x(hd)} cy={y(v)} r="4.5" fill={s.color} className={`ring ${tone(s.color)}`} /> })}
      </svg>
      {hd && <div className="tip" style={{ left: Math.min(Math.max(x(hd), 122), w - 122) }}><b>{longDate(hd)}</b>{series.map((s, i) => { const v = at(i, hd); return v != null && <span key={s.name}><i style={{ background: swatch(s.color) }} />{s.name}<em>{money(v)}</em></span> })}{refLine && <span><i className="dash" />{refLine.name}<em>{money(refLine.value)}</em></span>}</div>}
    </div>
    {refLine && <p className="refnote"><i className="dash" />{refLine.name} : {money(refLine.value)}</p>}
    <details className="values"><summary>Voir les valeurs</summary><div className="scroll"><table><thead><tr><th>Date</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead><tbody>{[...table].reverse().map((d) => <tr key={d}><td>{longDate(d)}</td>{series.map((s, i) => <td key={s.name}>{money(at(i, d))}</td>)}</tr>)}</tbody></table></div></details>
  </div>
}
